export const DAY = 86400000
export const OTHER = 'other'
export type Status = 'decision' | 'reply' | 'running' | 'confirmed' | 'archived'
export type Column = { id: string; name: string; workspace?: string; collapsed?: boolean }
export type Link = {
  itemUid?: string
  agendaTaskId?: string
  dueDate?: string
  number: number
  status: string
  title: string
  event: string
  askedAt: number
  gist: string
  askQuestion?: string
}
export type Utterance = { at: number; who: string; text: string }
export type Brief = { day: string; bg: string; done: string; ask: string }
export function beijing(at = Date.now()) {
  return new Date(at + 8 * 3600000).toISOString()
}
export const today = (at = Date.now()) => beijing(at).slice(0, 10)
export type Watermark = {
  count: number
  seq: number
  at: number
  items: number[]
  anchor?: string
  hadDecision?: boolean
}
export type Source = {
  dialogue?: Utterance[]
  excerpts?: Utterance[]
  rounds?: number
  lastReplyAt?: number
  key: string
  source: string
  title: string
  summary: string
  activity: number
  seq: number
  turn: number
  owner: string
  working: boolean
  inFlight?: boolean
  dispatching?: boolean
  workAt?: number
  messageDigest?: string
  items: Link[]
  session?: string
  bot?: string
  workspace?: string
  run?: string
  alert?: string
  messageAt?: number
  filtered?: boolean
}
export type Card = Source & {
  autoBrief?: Brief
  column: string
  label: string
  pinned: boolean
  status: Status
  red: boolean
  waiting: boolean
  confirmedAt: number
  alias: string
}
type Mark = {
  confirmedAt: number
  lastMessageSeq: number
  lastTurnAt: number
  needsYouEventId: string[]
  owner: string
  lastReplyAt?: number
}
export type Local = {
  schemaVersion: 1
  baselineAt: number
  order: string[]
  custom: Column[]
  collapsed: string[]
  cards: Record<
    string,
    {
      mark?: Mark
      alias?: string
      manualAlias?: string
      autoBrief?: Brief
      autoBriefWatermark?: Watermark
      autoTitle?: string
      autoTitleWatermark?: Watermark
      edit?: number
      column?: string
      pinned?: boolean
      seen?: boolean
    }
  >
}
export type View = {
  revision?: number
  instance?: string
  workspace?: string
  columns: Column[]
  cards: Card[]
  sync: number
  warnings: string[]
  days: number
  override: number
  seconds: number
}
export function fresh(now: number): Local {
  return { schemaVersion: 1, baselineAt: now, custom: [], order: [], collapsed: [], cards: {} }
}
export function columns(local: Local, groups: Column[]) {
  const list = [...groups, ...local.custom]
  for (const c of list) if (!local.order.includes(c.id)) local.order.push(c.id)
  list.sort((a, b) => local.order.indexOf(a.id) - local.order.indexOf(b.id))
  return [...list, { id: OTHER, name: '其他会话' }].map((c) => ({
    ...c,
    collapsed: local.collapsed.includes(c.id),
  }))
}
const questionIds = (s: Source) =>
  s.items.filter((i) => i.status === 'needs_you').map((i) => i.number + '/' + i.event)
export function mark(s: Source, at: number): Mark {
  return {
    confirmedAt: at,
    lastMessageSeq: s.seq,
    lastTurnAt: s.turn,
    needsYouEventId: questionIds(s),
    owner: s.owner,
    lastReplyAt: s.lastReplyAt || 0,
  }
}
// Match complete trailing status phrases only. Keep topics such as 测试中间件 and 研发中心.
const transient =
  /[\s·:：,，—\-（(【\[]*(?:正在)?(?:压测中|测试中|进行中|处理中|等待中|运行中|执行中|验证中|部署中|调试中|修复中|开发中|排查中|审核中|复核中|调研中|分析中|跟进中|推进中|生成中|同步中|待(?:您|你)?(?:拍板|确认|回复|决策)|需拍板|已完成|已暂停)[\s。.!！…）)】\]]*$/u
