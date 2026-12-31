import type { Card } from '../model'
type Task = {
  source?: string
  detail?: string
  notes?: string
  linkedMeetingId?: string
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
  overdue?: boolean
  notes?: string
}
type Fields = { title: string; due: string; notes: string }
type Layout = { folded: boolean; calendarFolded: boolean; height: number }
export function layout(value?: Partial<Layout>): Layout {
  return {
    folded: value?.folded === true,
    calendarFolded: value?.calendarFolded === true,
    height: Number.isFinite(value?.height)
      ? Math.min(680, Math.max(220, Math.round(value!.height!)))
      : 300,
  }
}
export type Plan = {
  reviewed?: Record<string, boolean>
  edits: Record<string, Partial<Fields>>
  manual: Task[]
  layouts: Record<string, Layout>
  date: string
  order: string[]
  added: string[]
  links: Record<string, string>
  checked: Record<string, Row>
  tabs: Record<string, string>
}
export function initial(): Plan {
  return {
    date: '',
    order: [],
    added: [],
    links: {},
    checked: {},
    tabs: {},
    edits: {},
    manual: [],
    layouts: {},
  }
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
// A task's date may have been advanced by a daily import. Prefer an explicit deadline.
function deadline(t: Task, day: string, entry?: Entry) {
  const at = t.ddl?.at
  const text = entry?.watchDdl || t.dueText || t.ddl?.text || ''
  if (!entry?.watchDdl && at && /^\d{4}-\d\d-\d\d/.test(at))
    return /([+-]\d\d:\d\d|Z)$/.test(at) && Number.isFinite(Date.parse(at))
      ? new Date(Date.parse(at) + 28800000).toISOString().slice(0, 10)
      : at.slice(0, 10)
  if (/逾期|已过原/.test(text)) return 'past'
  const found = text.match(/(?:(\d{4})\s*[年/-]\s*)?(\d{1,2})\s*[月/-]\s*(\d{1,2})/)
  if (found) {
    const md = found[2].padStart(2, '0') + '-' + found[3].padStart(2, '0')
    let year = Number(found[1] || day.slice(0, 4))
    if (!found[1] && day.slice(5, 7) === '12' && md.startsWith('01')) year++
    if (!found[1] && day.slice(5, 7) === '01' && md.startsWith('12')) year--
    return year + '-' + md
  }
  if (entry?.watchDdl && entry.updatedAt && /^(明天|今天|本周五)/.test(text)) {
    const start = new Date(entry.updatedAt + 28800000)
    const offset = text.startsWith('明天')
      ? 1
      : text.startsWith('本周五')
        ? (5 - start.getUTCDay() + 7) % 7
        : 0
    return new Date(+start + offset * 86400000).toISOString().slice(0, 10)
  }
  if (t.dueTime || /今天|今日|今晚|当天|今早|今夜/.test(text)) return t.date || day
  return ''
}
function hardDelivery(t: Task, day: string, due: string) {
  const text = [t.dueText, t.ddl?.text, t.title, t.action].join(' ')
  if ((due && due !== day) || (!due && t.date && t.date !== day)) return false
  if (/已取消|无硬截止|待改约/.test(text)) return false
  if (/今晚|今夜|今天晚上|今日主讲|今天主讲/.test(text)) return true
  if (t.ownerType === 'others') return false
  if (due === day && /(?:你|我|本人|今日|今天)主讲/.test(t.detail || '')) return true
  if (/今天|今日/.test(text) && /主讲|交付|截止|提交|出稿|产出/.test(text)) return true
  return (
    due === day &&
    !!(
      t.dueTime ||
      t.ddl?.at ||
      /主讲|交付|截止|提交|产出|初版|出稿|分享前|前完成|\d{1,2}:\d\d\s*前/.test(text) ||
      (t.ownerType === 'mine' && /前|当天/.test(text))
    )
  )
}
// V1.3 stored the entire automatic order. Only inversions among surviving IDs
// indicate a reorder. Presence in that array alone does not imply consent.
function reordered(order: string[], tasks: Task[]) {
  const rank = new Map(tasks.map((t, i) => ['t:' + t.id, i]))
  const known = order.filter((k) => rank.has(k))
  const moved = new Set<string>()
  for (let i = 1; i < known.length; i++) {
    if (rank.get(known[i - 1])! > rank.get(known[i])!) {
      moved.add(known[i - 1])
      moved.add(known[i])
    }
  }
  return moved
}
function overlay(t: Task, fields?: Partial<Fields>): Task {
  const task = { ...t }
  if (fields?.title !== undefined) task.title = task.action = fields.title
  if (fields?.due !== undefined) {
    task.dueText = fields.due
    task.ddl = { hasDdl: !!fields.due, text: fields.due }
    delete task.dueTime
  }
  if (fields?.notes !== undefined) {
    task.detail = fields.notes
    delete task.notes
  } else if (typeof t.notes === 'string' && t.notes && t.notes !== t.detail)
    task.detail = [t.detail, t.notes].filter(Boolean).join('\n')
  return task
}
export function projectPlan(
  p: Plan,
  day: string,
  tasks: Task[],
  cards: Card[],
  items: Record<string, Entry>,
) {
  if (p.date !== day) Object.assign(p, { date: day, order: [], added: [], checked: {} })
  p.manual ??= []
  p.edits ??= {}
  p.layouts ??= {}
  const migrate = !p.reviewed
  p.reviewed ??= {}
  const moved = migrate ? reordered(p.order, tasks) : new Set<string>()
  tasks = [...tasks, ...p.manual].map((t) => overlay(t, p.edits['t:' + t.id]))
  const inbox: string[] = []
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
      due = deadline(t, day, e),
      overdue = due === 'past' || (!!due && due < day),
      urgent = overdue || due === day
    if (
      migrate &&
      (hardDelivery(t, day, due) ||
        moved.has(key) ||
        Object.hasOwn(p.links, key) ||
        p.checked[key] ||
        e?.stage === 'done')
    ) {
      if (!p.added.includes(key)) p.added.push(key)
    }
    const quiet =
      !!t.ownerType &&
      t.ownerType !== 'mine' &&
      !urgent &&
      !t.needsAcceptance &&
      e?.stage !== 'in_progress'
    const added = p.added.includes(key) || !!(migrate && topic && p.added.includes(topic.key))
    if (added && !p.added.includes(key)) p.added.push(key)
    const row = {
      key,
      title: t.title || t.action || '待办',
      due: [t.dueText || t.ddl?.text || t.ddl?.at, t.dueTime].filter(Boolean).join(' '),
      topic,
      done: e?.stage === 'done' || !!p.checked[key],
      quiet,
      overdue,
      added,
    }
    all.set(key, row)
    if (added || row.done) p.reviewed[key] = true
    if (e?.stage === 'dismissed') continue
    if (added || p.checked[key]) candidates.add(key)
    else if (!p.reviewed[key]) inbox.push(key)
  }
  for (const topic of options) {
    if (
      bound.has(topic.key) &&
      (!p.added.includes(topic.key) || candidates.has(bound.get(topic.key)!))
    )
      continue
    const key = topic.key,
      added = p.added.includes(key)
    all.set(key, {
      key,
      title: p.edits[key]?.title ?? topic.title,
      due: p.edits[key]?.due ?? topic.dueDate ?? '',
      notes: p.edits[key]?.notes,
      topic,
      done: !!p.checked[key],
      quiet: false,
      added,
    })
    if (added || (topic.dueDate === day && !p.reviewed[key]) || p.checked[key]) candidates.add(key)
  }
  for (const [key, row] of Object.entries(p.checked)) {
    if (!bound.has(key) && !all.has(key)) {
      all.set(key, row)
      candidates.add(key)
    }
  }
  for (const key of candidates) if (!p.order.includes(key)) p.order.push(key)
  const rows = p.order.filter((k) => candidates.has(k)).map((k) => all.get(k)!)
  return { rows, all, options, bound, inbox, tasks }
}
export function editPlan(
  p: Plan,
  model: ReturnType<typeof projectPlan>,
  action: { op: string; key: string; value?: string; fields?: Partial<Fields>; after?: boolean },
  items: Record<string, Entry>,
) {
  const { op, value } = action
  const reviewed = p.reviewed!
  if (op === 'keepOverdue') {
    for (const id of model.inbox) if (model.all.get(id)?.overdue) reviewed[id] = true
    return
  }
  if (op === 'new' || op === 'edit') {
    const fields = action.fields || {}
    const patch: Partial<Fields> = {}
    for (const field of ['title', 'due', 'notes'] as const) {
      const input = fields[field]
      if (input === undefined) continue
      if (
        typeof input !== 'string' ||
        input.length > (field === 'notes' ? 32000 : 500) ||
        (field === 'title' && !input.trim())
      )
        throw Error('请检查标题和内容长度')
      patch[field] = input.trim()
    }
    if (op === 'new') {
      if (!patch.title || !action.key.startsWith('t:manual-') || model.all.has(action.key))
        throw Error('请填写标题')
      p.manual.unshift({
        id: action.key.slice(2),
        title: patch.title,
        source: '手工新建',
        ownerType: 'mine',
        date: p.date,
        dueText: patch.due,
      })
      p.added.unshift(action.key)
      p.order.unshift(action.key)
      reviewed[action.key] = true
    } else {
      if (!model.all.has(action.key)) throw Error('条目已变更')
      p.edits[action.key] = { ...p.edits[action.key], ...patch }
    }
    return
  }
  const key = model.rows.some((r) => r.key === action.key)
    ? action.key
    : model.bound.get(action.key) || action.key
  const row = model.all.get(key)
  if (!row) throw Error('条目已变更')
  if ((op === 'complete' && row.done) || (op === 'undo' && !row.done)) return
  if (op === 'add') {
    p.added = Array.from(new Set([...p.added, key]))
    if (!model.rows.includes(row)) p.order = [key, ...p.order.filter((k) => k !== key)]
  } else if (op === 'remove' || op === 'keep' || op === 'delete') {
    if (op === 'keep' && !model.inbox.includes(key)) throw Error('待办已处理')
    reviewed[key] = true
    p.added = p.added.filter((x) => x !== key && x !== row.topic?.key)
    delete p.checked[key]
    if (op === 'delete' && key.startsWith('t:')) {
      const id = key.slice(2)
      items[id] = { ...items[id], stage: 'dismissed', updatedAt: Date.now() }
    }
  } else if (op === 'complete' || op === 'undo') {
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
  } else if (op === 'move') {
    const target = model.rows.find((r) => r.key === value && !r.done)
    if (!target || key === target.key || row.done || !model.rows.includes(row)) return
    p.order = p.order.filter((k) => k !== key)
    p.order.splice(p.order.indexOf(target.key) + (action.after ? 1 : 0), 0, key)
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
