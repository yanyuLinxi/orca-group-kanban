import type { Card } from '../model'
type Task = {
  id: string
  title?: string
  action?: string
  date?: string
  ownerType?: string
  dueText?: string
  dueTime?: string
  ddl?: { at?: string; text?: string; hasDdl?: boolean }
  needsAcceptance?: boolean
  itemUid?: string
  threadKey?: string
  agendaTaskId?: string
}
type Entry = { stage?: string; watchDdl?: string; updatedAt?: number }
export type Topic = {
  key: string
  title: string
  threadKey: string
  itemUid?: string
  agendaTaskId?: string
  dueDate?: string
}
export type Row = {
  key: string
  title: string
  due: string
  topic?: Topic
  done: boolean
  quiet: boolean
  added?: boolean
  priorStage?: string
}
export type Plan = {
  date: string
  order: string[]
  added: string[]
  links: Record<string, string>
  checked: Record<string, Row>
  tabs: Record<string, string>
}
export function initial(): Plan {
  return { date: '', order: [], added: [], links: {}, checked: {}, tabs: {} }
}
export function topics(cards: Card[]): Topic[] {
  return cards.flatMap((c) => [
    { key: 'g:' + c.key, title: c.label, threadKey: c.key },
    ...c.items.flatMap((i) =>
      i.itemUid
        ? [
            {
              key: 'i:' + i.itemUid,
              title: '#' + i.number + ' ' + i.title,
              threadKey: c.key,
              itemUid: i.itemUid,
              agendaTaskId: i.agendaTaskId,
              dueDate: i.dueDate,
            },
          ]
        : [],
    ),
  ])
}
function dueNow(t: Task, day: string, entry?: Entry) {
  const at = t.ddl?.at
  if (at && /^\d{4}-\d\d-\d\d/.test(at)) {
    const date =
      /([+-]\d\d:\d\d|Z)$/.test(at) && Number.isFinite(Date.parse(at))
        ? new Date(Date.parse(at) + 28800000).toISOString().slice(0, 10)
        : at.slice(0, 10)
    return date <= day
  }
  if (t.dueTime && t.date && t.date <= day) return true
  const text = entry?.watchDdl || t.ddl?.text || t.dueText || ''
  if (entry?.watchDdl && entry.updatedAt) {
    const start = new Date(entry.updatedAt + 28800000)
    const offset = text.startsWith('明天')
      ? 1
      : text.startsWith('本周五')
        ? (5 - start.getUTCDay() + 7) % 7
        : 0
    if (/^(明天|今天|本周五)/.test(text))
      return new Date(+start + offset * 86400000).toISOString().slice(0, 10) <= day
  }
  if (/逾期|已过原/.test(text)) return true
  if (/今天|今日|今晚|当天|今早|今明/.test(text)) return !t.date || t.date <= day
  if (t.ddl?.hasDdl === false || /未给期限|已取消|无硬/.test(text)) return false
  const found = text.match(/(?:(\d{4})[年/-]\s*)?(\d{1,2})\s*[月/-]\s*(\d{1,2})/)
  if (!found) return false
  const md = found[2].padStart(2, '0') + '-' + found[3].padStart(2, '0')
  let year = Number(found[1] || day.slice(0, 4))
  if (!found[1] && day.slice(5, 7) === '12' && md.startsWith('01')) year++
  if (!found[1] && day.slice(5, 7) === '01' && md.startsWith('12')) year--
  return year + '-' + md <= day
}
export function projectPlan(
  p: Plan,
  day: string,
  tasks: Task[],
  cards: Card[],
  items: Record<string, Entry>,
) {
  if (p.date !== day) Object.assign(p, { date: day, order: [], added: [], checked: {} })
  const options = topics(cards)
  const index = new Map(options.map((t) => [t.key, t]))
  const all = new Map<string, Row>(),
    candidates = new Set<string>(),
    bound = new Map<string, string>()
  const linked = new Map<string, Topic>()
  // Explicit user bindings, including an empty override for detach, always win.
  for (const t of tasks) {
    const key = 't:' + t.id
    if (Object.hasOwn(p.links, key)) {
      const topic = index.get(p.links[key])
      if (topic) {
        linked.set(key, topic)
        bound.set(topic.key, key)
      }
    }
  }
  for (const t of tasks) {
    const key = 't:' + t.id
    if (!Object.hasOwn(p.links, key)) {
      const topic =
        (t.itemUid && index.get('i:' + t.itemUid)) ||
        options.find((o) => o.agendaTaskId && o.agendaTaskId === (t.agendaTaskId || t.id)) ||
        (t.threadKey && index.get('g:' + t.threadKey))
      if (topic && !bound.has(topic.key)) {
        linked.set(key, topic)
        bound.set(topic.key, key)
      }
    }
    const topic = linked.get(key)
    const e = items[t.id],
      urgent = dueNow(t, day, e)
    const quiet =
      !!t.ownerType &&
      t.ownerType !== 'mine' &&
      !urgent &&
      !t.needsAcceptance &&
      e?.stage !== 'in_progress'
    const added = p.added.includes(key) || !!(topic && p.added.includes(topic.key))
    const row = {
      key,
      title: t.title || t.action || '待办',
      due: [t.dueText || t.ddl?.text || t.ddl?.at, t.dueTime].filter(Boolean).join(' '),
      topic,
      done: e?.stage === 'done' || !!p.checked[key],
      quiet,
      added,
    }
    all.set(key, row)
    if (
      e?.stage !== 'dismissed' &&
      (added ||
        (t.date === day && (!t.ownerType || t.ownerType === 'mine')) ||
        urgent ||
        t.needsAcceptance ||
        topic?.dueDate === day ||
        p.checked[key])
    )
      candidates.add(key)
  }
  for (const topic of options) {
    if (bound.has(topic.key)) continue
    const key = topic.key,
      added = p.added.includes(key)
    all.set(key, {
      key,
      title: topic.title,
      due: topic.dueDate || '',
      topic,
      done: !!p.checked[key],
      quiet: false,
      added,
    })
    if (added || topic.dueDate === day || p.checked[key]) candidates.add(key)
  }
  for (const [key, row] of Object.entries(p.checked)) {
    if (!bound.has(key) && !all.has(key)) {
      all.set(key, row)
      candidates.add(key)
    }
  }
  for (const key of candidates) if (!p.order.includes(key)) p.order.push(key)
  const rows = p.order.filter((k) => candidates.has(k)).map((k) => all.get(k)!)
  return { rows, all, options, bound }
}
export function editPlan(
  p: Plan,
  model: ReturnType<typeof projectPlan>,
  action: { op: string; key: string; value?: string },
  items: Record<string, Entry>,
) {
  const { op, value } = action
  const key = model.bound.get(action.key) || action.key
  const row = model.all.get(key)
  if (!row) throw Error('条目已变更')
  if ((op === 'complete' && row.done) || (op === 'undo' && !row.done)) return
  if (op === 'add') p.added = Array.from(new Set([...p.added, key]))
  else if (op === 'remove') p.added = p.added.filter((x) => x !== key && x !== row.topic?.key)
  else if (op === 'complete' || op === 'undo') {
    const priorStage = p.checked[key]?.priorStage || items[key.slice(2)]?.stage
    if (op === 'complete') p.checked[key] = { ...row, done: true, priorStage }
    else delete p.checked[key]
    if (key.startsWith('t:')) {
      const id = key.slice(2)
      items[id] = {
        ...items[id],
        stage:
          op === 'complete' ? 'done' : priorStage && priorStage !== 'done' ? priorStage : 'open',
        updatedAt: Date.now(),
      }
    }
  } else if (op === 'up' || op === 'down') {
    const active = model.rows.filter((x) => !x.done).map((x) => x.key)
    const at = active.indexOf(key),
      other = active[at + (op === 'up' ? -1 : 1)]
    if (at < 0 || !other) return
    const a = p.order.indexOf(key),
      b = p.order.indexOf(other)
    ;[p.order[a], p.order[b]] = [other, key]
  } else if (op === 'link' && key.startsWith('t:') && typeof value === 'string') {
    if (
      value &&
      (!model.options.some((o) => o.key === value) ||
        (model.bound.has(value) && model.bound.get(value) !== key))
    )
      throw Error('关联不可用或已被占用')
    p.links[key] = value
    if (value) {
      if (p.added.includes(value) && !p.added.includes(key)) p.added.push(key)
      if (p.checked[value]) {
        delete p.checked[value]
        editPlan(p, model, { op: 'complete', key }, items)
      }
    }
  } else throw Error('未知操作')
}
