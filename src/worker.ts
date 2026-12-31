import { connectAgenda } from './agenda/bridge'
import { homedir } from 'node:os'
import type { OrcaWorkerApi, JsonValue } from 'orca/worker'
import { lstat, realpath, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  today,
  columns,
  fresh,
  mark,
  project,
  statusText,
  summaryText,
  pinned,
  type View,
  type Local,
  type Card,
  OTHER,
  expected,
} from './model'
import {
  TitleQueue,
  generate,
  due,
  eligible,
  modelInput,
  priority,
  watermark,
  parseResult,
  type Generate,
} from './title'
import {
  cli,
  scopedCli,
  openRail,
  collect,
  detail,
  focus,
  conversation,
  rename,
  type Cli,
} from './source'
const HOME = homedir() + '/orca/projects/Home'
const FILE = '.kanban.orca'
const STORE = 'kanban.v1'
function requireValid(ok: unknown): asserts ok {
  if (!ok)
    throw Object.assign(new Error('无效操作或快照已变化，请刷新'), { code: 'invalid_params' })
}
export async function ensurePlaceholder(dir: string) {
  requireValid((await realpath(dir)) === dir)
  const p = dir + '/' + FILE
  try {
    await writeFile(p, '{}\n', { flag: 'wx', mode: 0o600 })
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
  }
  requireValid((await lstat(p)).isFile())
}
export async function openBoard(api: OrcaWorkerApi, ensure = ensurePlaceholder) {
  const { workspaces } = await api.host.call('workspace.list', {})
  const home = workspaces.find((w) => w.path === HOME && (!w.hostId || w.hostId === 'local'))
  if (!home) throw new Error('请先在 Orca 中打开 Home 工作区')
  await ensure(HOME)
  const workspaceId = home.id
  await api.host.call('workspace.open', { workspaceId })
  await api.host.call('editor.open', { workspaceId, path: FILE })
}
function copyTitle(text: string) {
  return new Promise<void>((resolve, reject) => {
    const proc = execFile(
      '/usr/bin/pbcopy',
      [],
      { timeout: 2000, env: { ...process.env, LC_ALL: 'en_US.UTF-8' } },
      (err) => (err ? reject(new Error('无法复制标题')) : resolve()),
    )
    proc.stdin?.on('error', reject)
    proc.stdin?.end(text)
  })
}
const shapes: Record<string, string[]> = {
  refresh: [],
  pin: ['key'],
  check: ['key'],
  restore: ['key'],
  alias: ['key', 'value'],
  bind: ['key', 'value'],
  add: ['value'],
  collapse: ['key'],
  left: ['key'],
  right: ['key'],
  days: ['value'],
  detail: ['key', 'number'],
  jump: ['key'],
  open: [],
  snapshot: [],
  regenerate: ['key'],
  rename: ['key'],
  create: ['key', 'value'],
}
type Action = {
  op: string
  key?: string
  value?: string | number
  number?: number | null
  expected?: string
}
export function validate(input: unknown, view: View): Action {
  requireValid(input && typeof input === 'object' && !Array.isArray(input))
  const a = input as Action
  requireValid(typeof a.op === 'string' && Object.hasOwn(shapes, a.op))
  const fields = shapes[a.op]
  if (Object.hasOwn(a, 'expected'))
    requireValid(
      ['alias', 'pin', 'check', 'bind', 'collapse', 'rename', 'regenerate'].includes(a.op) &&
        typeof a.expected === 'string',
    )
  requireValid(
    Object.keys(a).length === fields.length + 1 + Number(Object.hasOwn(a, 'expected')) &&
      fields.every((k) => Object.hasOwn(a, k)),
  )
  const col = view.columns.find((c) => c.id === a.key)
  const card = view.cards.find((c) => c.key === a.key)
  if (fields.includes('key')) {
    if (['collapse', 'left', 'right', 'create'].includes(a.op)) {
      requireValid(
        col &&
          (a.op === 'collapse' || col.id !== OTHER) &&
          (a.op !== 'create' || (col.id.startsWith('g:') && col.workspace)),
      )
    } else requireValid(card)
  }
  if (a.expected !== undefined) requireValid(a.expected === expected(view, a.op, a.key!))
  if (fields.includes('number'))
    requireValid(
      card &&
        (a.number === null
          ? a.op === 'detail' && !card.items.length
          : Number.isSafeInteger(a.number) && card.items.some((i) => i.number === a.number)),
    )
  if (a.op === 'bind') requireValid(a.value === '' || view.columns.some((c) => c.id === a.value))
  else if (a.op === 'days')
    requireValid(typeof a.value === 'number' && [0, 1, 3, 7].includes(a.value))
  else if (fields.includes('value')) {
    requireValid(
      typeof a.value === 'string' &&
        a.value.length <= (a.op === 'create' ? 120 : 40) &&
        !/[\x00-\x1f\x7f]/.test(a.value),
    )
    if (a.op === 'add') requireValid(a.value.trim() && view.columns.length < 100)
  }
  return a
}
export function change(local: Local, view: View, a: Action, now: number) {
  const key = a.key ?? '',
    value = String(a.value ?? '').trim()
  const c = view.cards.find((x) => x.key === key)
  const pref = local.cards[key]
  switch (a.op) {
    case 'add':
      local.custom.push({ id: 'custom:' + randomUUID(), name: value })
      break
    case 'left':
    case 'right': {
      const index = view.columns.findIndex((x) => x.id === key)
      const neighbor = view.columns[index + (a.op === 'left' ? -1 : 1)]
      requireValid(neighbor && neighbor.id !== OTHER)
      const x = local.order.indexOf(key),
        y = local.order.indexOf(neighbor.id)
      ;[local.order[x], local.order[y]] = [local.order[y], local.order[x]]
      break
    }
    case 'collapse':
      local.collapsed = local.collapsed.includes(key)
        ? local.collapsed.filter((x) => x !== key)
        : [...local.collapsed, key]
      break
    case 'check':
    case 'restore':
      if (a.op === 'restore') requireValid(c?.status === 'archived')
      if (pref.mark) delete pref.mark
      else pref.mark = mark(c!, now)
      break
    case 'pin':
      if (!pref.pinned && pinned(view.cards).length >= 5) throw new Error('最多置顶 5 张卡片')
      pref.pinned = !pref.pinned
      break
    case 'alias':
      pref.manualAlias = pref.alias = value
      pref.edit = (pref.edit || 0) + 1
      break
    case 'bind':
      pref.column = value
      break
    default:
      requireValid(false)
  }
}
export function service(
  api: OrcaWorkerApi,
  read = collect,
  call: Cli = cli,
  copy = copyTitle,
  makeTitle?: Generate,
  open = openBoard,
) {
  let disposed = false,
    revision = 0,
    workspace = ''
  const instance = randomUUID()
  let navigation: AbortController | undefined
  let workspaceRevision = 0
  function cancelNavigation() {
    navigation?.abort()
    navigation = undefined
  }
  // Reconcile by source revision, never by polling time. One job produces both fields.
  const emptyInputs = new Map<string, string>()
  const revisions = new Map<string, string>()
  const titles = new TitleQueue(async (key, force, signal) => {
    const c = view.cards.find((x) => x.key === key),
      p = local?.cards[key],
      source = data?.sources.find((x) => x.key === key)
    if (!makeTitle || !source || !p || !c || !eligible(c) || (!force && !due(c, p))) return
    const edit = p.edit,
      w = watermark(c)
    const lines = await conversation(call, source).catch((error) => {
      if (!source.excerpts?.length && !c.items.length) throw error
      return []
    })
    if (signal.aborted || disposed) return
    const input = modelInput(lines.length ? lines : source.excerpts || [], c)
    if (!input.messages.length && !input.items.length) {
      emptyInputs.set(key, w.anchor!)
      return
    }
    const output = parseResult(await makeTitle(input, signal))
    if (!output) throw Error()
    await serial(async () => {
      const pref = local?.cards[key],
        current = view.cards.find((x) => x.key === key)
      if (
        disposed ||
        signal.aborted ||
        !local ||
        !data ||
        !current ||
        !pref ||
        !eligible(current) ||
        watermark(current).anchor !== w.anchor
      )
        return
      if (today() !== input.day) throw Error()
      const draft = structuredClone(local),
        target = draft.cards[key]
      const { title, bg, done, ask } = output
      const previous = pref.autoBriefWatermark
      // Resolving a ballot without new dialogue must not turn its text into a model question.
      if (previous?.hadDecision && previous.seq === w.seq && previous.at === w.at)
        w.hadDecision = true
      target.autoBrief = {
        bg,
        done: input.messages.some((m) => m.startsWith('[今日 ')) ? done : '',
        ask: w.hadDecision || current.waiting ? '' : ask,
        day: input.day,
      }
      target.autoBriefWatermark = w
      if (!pref.manualAlias && pref.edit === edit) {
        target.autoTitle = title
        target.autoTitleWatermark = w
      }
      await commit(draft, data, view.sync, view.warnings)
    })
  })
  function offer() {
    if (!makeTitle || !local || disposed) return
    const active = view.cards
      .filter(eligible)
      .sort((a, b) => priority(b) - priority(a) || b.activity - a.activity)
    const keys = new Set(active.map((c) => c.key))
    for (const key of revisions.keys())
      if (!keys.has(key)) {
        titles.cancel(key)
        revisions.delete(key)
        emptyInputs.delete(key)
      }
    for (const c of active) {
      const anchor = watermark(c).anchor!
      if (revisions.get(c.key) !== anchor) {
        titles.cancel(c.key)
        revisions.set(c.key, anchor)
        emptyInputs.delete(c.key)
      }
      if (due(c, local.cards[c.key]) && emptyInputs.get(c.key) !== anchor)
        titles.offer(c.key, false, priority(c), c.activity)
    }
  }
  function broadcast() {
    view = { ...view, instance, revision: ++revision, workspace }
    const json = JSON.stringify(view)
    try {
      api.panels.post(
        'board.updated',
        Buffer.byteLength(json) < 245760
          ? JSON.parse(json)
          : { invalidate: true, revision, instance },
      )
    } catch {}
  }
  function context(id?: string) {
    if (!disposed && workspace !== (id || '')) {
      workspace = id || ''
      workspaceRevision++
      broadcast()
    }
  }
  let lastAttempt = 0
  let local: Local | undefined, data: Awaited<ReturnType<typeof collect>> | undefined
  let view: View = {
    columns: [],
    cards: [],
    sync: 0,
    warnings: [],
    days: 0,
    override: 0,
    seconds: 18,
  }
  let inflight: Promise<View> | undefined,
    queue = Promise.resolve(),
    hint = '',
    timer: ReturnType<typeof setTimeout> | undefined
  function serial<T>(fn: () => Promise<T>) {
    const task = queue.then(fn)
    queue = task.then(
      () => {},
      () => {},
    )
    return task
  }
  async function status() {
    await api.host
      .call('statusBar.update', {
        id: 'board',
        text: hint || statusText(view.cards),
        tooltip: view.warnings.join(' · ').slice(0, 250) || '打开群聊会话看板',
      })
      .catch(() => {})
  }
  async function commit(
    candidate: Local,
    next: NonNullable<typeof data>,
    sync: number,
    warnings = next.warnings,
  ) {
    const now = Date.now(),
      settings = await api.settings.get()
    const override = Number(settings.archiveDays) || 0
    const seconds = Math.min(20, Math.max(15, Number(settings.refreshSeconds) || 18))
    const cols = columns(candidate, next.groups)
    const cards = next.sources.map((s) => {
      const { dialogue, excerpts, ...card } = project(
        s,
        candidate,
        cols,
        override || next.days,
        now,
      )
      // Never show a cached model question for an older conversation or resolved Item.
      if (
        card.autoBrief?.ask &&
        candidate.cards[s.key].autoBriefWatermark?.anchor !== watermark(card).anchor
      )
        card.autoBrief.ask = ''
      return card
    })
    if (disposed) throw Error()
    const json = JSON.stringify(candidate)
    if (json !== JSON.stringify(local)) await api.storage.set(STORE, JSON.parse(json))
    if (disposed) throw Error()
    local = candidate
    data = next
    view = { columns: cols, cards, sync, days: next.days, warnings, override, seconds }
    broadcast()
    offer()
    await status()
    return view
  }
  function refresh() {
    if (inflight) return inflight
    inflight = serial(async () => {
      lastAttempt = Date.now()
      try {
        const raw = local ?? ((await api.storage.get(STORE)) as Local | null)
        if (raw !== null) {
          requireValid(
            raw.schemaVersion === 1 &&
              raw.cards &&
              Array.isArray(raw.custom) &&
              Array.isArray(raw.order) &&
              Array.isArray(raw.collapsed) &&
              Number.isFinite(raw.baselineAt),
          )
          requireValid(
            raw.custom.every(
              (c) => /^custom:[a-f0-9-]+$/.test(c.id) && !c.workspace && typeof c.name === 'string',
            ),
          )
        }
        const next = await read(call, undefined, data?.sources)
        return await commit(structuredClone(raw ?? fresh(Date.now())), next, Date.now())
      } catch {
        if (disposed) return view
        view = {
          ...view,
          warnings: [
            ...new Set([
              ...view.warnings,
              '同步失败 · ' + (view.sync ? '保留上次快照' : '请检查 CLI 和本地存储'),
            ]),
          ],
        }
        broadcast()
        await status()
        return view
      }
    }).finally(() => {
      inflight = undefined
    })
    return inflight
  }
  async function show(msg: string) {
    hint = msg.slice(0, 62)
    clearTimeout(timer)
    timer = setTimeout(() => {
      hint = ''
      void status()
    }, 6500)
    timer.unref?.()
    await status()
  }
  async function navigate(
    a: Action,
    c: Card | undefined,
    fromRail: boolean,
    request?: AbortSignal,
  ) {
    cancelNavigation()
    const controller = (navigation = new AbortController())
    const abort = () => controller.abort()
    request?.addEventListener('abort', abort, { once: true })
    const invoke = call === cli ? scopedCli(controller.signal) : call
    const start = workspaceRevision
    const current = () => !disposed && !controller.signal.aborted && !request?.aborted
    const cancelled = { ok: false, cancelled: true }
    const stillHere = (target?: string) =>
      current() && (!target || start === workspaceRevision || workspace === target)
    // One attempt immediately after the native operation. No timer or sidebar/workspace
    // subscription can open the panel again after a manual selection.
    async function restore(target?: string) {
      if (fromRail && stillHere(target)) await openRail(invoke).catch(() => {})
    }
    try {
      if (a.op === 'create') {
        const col = view.columns.find((x) => x.id === a.key)!
        const title = String(a.value).trim()
        if (title) await copy(title)
        if (!current() || start !== workspaceRevision) return cancelled
        const result = await api.host.call('workspace.open', { workspaceId: col.workspace! })
        if (!result.opened) throw new Error('无法打开工作区')
        await restore(col.workspace)
        if (stillHere(col.workspace))
          await show('▦ ' + (title ? '标题已复制 · ' : '') + '请点群内原生 + 新建')
        return { ok: true }
      }
      if (c?.bot) {
        try {
          await focus(invoke, c)
          // Standalone bot chat worktree IDs need not equal the bot's native workspace.
          await restore(c.source === OTHER ? undefined : c.workspace)
          return { ok: true, focused: true }
        } catch {
          if (!current() || start !== workspaceRevision) return cancelled
          if (!c.workspace) throw new Error('无法打开会话')
        }
      }
      requireValid(c?.workspace)
      const hint =
        (c.bot ? '未聚焦，请选' : '请选择') +
        (c.source === OTHER ? '标签' : '线程') +
        ' · ' +
        summaryText(c.label, 36)
      const result = await api.host.call('workspace.open', { workspaceId: c.workspace })
      if (!result.opened) throw new Error('无法打开工作区')
      await restore(c.workspace)
      if (!stillHere(c.workspace)) return cancelled
      await show('▦ ' + hint)
      return { ok: false, focused: false, hint }
    } finally {
      request?.removeEventListener('abort', abort)
      if (navigation === controller) navigation = undefined
    }
  }
  async function handle(input: unknown, signal?: AbortSignal, fromRail = false) {
    const a = validate(input, view)
    requireValid(!disposed && !signal?.aborted)
    if (a.op === 'refresh') return refresh()
    if (a.op === 'snapshot') return view
    if (a.op === 'open') {
      cancelNavigation()
      await open(api)
      return { ok: true }
    }
    const c = view.cards.find((x) => x.key === a.key)
    if (a.op === 'detail')
      return detail(
        call,
        data!.sources.find((x) => x.key === a.key)!,
        a.number ?? undefined,
      )
    if (['jump', 'create'].includes(a.op)) return navigate(a, c, fromRail, signal)
    return serial(async () => {
      requireValid(data && local && !disposed && !signal?.aborted)
      validate(a, view)
      const current = view.cards.find((x) => x.key === a.key)
      if (a.op === 'rename') {
        requireValid(current && a.expected === expected(view, 'rename', current.key))
        await rename(call, current, current.label)
        return { ok: true }
      }
      if (a.op === 'regenerate') {
        requireValid(current && makeTitle && eligible(current))
        titles.offer(current.key, true)
        return view
      }
      const draft = structuredClone(local)
      if (a.op === 'days') await api.settings.set('archiveDays', Number(a.value))
      else change(draft, view, a, Date.now())
      const unlock =
        a.op === 'alias' && !String(a.value).trim() && current && makeTitle && eligible(current)
      if (unlock) titles.cancel(current!.key)
      const result = await commit(draft, data, view.sync, view.warnings)
      if (unlock) titles.offer(current!.key, true)
      return result
    })
  }
  return {
    refresh,
    handle,
    context,
    snapshot: () => view,
    lastAttempt: () => lastAttempt,
    cancelNavigation,
    dispose() {
      disposed = true
      cancelNavigation()
      titles.dispose()
      clearTimeout(timer)
    },
  }
}
export function connect(api: OrcaWorkerApi, board: ReturnType<typeof service>) {
  return api.panels.handle('board.action', async (input, ctx) => {
    const { surface, contributionId } = ctx.panel
    requireValid(
      ((surface === 'editor' && contributionId === 'kanban') ||
        (surface === 'panel' && contributionId === 'rail')) &&
        !ctx.signal.aborted,
    )
    return JSON.parse(
      JSON.stringify(
        await board.handle(input, ctx.signal, surface === 'panel' && contributionId === 'rail'),
      ),
    )
  })
}
let stop: (() => void) | undefined
export default function activate(api: OrcaWorkerApi) {
  const board = service(api, collect, cli, copyTitle, generate)
  const command = api.commands.register('board.open', () => {
    board.cancelNavigation()
    return openBoard(api)
  })
  const bridge = connect(api, board)
  const detachAgenda = connectAgenda(api, board.snapshot)
  let received = false
  const listenerContext = api.events.on('workspace.changed', ({ context }) => {
    received = true
    board.context(context?.workspaceId)
  })
  void api.host
    .call('workspace.readContext', {})
    .then((ctx) => {
      if (!received) board.context(ctx?.workspaceId)
    })
    .catch(() => {})
  // The frame drives foreground updates. Closing or hiding it leaves the worker heartbeat.
  let timer: ReturnType<typeof setTimeout>
  const tick = () => {
    const remaining = 60000 - (Date.now() - board.lastAttempt())
    if (remaining <= 0) void board.refresh()
    timer = setTimeout(tick, remaining > 0 ? remaining : 60000)
    timer.unref?.()
  }
  const listener = api.settings.onDidChange(() => void board.refresh())
  stop = () => {
    clearTimeout(timer)
    listener.dispose()
    command.dispose()
    detachAgenda()
    bridge.dispose()
    listenerContext.dispose()
    board.dispose()
  }
  tick()
}
export function deactivate() {
  stop?.()
  stop = undefined
}
