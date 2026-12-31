import { homedir } from 'node:os'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  compact,
  summaryText,
  redact,
  OTHER,
  type Source,
  type Column,
  type Link,
  type Detail,
  type Utterance,
} from './model'

// These are wire records, never persisted. Only explicitly selected values cross the bridge.
type Row = Record<string, any>
export type Cli = (...args: string[]) => Promise<Row>
const BIN = '/Applications/Orca.app/Contents/Resources/bin/orca'
const DB = homedir() + '/Library/Application Support/Orca/orchestration.db'
function run(file: string, args: string[], signal?: AbortSignal) {
  return new Promise<string>((resolve, reject) =>
    execFile(
      file,
      args,
      {
        encoding: 'utf8',
        signal,
        timeout: 6500,
        killSignal: 'SIGKILL',
        maxBuffer: 24 * 1024 * 1024,
        shell: false,
      },
      (error, out) => (error ? reject(new Error('读取超时或不可用')) : resolve(out)),
    ),
  )
}
function check(v: unknown): asserts v {
  if (!v) throw new Error('数据格式异常')
}
export function scopedCli(signal?: AbortSignal): Cli {
  return async (...args) => {
    const j = JSON.parse(await run(BIN, [...args, '--json'], signal))
    check(j.ok && j.result && !j.result.truncated && !j.result.hostScope?.omittedHostIds?.length)
    return j.result
  }
}
export const cli = scopedCli()
export async function openRail(call: Cli) {
  await call('plugin', 'open', 'local.group-kanban', '--panel', 'rail')
}
export function id(s: unknown): string {
  check(typeof s === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,199}$/.test(s))
  return s
}
function name(s: unknown): string {
  check(typeof s === 'string' && s.trim() && !/^\s*-|[\x00-\x1f\x7f]/.test(s) && s.length <= 128)
  return s
}
function arr(a: unknown): Row[] {
  check(Array.isArray(a))
  return a
}
const digest = (s: string) => (s ? createHash('sha256').update(s).digest('hex') : '')
const stamp = (n: unknown) => (typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : 0)
export async function pages(call: Cli, field: 'items' | 'runs', args: string[]) {
  const rows: Row[] = [],
    seen = new Set<string>()
  let cursor = ''
  do {
    const page = await call(...args, '--limit', '100', ...(cursor ? ['--cursor', cursor] : []))
    rows.push(...arr(page[field]))
    cursor = page.nextCursor ?? ''
    check(
      typeof cursor === 'string' &&
        !seen.has(cursor) &&
        !cursor.startsWith('-') &&
        cursor.length < 4096 &&
        seen.size < 200,
    )
    seen.add(cursor)
  } while (cursor)
  return rows
}
export type Mapping = {
  groups: Column[]
  seats: Map<string, string>
  threads: Map<string, Source>
  messages: Row[]
}
function empty(): Mapping {
  return { groups: [], seats: new Map(), threads: new Map(), messages: [] }
}
function blank(key: string, title: string, source = OTHER): Source {
  return {
    key,
    title,
    source,
    summary: '',
    activity: 0,
    seq: 0,
    turn: 0,
    owner: '',
    working: false,
    items: [],
  }
}
export function parseMapping(rows: Row[]) {
  const map = empty()
  for (const row of rows) {
    if (row.kind === 'message') continue
    const g = JSON.parse(row.record)
    check(
      row.kind === 'group' &&
        id(g.id) === row.gid &&
        compact(g.name) &&
        (!('threads' in g) || Array.isArray(g.threads)),
    )
    const group = 'g:' + g.id,
      workspace = 'folder:' + id(g.folderWorkspaceId)
    map.groups.push({ id: group, name: compact(g.name, 70), workspace })
    for (const [idx, t] of [g, ...(g.threads ?? [])].entries()) {
      const key = group + '/' + (idx ? id(t.id) : 'main')
      check(!map.threads.has(key) && arr(t.members).length > 0)
      const card = blank(
        key,
        idx ? compact(t.title) || '子线程 ' + idx : '主聊 · ' + compact(g.name),
        group,
      )
      card.workspace = workspace
      card.dialogue = []
      card.excerpts = []
      card.rounds = 0
      map.threads.set(key, card)
      for (const m of t.members) {
        const seat = id(m.sessionId)
        check(!map.seats.has(seat))
        map.seats.set(seat, key)
      }
    }
  }
  for (const row of rows.filter((x) => x.kind === 'message')) {
    const m = JSON.parse(row.record)
    const key = 'g:' + id(row.gid) + '/' + (m.threadId == null ? 'main' : id(m.threadId))
    check(
      (m.turns === undefined ||
        (Array.isArray(m.turns) && m.turns.every((t: Row) => t && typeof t === 'object'))) &&
        m.groupId === row.gid &&
        map.threads.has(key) &&
        stamp(row.seq) &&
        stamp(m.createdAt) &&
        typeof m.author?.kind === 'string' &&
        (m.text == null || typeof m.text === 'string'),
    )
    map.messages.push({ ...m, key, seq: row.seq })
  }
  return map
}
export async function readMapping(file = DB) {
  // A single read transaction sees WAL commits. Never use immutable=1 on a live database.
  const sql = `PRAGMA query_only=ON; PRAGMA temp_store=MEMORY; BEGIN;
 SELECT 'group' kind,id gid,0 seq,record FROM bot_groups
 UNION ALL SELECT 'message',group_id,sequence,record FROM bot_group_messages
 ORDER BY seq; COMMIT;`
  const out = await run('/usr/bin/sqlite3', [
    '-init',
    '/dev/null',
    '-readonly',
    '-batch',
    '-bail',
    '-json',
    file,
    sql,
  ])
  return parseMapping(arr(JSON.parse(out.trim() || '[]')))
}
export type Feed = { chats: Row[]; agents: Row[]; items: Row[]; runs: Row[]; automations: Row[] }
const failed = (r: Row) =>
  /^(failed|error|dispatch_failed|timed_out|launch_failed|execution_failed)$/.test(r.status)