export function topicTitle(value = '') {
  return value.trim().replace(transient, '').trim()
}
export function primaryItem(c: Card) {
  return (
    c.items.find((i) => i.status === 'needs_you' && i.askQuestion) ??
    c.items.find((i) => i.status === 'needs_you') ??
    c.items[0]
  )
}
export function decisionText(c: Card, number?: number) {
  const selected = number === undefined ? primaryItem(c) : c.items.find((i) => i.number === number)
  if (c.red || c.items.some((i) => i.status === 'needs_you'))
    return selected?.status === 'needs_you' ? selected.askQuestion || '' : ''
  // A waiting Item has no outstanding owner question. Do not revive an old model guess.
  return c.waiting || c.items.some((i) => i.status === 'waiting') ? '' : c.autoBrief?.ask || ''
}
export function project(s: Source, local: Local, cols: Column[], days: number, now: number): Card {
  const pref = (local.cards[s.key] ??= {})
  const red = s.items.some((i) => i.status === 'needs_you')
  const waiting = s.items.some((i) => i.status === 'waiting')
  const activeWork = !!(s.working || s.inFlight || s.dispatching)
  const running = waiting || activeWork
  const cold =
    !pref.seen &&
    !s.filtered &&
    s.activity < local.baselineAt - 7 * DAY &&
    !red &&
    !running &&
    !s.alert
  if (cold) pref.mark = mark(s, s.activity || 1)
  pref.seen = true
  const m = pref.mark
  if (m) {
    const question = s.items.some(
      (i) =>
        i.status === 'needs_you' &&
        !m.needsYouEventId.includes(i.number + '/' + i.event) &&
        i.askedAt > m.confirmedAt,
    )
    const message = s.seq > m.lastMessageSeq && (s.messageAt ?? s.activity) > m.confirmedAt
    const owner = !!s.owner && s.owner !== m.owner && s.turn > Math.max(m.lastTurnAt, m.confirmedAt)
    const reply = (s.lastReplyAt || 0) > Math.max(m.lastReplyAt || 0, m.confirmedAt)
    const work = activeWork && Math.max(s.messageAt || 0, s.workAt || 0, s.turn) > m.confirmedAt
    if (question || message || owner || reply || work) delete pref.mark
  }
  const at = pref.mark?.confirmedAt ?? 0
  const archived =
    at && !s.items.length && !s.filtered && days > 0 && now - Math.max(at, s.activity) >= days * DAY
  const status: Status = archived
    ? 'archived'
    : at
      ? 'confirmed'
      : activeWork
        ? 'running'
        : red
          ? 'decision'
          : running
            ? 'running'
            : 'reply'
  if (pref.manualAlias === undefined && pref.alias) pref.manualAlias = pref.alias
  const outdatedAsk =
    pref.autoBriefWatermark?.hadDecision ||
    pref.autoBriefWatermark?.items.some((n) => !s.items.some((i) => i.number === n))
  const column = cols.some((c) => c.id === pref.column) ? pref.column! : s.source
  return {
    ...s,
    autoBrief: pref.autoBrief?.bg
      ? {
          ...pref.autoBrief,
          ask: red || waiting || outdatedAsk ? '' : pref.autoBrief.ask,
          done: pref.autoBrief.day === today(now) ? pref.autoBrief.done : '',
        }
      : undefined,
    column,
    label:
      pref.manualAlias ||
      topicTitle(pref.autoTitle) ||
      topicTitle(s.items.find((i) => i.title)?.title) ||
      topicTitle(cleanOriginal(s.title)) ||
      '未命名会话',
    alias: pref.manualAlias || '',
    pinned: !!pref.pinned,
    red,
    waiting,
    confirmedAt: at,
    status,
  }
}
export function pinned(cards: Card[]) {
  return cards.filter((c) => c.pinned && c.status !== 'archived').slice(0, 5)
}
export function sortCards(cards: Card[]) {
  return [...cards].sort(
    (a, b) =>
      Number(b.red) - Number(a.red) ||
      Number(!!b.alert) - Number(!!a.alert) ||
      b.activity - a.activity,
  )
}
export function routine(c: Card) {
  return !!c.run && !c.alert && !c.pinned && !c.alias && c.column === OTHER
}
export function splitOthers(cards: Card[]) {
  const runs = sortCards(cards.filter(routine))
  const rank = (c: Card) =>
    c.status === 'decision'
      ? 4
      : c.alert
        ? 3
        : c.items.length || c.pinned || c.alias || c.owner
          ? 2
          : 1
  const candidates = cards
    .filter((c) => !routine(c))
    .sort((a, b) => rank(b) - rank(a) || b.activity - a.activity)
  const cutoff = Math.max(10, candidates.filter((c) => c.status === 'decision').length)
  return {
    top: sortCards(candidates.slice(0, cutoff)),
    early: sortCards(candidates.slice(cutoff)),
    runs: sortCards(runs),
  }
}
export function compact(s: unknown, n = 150) {
  return typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, n) : ''
}
// Only complete thematic-break lines qualify. Inline hyphens and signed numbers are content.
export function stripMarkdownRules(text: string) {
  return text.replace(/^[ \t]*(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/gm, '')
}
// Redact before shortening, including when the input is already a CLI preview.
// Drop whole routing/credential envelopes rather than leaving an unlabelled payload.
export function redact(value: unknown) {
  if (typeof value !== 'string') return ''
  const text = value
    .normalize('NFC')
    .replace(/[０-９Ａ-Ｚａ-ｚ＠／＼]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 65248))
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '')
  if (
    /(?:orca[_ -]session[_ -]id|bot-group-member-|\[agent mail\b|\borchestration\s+(?:send|reply|ask|check|worker-start)\b|\borca\s+orchestration\b|\b(?:x-opencode-session|x-api-key|ssh-rsa|ssh-ed25519)\b|\b[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\b|AGENTS\.md|BEGIN [^\n]*PRIVATE KEY|(?:task|ctx|dispatch)[_:-][a-z0-9-]{5,}|dispatch[_ -]?id|worker_done|=== (?:TASK|CLI COMMANDS) ===|^\s*NO_REPLY\s*$)/i.test(
      text,
    )
  )
    return ''
  return (
    stripMarkdownRules(text)
      .replace(/!?\[([^\]\n]*)\]\((?:[^()\n]|\([^()\n]*\))*\)/g, '$1')
      .replace(/!?\[([^\]\n]*)\]\([^\n)]*$/g, '$1')
      .replace(
        /(?:密[钥码]|口令|令牌|私钥|凭证|地址|电话|手机(?:号)?|邮箱|验证码|身份证|账号|姓名|联系人|(?:access|refresh|auth|api|private|secret)?[-_ ]?(?:token|secret|password|passwd|api[-_ ]?key)|(?:private|secret)[-_ ]?key|authorization|bearer|cookie|pwd\b)[^，。！？；\n]*(?:\n\s*[^，。！？；\n]+)?/gi,
        ' ',
      )
      .replace(/[\w.+%-]+@[\w.-]+|[@＠][\w.\-\p{Script=Han}]+/gu, ' ')
      .replace(
        /(?:[a-z][a-z0-9+.-]*:\/\/|www\.|(?:[a-z\d-]+\.)+(?:com|cn|org|net|io|ai|dev|app|test)\b)[^\s，。！？；]*/gi,
        ' ',
      )
      .replace(/(?:^|\s)[.\w-]+(?:[\\/][\w.-]+)+[^\s，。！？；]*/g, ' ')
      // A unit ratio in Chinese prose (e.g. 次/日%) is not a filesystem path.
      .replace(
        /(?:[A-Za-z]:[\\/]|\\\\|(?:~|\.{1,2}|\$HOME)?\/)[^\s，。！？；]*/g,
        (part, offset, original) =>
          /^\/\p{Script=Han}[%％][）)]?[+＋]?$/u.test(part) &&
          /\p{Script=Han}/u.test(original[offset - 1] || '')
            ? part
            : ' ',
      )
      .replace(/(?:\+?\d[ \t().-]*){9,}\d|\d{7,}/g, ' ')
      .replace(
        /(?:sk[-_]|gh[pousr]_|github_pat_|xox[baprs]-|AKIA|AIza|eyJ)[a-z\d._+\/=\-]+|[a-z\d_+=-]{20,}/gi,
        ' ',
      )
      .replace(/\s+/g, (m) => (m.includes('\n') ? '\n' : ' '))
      .trim()
  )
}
// Strip formatting while links and line starts are still intact, then fold and limit.
export function summaryText(value: unknown, limit = 150) {
  if (
    typeof value !== 'string' ||
    /^\s*(?:─+\s*From:\s*ORCA_SESSION_ID:|\[Agent mail\b|NO_REPLY\s*$)/i.test(value)
  )
    return ''
  return compact(
    redact(value)
      .replace(/^[ \t]*(?:(?:#{1,6}|>|-)[ \t]+)+/gm, '')
      .replace(/\*+|__|`+|~~/g, '')
      .replace(/\s+#{1,6}\s+/g, ' ')
      .replace(/([。！？])\s+-\s+/g, '$1 '),
    limit,
  )
}
export type Question = { question: string; replies: { label: string; recommended: boolean }[] }
export type Detail = {
  number?: number
  dialogue?: Utterance[]
  title: string
  status: string
  events: { at: number; who: string; text: string; replaced?: boolean }[]
  questions: Question[]
  context: string
}
export function isToday(t: number) {
  return today(t) === today()
}
export function statusText(cards: Card[]) {
  const count = (s: Status) => cards.filter((c) => c.status === s && !routine(c)).length
  return `▦ 看板 · ${count('decision')} 需拍板 · ${count('reply')} 待回复 · ${count('running')} 进行中`
}
export function cleanOriginal(title: string) {
  return summaryText(title.replace(/^主聊\s*·\s*/, ''), 36) || '未命名会话'
}
export function expected(v: View, op: string, key: string) {
  const c = v.cards.find((x) => x.key === key)
  switch (op) {
    case 'collapse':
      return String(!!v.columns.find((x) => x.id === key)?.collapsed)
    case 'pin':
      return String(!!c?.pinned)
    case 'check':
      return [c?.confirmedAt, c?.seq, c?.turn, c?.lastReplyAt, c?.items.map((i) => i.event)].join(
        '/',
      )
    case 'rename':
      return JSON.stringify([c?.session, c?.label])
    case 'bind':
      return c?.column || ''
    default:
      return c?.alias || ''
  }
}
