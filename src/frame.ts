import { requestInput } from './agenda/transport.mjs'
import { mountPlanner } from './agenda/ui.mjs'
import { css, extras } from './style'
import { archive, drawer, html, render, renderRail } from './render'
import { pinned, primaryItem, expected, type Card, type View, type Detail } from './model'

export function mount(rail: boolean) {
  document.body.classList.toggle('side', rail)
  const style = document.createElement('style')
  style.textContent = css + extras + ' html.dark{color-scheme:dark}html.light{color-scheme:light}'
  document.head.append(style)
  document.body.innerHTML =
    '<div id="app">正在同步会话…</div><div id="layer"></div><div id="form"></div><div id="toast" role="status"></div>'
  const el = (id: string) => document.getElementById(id)!
  const app = el('app'),
    layer = el('layer'),
    form = el('form')
  let view: View,
    filter = '',
    selected = '',
    preview: Detail | undefined,
    generation = 0
  let busy = false,
    timer: number,
    toastTimer: number,
    shownEvent = '',
    selectedItem: number | undefined
  const planner = mountPlanner(rail, toast)
  const detailKey = (c: Card) =>
    JSON.stringify([
      c.seq,
      c.turn,
      c.lastReplyAt,
      c.items.map((i) => [i.number, i.event, i.status, i.askQuestion]),
    ])
  function toast(text: string) {
    el('toast').textContent = text
    clearTimeout(toastTimer)
    toastTimer = window.setTimeout(() => (el('toast').textContent = ''), 3600)
  }
  async function request<T>(op: string, extra: Record<string, string | number | null> = {}) {
    return (await orca.plugin.request(
      'board.action',
      requestInput({ op, ...extra }),
      { timeoutMs: 28000 },
    )) as unknown as T
  }
  function close() {
    generation++
    selected = ''
    selectedItem = undefined
    preview = undefined
    layer.replaceChildren()
  }
  function shell(body: string) {
    const shade = document.createElement('div')
    shade.className = 'shade'
    shade.onclick = (e) => {
      if (e.target === shade) close()
    }
    const aside = document.createElement('aside')
    aside.setAttribute('role', 'dialog')
    aside.setAttribute('aria-label', '会话速览')
    aside.innerHTML = body
    shade.append(aside)
    layer.replaceChildren(shade)
  }
  function showArchive() {
    close()
    shell(
      html`<header>
          <button data-op="close" aria-label="关闭归档">×</button><strong>📦 已归档</strong>
        </header>
        <div class="body">
          <input type="search" id="search" placeholder="搜索会话或摘要" aria-label="搜索归档" />
          <div id="results"></div>
        </div>`.html,
    )
    const input = el('search') as HTMLInputElement
    const update = () => (el('results').innerHTML = archive(view, input.value))
    input.oninput = update
    update()
    input.focus()
  }
  function redraw(next: View) {
    if (view && next.instance === view.instance && (next.revision || 0) < (view.revision || 0))
      return
    const folds = new Set(
      Array.from(app.querySelectorAll('details[open]'), (x) => x.getAttribute('data-fold')),
    )
    const scroll = new Map(
      Array.from(app.querySelectorAll('[data-scroll]'), (x) => [
        x.getAttribute('data-scroll'),
        [x.scrollLeft, x.scrollTop],
      ]),
    )
    view = next
    app.innerHTML = (rail ? renderRail : render)(view, filter)
    app.querySelectorAll('details').forEach((x) => (x.open = folds.has(x.dataset.fold!)))
    app.querySelectorAll('[data-scroll]').forEach((x) => {
      const p = scroll.get(x.getAttribute('data-scroll'))
      if (p) x.scrollTo(p[0], p[1])
    })
    if (el('search'))
      el('results').innerHTML = archive(view, (el('search') as HTMLInputElement).value)
    if (selected) {
      const c = view.cards.find((c) => c.key === selected)
      if (!c) {
        close()
        return
      }
      if (shownEvent !== detailKey(c)) {
        void show(
          selected,
          c.items.some((i) => i.number === selectedItem) ? selectedItem : undefined,
        )
        return
      }
      const node = layer.querySelector('aside')
      if (node && preview) {
        const y = node.querySelector('.body')?.scrollTop || 0
        node.innerHTML = drawer(view, c, preview)
        node.querySelector('.body')!.scrollTop = y
      }
    }
  }
  async function show(key: string, n?: number) {
    const c = view.cards.find((c) => c.key === key)!
    const token = ++generation
    selected = key
    preview = undefined
    shownEvent = detailKey(c)
    selectedItem = n ?? primaryItem(c)?.number
    shell(drawer(view, c, undefined, '', selectedItem))
    try {
      const d = await request<Detail>('detail', { key, number: selectedItem ?? null })
      if (token !== generation) return
      preview = d
      const node = layer.querySelector('aside')!
      node.innerHTML = drawer(view, view.cards.find((x) => x.key === key) ?? c, d)
      node.querySelector('.body')!.scrollTop = 0
    } catch {
      if (token === generation)
        shell(drawer(view, c, undefined, '暂时无法读取详情，可直达原会话', selectedItem))
    }
  }
  async function refresh(manual = false) {
    if (busy) return
    busy = true
    try {
      redraw(await request<View>('refresh'))
      void planner.refresh(manual)
      if (manual) toast(view.warnings[0] || '已同步')
    } catch {
      if (!view) app.innerHTML = '<button data-op="refresh">同步失败，点击重试</button>'
      toast('同步失败，请稍后重试')
    } finally {
      busy = false
      clearTimeout(timer)
      if (!document.hidden)
        timer = window.setTimeout(() => void refresh(), (view?.seconds || 18) * 1000)
    }
  }
  async function update(op: string, input: Record<string, string | number>) {
    try {
      if (
        ['alias', 'pin', 'check', 'bind', 'collapse', 'regenerate'].includes(op) &&
        input.expected === undefined
      )
        input.expected = expected(view, op, String(input.key))
      redraw(await request<View>(op, input))
      if (op === 'regenerate')
        toast(
          view.cards.find((c) => c.key === input.key)?.alias
            ? '已请求刷新摘要，保留手改标题'
            : '已请求刷新标题与摘要',
        )
    } catch {
      toast('未能更新，请检查同步状态后重试')
    }
  }
  function promptFor(op: string, key: string) {
    const title = op === 'add' ? '添加自定义列' : op === 'alias' ? '看板短别名' : '去群里新建'
    const alias = view.cards.find((c) => c.key === key)?.alias ?? ''
    form.innerHTML = html`<form>
      <label
        >${title}<input
          maxlength="${op === 'create' ? 120 : 40}"
          value="${op === 'alias' ? alias : ''}"
          placeholder="${op === 'add' ? '列名' : op === 'alias' ? '留空恢复自动标题' : '可选，复制拟定标题'}"
      /></label>
      <footer>
        <button type="button" data-op="cancel">取消</button
        ><button class="primary">${op === 'create' ? '前往群聊' : '保存'}</button>
      </footer>
    </form>`.html
    const input = form.querySelector('input')!
    input.focus()
    input.select()
    form.querySelector('form')!.onsubmit = (e) => {
      e.preventDefault()
      const value = input.value.trim()
      if (op === 'add' && !value) {
        input.focus()
        return
      }
      form.replaceChildren()
      if (op === 'create') void navigate(op, { key, value }, '请在群内点原生 ＋ 新建')
      else void update(op, op === 'add' ? { value } : { key, value, expected: alias })
    }
  }
  async function navigate(op: string, args: Record<string, string | number>, text?: string) {
    if (text) toast(text)
    try {
      const result = await request<{ ok?: boolean; focused?: boolean; hint?: string }>(op, args)
      if (op === 'open' && result.ok !== true) toast('宽屏打开失败，请重试')
      if (op === 'jump' && result.focused === false) toast(result.hint || '会话未聚焦，请重试')
    } catch {
      toast(op === 'open' ? '宽屏打开失败，请重试' : '无法打开目标，请刷新后重试')
    }
  }
  document.addEventListener('click', (e) => {
    const button = (e.target as Element).closest<HTMLElement>('[data-op]')
    if (!button) return
    const op = button.dataset.op!,
      key = button.dataset.key ?? ''
    if (op === 'cancel') {
      form.replaceChildren()
      return
    }
    if (op === 'close') {
      close()
      return
    }
    if (op === 'refresh') {
      void refresh(true)
      return
    }
    if (op === 'filter') {
      filter = key
      redraw(view)
      return
    }
    if (op === 'archive') {
      showArchive()
      return
    }
    if (op === 'show') {
      void show(key)
      return
    }
    if (op === 'item') {
      void show(selected, Number(key))
      return
    }
    if (['alias', 'add', 'create'].includes(op)) {
      promptFor(op, key)
      return
    }
    if (op === 'open') {
      void navigate('open', {})
      return
    }
    if (op === 'rename') {
      const label = expected(view, op, key)
      void request(op, { key, expected: label })
        .then(() => toast('已同步原标签'))
        .catch(() => toast('标签未同步，请检查目标会话'))
      return
    }
    if (op === 'unlock') {
      void update('alias', { key, value: '' })
      return
    }
    if (op === 'jump') {
      void navigate(op, { key })
      return
    }
    if (
      op === 'pin' &&
      pinned(view.cards).length >= 5 &&
      !view.cards.find((x) => x.key === key)?.pinned
    ) {
      toast('最多置顶 5 张卡片')
      return
    }
    void update(op, { key })
  })
  document.addEventListener('change', (e) => {
    const input = e.target as HTMLSelectElement
    if (input.id === 'days') void update('days', { value: Number(input.value) })
    if (input.id === 'bind') void update('bind', { key: selected, value: input.value })
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (form.firstChild) form.replaceChildren()
      else close()
    }
    const node = e.target as HTMLElement
    if (node.matches('article') && ['Enter', ' '].includes(e.key)) {
      e.preventDefault()
      node.click()
    }
  })
  document.addEventListener('visibilitychange', () => {
    clearTimeout(timer)
    if (!document.hidden) void refresh()
  })
  async function start() {
    if (!rail) await orca.document?.session()
    const sub = orca.plugin.on('board.updated', (payload) => {
      const next = payload as unknown as View & { invalidate?: boolean }
      if (next.invalidate)
        void request<View>('snapshot')
          .then(redraw)
          .catch(() => {})
      else if (next.columns && next.cards) redraw(next)
    })
    window.addEventListener(
      'pagehide',
      () => {
        planner.dispose()
        sub.dispose()
        clearTimeout(timer)
        clearTimeout(toastTimer)
      },
      { once: true },
    )
    // A new editor can paint the worker's current snapshot before the CLI refresh finishes.
    void request<View>('snapshot')
      .then((cached) => {
        if (!view && cached.sync) redraw(cached)
      })
      .catch(() => {})
    await refresh()
  }
  void start().catch(() => {
    app.innerHTML = '<button data-op="refresh">无法初始化，点击重试</button>'
  })
}