function inRun(r: Row, t: number) {
  const start = stamp(r.startedAt) || stamp(r.createdAt)
  const end = stamp(r.endedAt) || stamp(r.completedAt) || stamp(r.outputSnapshot?.capturedAt)
  return !!start && t >= start - 1000 && t <= (end ? end + 5000 : start + 15 * 60000)
}
function link(i: Row): Link {
  check(Number.isSafeInteger(i.number) && i.number > 0 && typeof i.status === 'string')
  const q = i.status === 'needs_you' ? i.question : undefined
  const question = q?.decisions?.length
    ? summaryText(q.decisions[0]?.question, 80)
    : summaryText(q?.gist, 80) || summaryText(q?.text, 80)
  return {
    ...(typeof i.uid === 'string'
      ? { itemUid: i.uid }
      : typeof i.itemUid === 'string'
        ? { itemUid: i.itemUid }
        : {}),
    ...(typeof i.agendaTaskId === 'string' ? { agendaTaskId: i.agendaTaskId } : {}),
    ...(typeof i.dueDate === 'string' ? { dueDate: i.dueDate } : {}),
    askQuestion: /[\p{L}\p{N}]/u.test(question) ? question : '',
    number: i.number,
    status: i.status,
    title: summaryText(i.title),
    event: q?.eventId ? id(q.eventId) : '',
    askedAt: stamp(q?.asked?.at),
    gist: summaryText(q?.gist) || summaryText(q?.decisions?.[0]?.question) || summaryText(q?.text),
  }
}
function valid(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && value.trim() !== 'NO_REPLY'
}
export function groupLines(m: Row): Utterance[] {
  const lines: Utterance[] = []
  if (m.author.kind === 'owner' && valid(m.text))
    lines.push({ who: '主人', text: m.text, at: m.createdAt })
  for (const t of m.turns || [])
    if (valid(t.reply))
      lines.push({
        who: compact(t.botName, 40) || '助手',
        text: t.reply,
        at: stamp(t.endedAt) || m.createdAt,
      })
  return lines
}
export function merge(feed: Feed, map: Mapping, previous: Source[] = [], now = Date.now()) {
  const source = new Map(Array.from(map.threads, ([k, v]) => [k, { ...v, items: [...v.items] }]))
  const old = new Map(previous.map((s) => [s.key, s]))
  const active = new Map<string, Row>()
  const sessions = new Map<string, Row>()
  const runs = new Map<string, Row[]>(),
    history = new Map<string, Row[]>()
  const automation = new Map(feed.automations.map((a) => [a.id, a]))
  for (const r of [...feed.runs].sort((a, b) => b.createdAt - a.createdAt)) {
    const task = id(r.automationId)
    if (!history.has(task)) history.set(task, [])
    history.get(task)!.push(r)
    const target = r.chatSessionId || r.runContext?.chatSessionId || r.sourceContext?.chatSessionId
    if (target) {
      const k = id(target)
      if (!runs.has(k)) runs.set(k, [])
      runs.get(k)!.push(r)
    }
  }
  for (const a of feed.agents)
    if (a.kind === 'chat' && a.orcaSessionId) {
      const k = id(a.orcaSessionId.replace(/^orca_session_id:/, ''))
      active.set(k, a)
      sessions.set(k, { id: k })
    }
  for (const c of feed.chats) sessions.set(id(c.id), c)
  const alerts = new Map<string, Source[]>()
  for (const m of [...map.messages].sort((a, b) => a.seq - b.seq)) {
    const s = source.get(m.key)!
    if (
      m.automationRun ||
      m.automationId ||
      m.automationRunId ||
      m.fromAutomation ||
      m.author.kind === 'automation'
    )
      continue
    if (
      m.author.kind !== 'owner' &&
      (m.turns ?? []).some((t: Row) => runs.get(t.sessionId)?.some((r) => inRun(r, m.createdAt)))
    )
      continue
    // Iterate in sequence order, replacing (never accumulating) the last real turn.
    const age = now - m.createdAt
    s.inFlight = age >= 0 && age < 20 * 60000 && !!m.turns?.some((t: Row) => !t.endedAt)
    s.workAt = s.inFlight ? m.createdAt : 0
    // Bot envelopes are routing notices. Even mailbox turns may contain real replies.
    const raw = groupLines(m)
    if (!raw.length) continue
    for (const line of raw) {
      if (line.at >= (s.messageAt || 0)) {
        s.summary = summaryText(line.text) || s.summary
        s.messageAt = line.at
      }
    }
    const lines = raw.map((line) => ({ ...line, text: compact(redact(line.text), 1800) }))
    s.rounds = (s.rounds || 0) + 1
    s.seq = Math.max(s.seq, m.seq)
    s.lastReplyAt = Math.max(
      s.lastReplyAt || 0,
      ...lines.slice(m.author.kind === 'owner' && valid(m.text) ? 1 : 0).map((x) => x.at),
    )
    s.activity = s.messageAt!
    s.dialogue = [...(s.dialogue || []), ...lines].sort((a, b) => a.at - b.at).slice(-6)
  }
  for (const s of source.values()) {
    s.excerpts = s.dialogue
    s.messageDigest = digest(JSON.stringify(s.dialogue))
  }
  // Only a chats row owns both pieces of the target. Agent presence improves rank, never gates it.
  const seatRanks = new Map<string, number>()
  for (const [sid, c] of sessions) {
    const a = active.get(sid),
      key = map.seats.get(sid)
    const related = runs.get(sid) ?? []
    const t = stamp(c.lastTurn?.at) || stamp(a?.updatedAt)
    const current = related.find((r) => inRun(r, t))
    const working = a?.state === 'working' && !current
    if (key) {
      const s = source.get(key)!
      if (c.bot) {
        const tier = c.closed ? 0 : working ? 3 : a ? 2 : 1
        const rank = tier * 2 + Number(c.bot === '总管家')
        const best = seatRanks.get(key) ?? -1
        if (rank > best || (rank === best && sid < s.session!)) {
          seatRanks.set(key, rank)
          s.bot = c.bot
          s.session = sid
        }
      }
      s.working ||= working
      if (working) s.workAt = Math.max(s.workAt || 0, t, stamp(a?.updatedAt))
      continue
    }
    const s = blank('s:' + sid, compact(c.title || a?.title, 90) || '未命名会话')
    s.session = sid
    s.bot = c.bot
    s.workspace = a?.worktreeId
    s.working = working
    if (working) s.workAt = Math.max(t, stamp(a?.updatedAt))
    const run = related[0],
      config = run && automation.get(run.automationId)
    const previouslyRegular = old.has(s.key) && !old.get(s.key)?.run
    const dedicated =
      !previouslyRegular &&
      !!run &&
      !!run.chatSessionId &&
      !c.home &&
      !config?.reuseSession &&
      (!config?.bot || config.bot.runsIn === 'new') &&
      related.length === 1 &&
      !!current &&
      !!run.title &&
      (c.title || a?.title) === run.title
    if (dedicated) {
      s.run = run.automationId
      s.summary = failed(run) ? '自动运行失败' : '自动运行 · ' + compact(run.status)
      s.activity = stamp(run.createdAt)
      alerts.set(s.run!, [...(alerts.get(s.run!) ?? []), s])
    } else if (current) {
      const last = old.get(s.key)
      if (last && !last.run)
        Object.assign(s, {
          activity: last.activity,
          turn: last.turn,
          summary: last.summary,
          owner: last.owner,
          filtered: true,
        })
      else {
        s.summary = '已过滤自动化活动'
        s.activity = stamp(c.previousActivity)
        s.filtered = true
      }
    } else {
      const owner = c.lastAsked || a?.ownerText || ''
      s.summary =
        summaryText(c.lastSaid) || summaryText(a?.lastAssistantMessage) || summaryText(owner)
      s.messageDigest = digest(c.lastSaid || a?.lastAssistantMessage || '')
      s.owner = a?.savedOwner || digest(owner)
      s.turn = t
      s.activity = t || stamp(c.lastActivityAt)
      const before = old.get(s.key)
      if (
        !c.lastTurn?.at &&
        before &&
        before.owner === s.owner &&
        before.messageDigest === s.messageDigest
      ) {
        s.activity = before.activity
        s.turn = before.turn
      }
      s.excerpts = [
        { who: '主人', at: 0, text: summaryText(owner, 500) },
        {
          who: '助手',
          at: s.working ? 0 : s.turn,
          text: summaryText(c.lastSaid || a?.lastAssistantMessage, 500),
        },
      ].filter((l) => !!l.text)
    }
    if (sid.startsWith('bot-group-member-')) {
      // A lost group mapping must never promote seat automation or mail into dialogue.
      s.summary = '群映射暂不可用'
      s.filtered = true
      s.owner = ''
      s.turn = 0
      s.activity = 0
    }
    source.set(s.key, s)
  }
  for (const i of feed.items) {
    if (i.closedAt || ['done', 'cancelled', 'canceled'].includes(i.status)) continue
    const sid = id(i.chat?.id),
      key = map.seats.get(sid) ?? 's:' + sid
    const s = source.get(key) ?? {
      ...blank(key, compact(i.chat.title) || '关联会话'),
      session: sid,
      bot: name(i.owner.name),
    }
    for (const l of Array.isArray(i.links) ? i.links : []) {
      if (
        l?.kind !== 'dispatch' ||
        l.settledAt ||
        /^(completed|succeeded|done|failed|cancelled|canceled|stopped)$/i.test(l.state)
      )
        continue
      s.dispatching = true
      s.workAt = Math.max(s.workAt || 0, stamp(l.startedAt))
    }
    const item = link(i)
    if (!s.items.some((x) => x.number === item.number)) s.items.push(item)
    source.set(key, s)
  }
  for (const [task, list] of alerts) {
    const h = history.get(task)!
    const count = list.filter((x) => x.items.some((i) => i.status === 'needs_you')).length
    const failures = h.length >= 2 && failed(h[0]) && failed(h[1])
    if (count || failures) {
      const head =
        list
          .filter((x) => x.items.some((i) => i.status === 'needs_you'))
          .sort((a, b) => b.activity - a.activity)[0] ??
        list.find((x) => x.session === h[0].chatSessionId) ??
        list[0]
      head.alert = [count ? count + ' 条运行需拍板' : '', failures ? '连续运行失败' : '']
        .filter(Boolean)
        .join(' · ')
      head.items = [...new Map(list.flatMap((x) => x.items).map((i) => [i.number, i])).values()]
      head.title = head.alert + ' · ' + head.title
    }
  }
  for (const s of source.values()) {
    s.items.sort(
      (a, b) =>
        Number(b.status === 'needs_you') - Number(a.status === 'needs_you') ||
        b.askedAt - a.askedAt,
    )
    const q = s.items.find((i) => i.status === 'needs_you')
    s.summary = s.summary || q?.gist || q?.title || s.items[0]?.title || '暂无有效消息'
    s.activity = Math.max(s.activity, q?.askedAt ?? 0)
  }
  return [...source.values()]
}
async function pool<T, U>(rows: T[], fn: (row: T) => Promise<U>) {
  const out: U[] = []
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(4, rows.length) }, async () => {
      while (next < rows.length) {
        const i = next++
        out[i] = await fn(rows[i])
      }
    }),
  )
  return out
}
export async function collect(call: Cli = cli, privateRead = readMapping, previous: Source[] = []) {
  const warnings: string[] = []
  let map = await privateRead().catch(() => {
    warnings.push('群映射不可用 · 仅公开 CLI，可手工归组')
    return empty()
  })
  const [bots, agents, runs, autos, rules] = await Promise.all([
    call('bot', 'list'),
    call('agent', 'list'),
    pages(call, 'runs', ['automations', 'runs']),
    call('automations', 'list'),
    call('workspace', 'cleanup', 'rules'),
  ])
  const parts = await pool(
    arr(bots.bots).filter((b) => !b.on && !b.remote),
    async (b) => {
      const bot = name(b.name)
      const chats = await call('bot', 'chats', '--bot', bot, '--all')
      const items = await pages(call, 'items', ['bot', 'item', 'list', '--bot', bot])
      return { chats: arr(chats.chats).map((c) => ({ ...c, bot })), items }
    },
  )
  const chats = parts.flatMap((x) => x.chats),
    items = parts.flatMap((x) => x.items)
  const entries = arr(agents.agents)
  if (
    !warnings.length &&
    chats.some(
      (c: Row) => !c.closed && c.id.startsWith('bot-group-member-') && !map.seats.has(c.id),
    )
  ) {
    warnings.push('群席位校验失败 · 仅公开 CLI，可手工归组')
    map = empty()
  }
  const known = new Set(chats.map((c: Row) => c.id))
  const ordinary = entries.filter(
    (a) =>
      a.kind === 'chat' &&
      a.orcaSessionId &&
      !known.has(a.orcaSessionId) &&
      !map.seats.has(a.orcaSessionId),
  )
  await pool(ordinary, async (a) => {
    const sid = id(a.orcaSessionId.replace(/^orca_session_id:/, ''))
    const before = previous.find((s) => s.key === 's:' + sid)
    if (before && !before.filtered && !before.run && before.turn === a.updatedAt) {
      a.savedOwner = before.owner
      return
    }
    try {
      const log = await call('agent', 'read', 'orca_session_id:' + sid, '--limit', '100')
      const user = arr(log.entries)
        .reverse()
        .find((e) => e.kind === 'message' && e.role === 'user')
      a.ownerText = user?.text || ''
      if (!user && before) a.savedOwner = before.owner
    } catch {
      a.savedOwner = before?.owner
      warnings.push('部分工作区缺少发言信息')
    }
  })
  const input = { agents: entries, chats, items, runs, automations: arr(autos.automations) }
  let sources: Source[]
  try {
    sources = merge(input, map, previous)
  } catch (error) {
    if (!map.groups.length) throw error
    map = empty()
    warnings.push('群数据变化 · 仅公开 CLI，可手工归组')
    sources = merge(input, map, previous)
  }
  const days = rules.inactive?.afterDays
  check(Number.isSafeInteger(days) && days > 0)
  return { sources, groups: map.groups, warnings: [...new Set(warnings)], days }
}
export function itemDetail(r: Row): Detail {
  const i = r.item,
    q = i.status === 'needs_you' ? i.question : undefined
  const events = arr(r.events)
  const lastAsk = events.filter((e) => e.data?.ask).at(-1)?.id
  return {
    number: i.number,
    title: summaryText(i.title),
    status: i.status,
    context:
      summaryText(q?.gist, 112) ||
      (q?.decisions?.length ? '' : summaryText(q?.text || i.description || i.doneMeans, 112)),
    events: events
      .filter(
        (e) =>
          !(
            q &&
            ((e.id && e.id === (q.eventId || lastAsk)) || (q.text && e.data?.text === q.text))
          ),
      )
      .map((e) => {
        const d = e.data ?? {}
        const text = [
          d.title,
          d.text,
          d.note,
          d.description,
          d.answer,
          d.reason,
          d.from && d.to ? d.from + ' → ' + d.to : d.status,
          d.doneMeans,
          d.ask?.context,
          ...(Array.isArray(d.links)
            ? d.links.map((l: Row | string) => (typeof l === 'string' ? l : l.title || l.ref))
            : []),
          ...(Array.isArray(d.automations) ? d.automations.map((a: Row) => a.name) : []),
          ...(d.ask?.questions ?? []).map((a: Row) =>
            [
              a.prompt,
              ...(a.options ?? []).map((o: Row, j: number) => j + 1 + '. ' + o.label),
            ].join('\n'),
          ),
        ]
          .filter((x) => typeof x === 'string' && x)
          .join('\n')
        return {
          at: e.at,
          who: e.actor?.name || e.actor?.kind || '系统',
          text: summaryText(text, 1800) || summaryText(e.kind),
          replaced: !!d.ask && e.id !== (q?.eventId || lastAsk),
        }
      }),
    questions: (q?.decisions ?? []).map((d: Row) => ({
      question: summaryText(d.question, 1800),
      replies: arr(d.replies ?? []).map((o) => ({
        label: summaryText(o.label, 500),
        recommended: o.recommended === true,
      })),
    })),
  }
}
export async function conversation(call: Cli, s: Source, limit = 100): Promise<Utterance[]> {
  if (s.dialogue) return s.dialogue
  if (s.key.startsWith('g:') || s.session?.startsWith('bot-group-member-') || s.filtered || s.run)
    return []
  const log = await call(
    'agent',
    'read',
    'orca_session_id:' + id(s.session),
    '--limit',
    String(limit),
  )
  const messages = arr(log.entries)
    .filter((e) => e.kind === 'message' && ['user', 'assistant'].includes(e.role) && valid(e.text))
    .map((e) => ({
      who: e.role === 'user' ? '主人' : '助手',
      text: compact(redact(e.text), 1800),
      at: stamp(e.at),
    }))
  // agent read can omit per-message times. Only the latest message has a turn anchor.
  const last = messages.at(-1)
  if (last && !last.at && s.turn && (!s.working || last.who === '主人')) last.at = s.turn
  return messages
}
export async function detail(call: Cli, s: Source, num?: number): Promise<Detail> {
  if (num !== undefined) {
    check(s.items.some((i) => i.number === num) && Number.isSafeInteger(num))
    const [r, lines] = await Promise.all([
      call('bot', 'item', 'show', String(num)),
      conversation(call, s).catch(() => []),
    ])
    check(r.item.number === num)
    return { ...itemDetail(r), dialogue: lines.slice(-6) }
  }
  check(!s.items.length)
  return {
    title: summaryText(s.title),
    status: '最近对话',
    questions: [],
    context: '',
    events: [],
    dialogue: (await conversation(call, s)).slice(-6),
  }
}
export function rename(call: Cli, s: Source, title: string) {
  check((s.source === OTHER || !!s.bot) && title && !/^[-]|[\x00-\x1f\x7f]/.test(title))
  return call('chat', 'rename', '--session', id(s.session), '--name', title)
}
export async function focus(call: Cli, s: Source) {
  const result = await call('bot', 'chats', 'open', id(s.session), '--bot', name(s.bot), '--focus')
  if (result.ok === false || result.focused !== true) throw new Error('会话未聚焦')
}
