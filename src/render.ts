import {
  today,
  decisionText,
  primaryItem,
  routine,
  summaryText,
  pinned,
  sortCards,
  splitOthers,
  isToday,
  OTHER,
  type Column,
  type View,
  type Card,
  type Detail,
  type Status,
} from './model'

// Only literals from tagged templates become markup. Wire values and attributes are escaped.
class Markup {
  constructor(readonly html: string) {}
}
function escape(value: unknown): string {
  if (value instanceof Markup) return value.html
  if (Array.isArray(value)) return value.map(escape).join('')
  return String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  )
}
export function html(parts: TemplateStringsArray, ...values: unknown[]) {
  return new Markup(
    parts.reduce((out, p, i) => out + p + (i < values.length ? escape(values[i]) : ''), ''),
  )
}
const states: Status[] = ['decision', 'reply', 'running', 'confirmed']
const labels: Record<Status, string> = {
  decision: '需拍板',
  reply: '待回复',
  running: '进行中',
  confirmed: '已确认',
  archived: '已归档',
}
const statuses: Record<string, string> = {
  needs_you: '需拍板',
  waiting: '等待中',
  planned: '已计划',
  in_progress: '进行中',
  done: '已完成',
  cancelled: '已取消',
}
export const badge = (s: string) => statuses[s] || s
export const time = (n: number) =>
  n
    ? new Date(n).toLocaleString('zh-CN', {
        timeZone: 'Asia/Shanghai',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    : ''
function ago(t: number) {
  if (!t) return '暂无活动'
  const n = Math.max(0, Math.floor((Date.now() - t) / 60000))
  return n < 1
    ? '刚刚'
    : n < 60
      ? n + ' 分钟前'
      : n < 1440
        ? Math.floor(n / 60) + ' 小时前'
        : Math.floor(n / 1440) + ' 天前'
}
function dot(s: Status) {
  return html`<i class="dot ${s === 'decision' ? 'red' : s}"></i>`
}
function refreshLabel(c: Card) {
  if (c.run || c.filtered || c.status === 'archived' || (c.status === 'confirmed' && !c.pinned))
    return ''
  return c.alias ? '仅刷新摘要（手改标题已锁定）' : '刷新标题与摘要'
}
function pending(c: Card) {
  return c.status === 'running' && c.red ? html`<span class="pending">含待拍板</span>` : ''
}
function brief(c: Card, full = false, number?: number) {
  const b = c.autoBrief
  const ask = decisionText(c, number)
  if (!b?.bg && !ask && c.red) return ''
  if (!b?.bg && !ask)
    return full
      ? ''
      : html`<div class="summary clip" title="${c.summary}">${c.summary || '暂无有效消息'}</div>`
  const row = (kind: string, label: string, text: string) =>
    text
      ? html`<div class="brief-row ${kind}">
          <span>${label}</span>
          <div class="${full ? '' : 'clip'}" title="${text}">${text}</div>
        </div>`
      : ''
  return html`<section class="brief ${full ? 'full' : ''}">
    ${full ? html`<h3>三行速览</h3>` : ''} ${row('bg', '背景', b?.bg || '')}
    ${b?.day === today() ? row('progress', full ? '今日完成' : '今日', b.done) : ''}
    ${row('ask-line', full ? '待你决策' : '待决', ask)}
  </section>`
}
function icon(op: string, key: string, text: string, label: string, cls = '') {
  return html`<button
    class="icon ${cls}"
    data-op="${op}"
    data-key="${key}"
    title="${label}"
    aria-label="${label}"
  >
    ${text}
  </button>`
}
function controls(c: Card) {
  return html`${icon('check', c.key, c.confirmedAt ? '◌' : '○', c.confirmedAt ? '取消已读' : '标记已读（不完成交付）', 'tick')}`
}
function pin(c: Card) {
  return icon(
    'pin',
    c.key,
    c.pinned ? '◆' : '📌',
    c.pinned ? '取消置顶' : '置顶',
    c.pinned ? 'kept' : '',
  )
}
function card(c: Card, urgent = '') {
  const done = c.status === 'confirmed'
  const ask = decisionText(c)
  const question = ask && c.red ? '，待决 #' + primaryItem(c)?.number + ' ' + ask : ''
  return html`<article
    class="card ${done ? 'quiet' : ''} ${urgent ? 'urgent' : ''}"
    data-op="jump"
    data-key="${c.key}"
    tabindex="0"
    role="button"
    aria-label="直达原会话 ${c.label}${question}"
  >
    ${
      urgent
        ? html`<div class="urgent-title">
            <b>📌 加急</b><span class="clip">${urgent}</span>
            <div class="space"></div>
            ${icon('show', c.key, '👁', '速览')}${icon('pin', c.key, '×', '取消置顶')}
          </div>`
        : ''
    }
    <div class="line">
      ${controls(c)}${dot(c.status)}<strong class="clip" title="${c.label}">${c.label}</strong>
      ${urgent ? '' : html`<div class="tools">${icon('show', c.key, '👁', '速览')}${icon('alias', c.key, '✎', '修改短别名')}${pin(c)}${refreshLabel(c) ? icon('regenerate', c.key, '✨', refreshLabel(c)) : ''}</div>`}
    </div>
    ${brief(c)}
    ${
      done
        ? ''
        : html`<div class="meta">
            <span class="${c.status === 'decision' ? 'danger' : ''}"
              >${routine(c) && c.status !== 'running' ? '自动运行' : labels[c.status]}</span
            >${pending(c)}
            ${c.waiting && !c.working && !c.inFlight && !c.dispatching ? html`<span class="wait">后台等待</span>` : ''}<span
              class="clip"
              >${c.items.length ? c.items.map((i) => '#' + i.number).join(' ') : c.run ? '巡检' : c.source !== OTHER ? '群聊' : c.bot ? '单聊' : '工作区'}</span
            ><time>${ago(c.activity)}</time>
          </div>`
    }
  </article>`
}
function fold(label: string, list: Card[], key: string) {
  return list.length
    ? html`<details data-fold="${key}">
        <summary>${label} (${list.length})</summary>
        ${list.map((c) => card(c))}
      </details>`
    : ''
}
function column(col: Column, v: View, filter: string, index: number) {
  const all = v.cards.filter((c) => c.column === col.id && c.status !== 'archived')
  const decisions = all.filter((c) => c.status === 'decision' && !routine(c)).length
  if (col.collapsed)
    return html`<section class="rail">
      <button data-op="collapse" data-key="${col.id}" title="展开 ${col.name}">
        <span>»</span><b>${decisions}</b><strong>${col.name}</strong>
      </button>
    </section>`
  const list = all.filter((c) => !filter || c.status === filter)
  const { top, early, runs } =
    col.id === OTHER ? splitOthers(list) : { top: sortCards(list), early: [], runs: [] }
  return html`<section class="column">
    <header>
      <strong class="clip" title="${col.name}">${col.name}</strong
      ><span class="count">${all.filter((c) => !routine(c)).length}</span> ${watching(v, col)}
      <div class="space"></div>
      ${index > 0 && col.id !== OTHER ? icon('left', col.id, '←', '列左移') : ''}
      ${index < v.columns.length - 2 ? icon('right', col.id, '→', '列右移') : ''}${icon('collapse', col.id, '«', '折叠 ' + col.name)}
    </header>
    <div class="stack" data-scroll="${col.id}">
      ${states
        .filter((s) => !filter || s === filter)
        .map((s) => {
          const group = top.filter((c) => c.status === s)
          const older = group.filter((c) => s === 'confirmed' && !isToday(c.confirmedAt))
          return html`<h3>
              ${dot(s)}${s === 'confirmed' ? '今日已确认' : labels[s]}
              <small>${group.length - older.length}</small>
            </h3>
            ${group.filter((c) => !older.includes(c)).map((c) => card(c))}
            ${fold('更早已确认', older, col.id + '-done')}`
        })}
      ${fold('更早', early, 'early')}${fold('自动运行记录', runs, 'runs')}
    </div>
    ${col.workspace ? html`<button class="new" data-op="create" data-key="${col.id}">＋ 去群里新建</button>` : ''}
  </section>`
}
export function render(v: View, filter = '') {
  const count = (s: Status) =>
    v.cards.filter((c) => c.status === s && (s === 'archived' || !routine(c))).length
  const pins = pinned(v.cards).filter((c) => !filter || c.status === filter)
  const days = [0, 7, 3, 1]
  if (!days.includes(v.override)) days.push(v.override)
  return html`<nav data-scroll="bar">
      <button class="pill ${!filter ? 'active' : ''}" data-op="filter" data-key="">全部活跃</button>
      ${states.map((s) => html`<button class="pill ${filter === s ? 'active' : ''}" data-op="filter" data-key="${s}">${dot(s)}${labels[s]} (${count(s)})</button>`)}
      <div class="space"></div>
      <button data-op="archive">📦 已归档 (${count('archived')})</button
      ><button data-op="add">＋ 添加列</button>
      <button data-op="refresh" title="手动刷新">⟳ 手动刷新</button
      ><small class="${v.warnings.length ? 'danger' : ''}" title="${v.warnings.join(' · ')}"
        >${v.warnings.length ? '⚠ 降级 · ' : ''}${v.sync ? time(v.sync).slice(-5) : '未同步'}</small
      >
      <select id="days" aria-label="归档天数" title="借用 Orca 设置，仅影响看板">
        ${days.map((d) => html`<option value="${d}" ${d === v.override ? 'selected' : ''}>${d ? d + ' 天' : '跟随 Orca 设置（当前 ' + (v.days || '未知') + ' 天）'}</option>`)}
      </select>
    </nav>
    ${v.warnings.length ? html`<div class="warning" role="status">${v.warnings.join(' · ')}</div>` : ''}
    ${pins.length ? html`<div class="pins" data-scroll="pins">${pins.map((c) => card(c, v.columns.find((x) => x.id === c.column)?.name || '其他'))}</div>` : ''}
    <main data-scroll="board">${v.columns.map((c, i) => column(c, v, filter, i))}</main>`.html
}
export function archive(v: View, query: string) {
  const rows = sortCards(
    v.cards.filter(
      (c) =>
        c.status === 'archived' &&
        [c.title, c.label, c.summary, ...c.items.map((i) => '#' + i.number)]
          .join(' ')
          .toLowerCase()
          .includes(query.toLowerCase()),
    ),
  )
  return html`${rows.length ? rows.map((c) => html`<div class="archive-row"><button class="clip" data-op="show" data-key="${c.key}">${c.label}</button><small>${time(c.activity)}</small><button data-op="restore" data-key="${c.key}">移回</button></div>`) : '没有匹配的会话'}`
    .html
}
// Keep actual replies available without repeating a linked ballot above its structured choices.
function conversationPreview(raw: string, detail: Detail) {
  const plain = summaryText(raw, 1800)
  if (!plain) return ''
  let cut = 156
  if (detail.number && detail.questions.length) {
    const ref = raw.indexOf('(item:' + detail.number + ')')
    if (ref >= 0) {
      const intro = summaryText(raw.slice(0, ref).replace(/\[[^\]]*$/, ''), 1800)
      cut = Math.min(cut, intro.length)
    }
  }
  if (plain.length <= cut) return html`<p>${plain}</p>`
  return html`<p>${plain.slice(0, cut)}…</p>
    <details class="history">
      <summary>展开余文</summary>
      <p>${plain.slice(cut)}</p>
    </details>`
}
export function drawer(v: View, c: Card, d?: Detail, error = '', selected?: number) {
  const num = selected ?? d?.number ?? primaryItem(c)?.number
  const item = c.items.find((i) => i.number === num)
  return html`<header>
      ${icon('close', '', '×', '关闭速览')}
      <div class="drawer-heading">
        <small>速览模式 · ${c.alias ? '手改已锁定' : '会话与拍板'}</small>
        <div class="clip" title="${d?.title || item?.title || c.label}">
          <b>${num ? '#' + num + ' ' : ''}${d?.title || item?.title || c.label}</b>
        </div>
      </div>
      <span class="tag">${badge(item?.status || d?.status || labels[c.status])}</span
      >${pin(c)}${controls(c)}
    </header>
    <div class="body">
      ${brief(c, true, num)}
      <button class="plan-add" data-topic="${item?.itemUid ? 'i:' + item.itemUid : 'g:' + c.key}">
        ＋ 加入今日清单
      </button>
      <div class="tabs">
        ${(c.items.length > 1 ? c.items : []).map((i) => html`<button class="${num === i.number ? 'active' : ''}" data-op="item" data-key="${i.number}">#${i.number} · ${badge(i.status)}</button>`)}
      </div>
      <div class="line">
        <button data-op="alias" data-key="${c.key}">✎ 短别名</button
        >${refreshLabel(c) ? html`<button data-op="regenerate" data-key="${c.key}">✨ ${refreshLabel(c)}</button>` : ''}
        ${(c.source === OTHER || c.bot) && c.session ? html`<button data-op="rename" data-key="${c.key}" title="把「${c.label}」同步到当前会话标签">同步原标签</button>` : html`<small>请先打开原线程再同步标签</small>`}
        ${c.alias ? html`<button data-op="unlock" data-key="${c.key}">清空手改恢复自动标题</button>` : ''}
        <select id="bind" aria-label="归组">
          <option value="">自动归组</option>
          ${v.columns.map((x) => html`<option value="${x.id}" ${x.id === c.column ? 'selected' : ''}>${x.name}</option>`)}
        </select>
      </div>
      ${
        !d
          ? html`<p>${error || '正在读取…'}</p>`
          : html`<h3>最近对话</h3>
              ${
                d.dialogue?.length
                  ? d.dialogue.map(
                      (e) =>
                        html`<div class="event">
                          <small>${e.who}　${time(e.at)}</small>
                          ${conversationPreview(e.text, d)}
                        </div>`,
                    )
                  : html`<p>暂无可显示的真实对话</p>`
              }
              <details class="history" ${d.events.length ? '' : 'hidden'}>
                <summary>事项历史（${d.events.length}）</summary>
                ${
                  d.events.length
                    ? d.events.map(
                        (e) =>
                          html`<div class="event ${e.replaced ? 'past' : ''}">
                            <small>${e.who}　${time(e.at)}</small>
                            ${e.replaced ? html`<div class="tag">已由较新的问题取代</div>` : ''}
                            <p>${e.text}</p>
                          </div>`,
                      )
                    : ''
                }
              </details>
              ${
                d.context || d.questions.length
                  ? html`<section class="ask">
                      <b>${d.status === 'needs_you' ? '需拍板 · 请在原会话作答' : '事项说明'}</b>
                      <p>${summaryText(d.context, 112)}</p>
                      ${d.questions.map(
                        (q) =>
                          html`<h4>${q.question}</h4>
                            ${q.replies.map((o, j) => html`<div class="choice">${j + 1}. ${o.label} ${o.recommended ? html`<strong class="star">★ 推荐</strong>` : ''}</div>`)}`,
                      )}
                    </section>`
                  : ''
              }`
      }
    </div>
    <footer>
      <span class="clip" title="${c.label}">${c.label}</span>
      <div class="space"></div>
      <button class="primary" data-op="jump" data-key="${c.key}">↗ 直达原会话</button>
    </footer>`.html
}
function watching(v: View, col: Column) {
  return col.workspace && col.workspace === v.workspace
    ? html`<span class="watch">正在看</span>`
    : ''
}
export function renderRail(v: View, filter = '') {
  const count = (s: Status) => v.cards.filter((c) => c.status === s && !routine(c)).length
  const pins = pinned(v.cards).filter((c) => !filter || c.status === filter)
  return html`<header class="top">
      <strong>群聊指挥台</strong>
      <div class="space"></div>
      <button class="wide" data-op="open">⤢ 宽屏</button>${icon('refresh', '', '⟳', '刷新')}
    </header>
    <nav>
      <button class="pill ${!filter ? 'active' : ''}" data-op="filter" data-key="">全部</button>
      ${states.slice(0, 3).map((s) => html`<button class="pill ${filter === s ? 'active' : ''}" data-op="filter" data-key="${s}">${dot(s)}${labels[s]} ${count(s)}</button>`)}
    </nav>
    ${v.warnings.length ? html`<div class="warning">${v.warnings.join(' · ')}</div>` : ''}
    ${
      pins.length
        ? html`<div class="pinned" data-scroll="pinned">
            <h3>📌 全机加急 <small>${pins.length} / 5</small></h3>
            ${pins.map((c) => html`<article class="quick line" data-op="jump" data-key="${c.key}" role="button" tabindex="0">${controls(c)}${dot(c.status)}<strong class="clip" title="${c.label}">${c.label}</strong>${pending(c)}<small class="clip">${v.columns.find((x) => x.id === c.column)?.name}</small>${icon('pin', c.key, '×', '取消置顶')}</article>`)}
          </div>`
        : ''
    }
    <main data-scroll="groups">
      ${v.columns.map((col) => {
        const list = v.cards.filter(
          (c) => c.column === col.id && c.status !== 'archived' && (!filter || c.status === filter),
        )
        const visible = list.filter((c) => !routine(c))
        const active = visible.filter((c) => c.status !== 'confirmed')
        const old = visible.filter((c) => c.status === 'confirmed' && !isToday(c.confirmedAt))
        const today = visible.filter((c) => c.status === 'confirmed' && isToday(c.confirmedAt))
        const red = active.filter((c) => c.status === 'decision').length
        return html`<section class="group">
          <button
            class="fold"
            data-op="collapse"
            data-key="${col.id}"
            aria-expanded="${!col.collapsed}"
          >
            <span>${col.collapsed ? '›' : '⌄'}</span
            ><strong class="clip">${col.name}</strong>${watching(v, col)}
            <div class="space"></div>
            ${red ? html`<b class="danger">${red} 拍板</b>` : ''}<span class="count"
              >${active.length}</span
            >
          </button>
          ${
            col.collapsed
              ? ''
              : html`<div class="deck">
                  ${states.slice(0, 3).map((s) => sortCards(active.filter((c) => c.status === s)).map((c) => card(c)))}
                  ${
                    today.length
                      ? html`<h3>✅ 今日已确认</h3>
                          ${sortCards(today).map((c) => card(c))}`
                      : ''
                  }
                  ${fold('更早已确认', sortCards(old), col.id + '-old')}${fold('自动运行记录', sortCards(list.filter(routine)), col.id + '-runs')}
                  ${list.length ? '' : html`<small class="empty">暂无匹配会话</small>`}
                </div>`
          }
        </section>`
      })}
    </main>
    <footer>
      <small>${v.sync ? time(v.sync).slice(-5) + ' 已同步' : '等待同步'}</small>
      <div class="space"></div>
      <button data-op="archive">📦 已归档 ${count('archived')}</button>
    </footer>`.html
}
