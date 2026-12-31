/** Deterministic zero-dependency FNV-1a hash (pure browser + Node). */
export function stableHash(text) {
  let h = 0x811c9dc5
  const s = String(text ?? '')
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

export function hashTaskSnapshot(task) {
  if (!task) return ''
  return stableHash(
    JSON.stringify([
      task.title ?? '',
      task.action ?? '',
      task.detail ?? '',
      task.category ?? '',
      task.ownerType ?? '',
      task.ownerLabel ?? '',
      task.priority ?? '',
      task.dueText ?? '',
      task.dueTime ?? '',
      task.choices ?? [],
    ]),
  )
}

export const CATEGORY_ORDER = [
  { id: 'decision', label: '拍板决策' },
  { id: 'communication', label: '对外发送与沟通' },
  { id: 'project', label: '业务与产品推进' },
  { id: 'personal', label: '个人事务' },
  { id: 'coordination', label: '协同推进' },
]

const CATEGORY_SET = new Set(CATEGORY_ORDER.map((c) => c.id))
const PRIORITY_RANK = { high: 0, medium: 1, low: 2 }

export function shortLine(text, maxLen = 46) {
  const clean = String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!clean) return ''
  if (clean.length <= maxLen) return clean
  const firstClause = clean.split(/[。；;！!\n]/)[0]?.trim() || clean
  if (firstClause && firstClause.length <= maxLen) return firstClause
  return clean.slice(0, Math.max(1, maxLen - 1)).trimEnd() + '…'
}

export function extractDdl(task, userEntry) {
  if (userEntry?.watchDdl) {
    const raw = String(userEntry.watchDdl).trim()
    const isNoDdl = /无|暂无|不限/.test(raw)
    return {
      hasDdl: !isNoDdl,
      urgent: !isNoDdl && /(今天|今日|会前|下班前|18:00|明天)/.test(raw),
      label: isNoDdl ? '无明确 DDL' : `有 DDL · ${raw}`,
      rawText: isNoDdl ? '' : raw,
    }
  }
  if (task?.ddl && typeof task.ddl === 'object') {
    const has = Boolean(task.ddl.hasDdl)
    const txt = String(task.ddl.text || task.ddl.at || '').trim()
    return {
      hasDdl: has,
      urgent: has && /(今天|今日|会前|明天|\d{2}:\d{2})/.test(txt),
      label: has ? `有 DDL · ${txt || '明确截止'}` : '无明确 DDL',
      rawText: has ? txt : '',
    }
  }

  const dueTime =
    typeof task?.dueTime === 'string' && /^\d{2}:\d{2}$/.test(task.dueTime.trim())
      ? task.dueTime.trim()
      : ''
  const dueText = String(task?.dueText || '')
    .replace(/\s+/g, ' ')
    .trim()
  const nonDdlPattern = /^(近期跟进|近期推进|待他人敲定|待确认|暂无|无|常规推进)$/

  if (dueTime) {
    const raw = dueText ? `${dueText} (${dueTime})` : `${dueTime} 前`
    return { hasDdl: true, urgent: true, label: `有 DDL · ${raw}`, rawText: raw }
  }
  if (dueText && !nonDdlPattern.test(dueText)) {
    const urgent = /(会前|今天|今日|当天|明天|14:00|下班前)/.test(dueText)
    return { hasDdl: true, urgent, label: `有 DDL · ${dueText}`, rawText: dueText }
  }

  // Fallback: detect explicit time anchor written inside action/title (e.g. "周三前...", "本周...", "明天...")
  const textToScan = `${task?.action || ''} ${task?.title || ''}`
  const match = textToScan.match(
    /(今天|今日|明天下午|明天会前|明天|周[一二三四五六日天]前|周[一二三四五六日天]早|周[一二三四五六日天]前后|周[一二三四五六日天]|本周内|本周|元旦前|元旦后|两周内|\d+月\d+日前?)/,
  )
  if (match) {
    const found = match[1]
    const urgent = /(今天|今日|明天)/.test(found)
    return { hasDdl: true, urgent, label: `有 DDL · ${found}`, rawText: found }
  }

  return { hasDdl: false, urgent: false, label: '无明确 DDL', rawText: '' }
}

export function normalizeItem(task, order = 0, userState = null, liveProgress = null) {
  const userEntry = userState?.items?.[task.id] || null
  const rawCategory = CATEGORY_SET.has(task.category) ? task.category : 'project'
  const ownerType = ['mine', 'shared', 'others', 'decision'].includes(task.ownerType)
    ? task.ownerType
    : 'unknown'
  const category =
    rawCategory === 'decision' && ownerType === 'others' ? 'coordination' : rawCategory
  const priority = ['high', 'medium', 'low'].includes(task.priority) ? task.priority : 'medium'
  const title = String(task.title || '').trim()
  const detail = String(task.detail || '').trim()
  const action = String(task.action || '').trim() || shortLine(title || detail || '待确认事项', 44)
  const ownerLabel = String(task.ownerLabel || '').trim() || '责任待确认'
  const ddl = extractDdl(task, userEntry)
  const choices = Array.isArray(task.choices)
    ? task.choices.filter((c) => c && typeof c.label === 'string' && c.label.trim())
    : []

  // Determine 3-state stage (+ terminal done/dismissed)
  let stage
  if (
    userEntry?.stage &&
    ['open', 'in_progress', 'observing', 'done', 'dismissed'].includes(userEntry.stage)
  ) {
    stage = userEntry.stage
  } else if (ownerType === 'others' || (category === 'coordination' && ownerType !== 'mine')) {
    stage = 'observing'
  } else {
    stage = 'open'
  }

  return {
    id: task.id,
    date: task.date,
    title: title || action,
    action,
    detail,
    category,
    ownerType,
    ownerLabel,
    priority,
    ddl,
    choices,
    linkedMeetingId: task.linkedMeetingId || undefined,
    source: task.source || undefined,
    output: task.output || undefined,
    stage,
    selectedChoice: userEntry?.selectedChoice || '',
    watchNote: userEntry?.watchNote || '',
    dispatched: userEntry?.dispatched || null,
    rewrittenAt: userEntry?.rewrittenAt || 0,
    progress: liveProgress?.[task.id] || null,
    itemHash: hashTaskSnapshot(task),
    order,
  }
}

export function compareItems(a, b) {
  // 1. Explicit DDL first
  if (a.ddl.hasDdl !== b.ddl.hasDdl) return a.ddl.hasDdl ? -1 : 1
  // 2. Urgent DDL first
  if (a.ddl.urgent !== b.ddl.urgent) return a.ddl.urgent ? -1 : 1
  // 3. Priority high > medium > low
  const pr = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]
  if (pr !== 0) return pr
  // 4. Stable original order
  return a.order - b.order
}

export function buildLifecycleBuckets(tasks, userState = null, liveProgress = null) {
  const activeRaw = (tasks || []).filter((t) => !t.completed && !t.cancelled)
  const normalized = activeRaw.map((t, i) => normalizeItem(t, i, userState, liveProgress))

  const openItems = []
  const inProgressItems = []
  const observingItems = []
  const closedItems = []

  for (const item of normalized) {
    if (item.stage === 'done' || item.stage === 'dismissed') closedItems.push(item)
    else if (item.stage === 'in_progress') inProgressItems.push(item)
    else if (item.stage === 'observing') observingItems.push(item)
    else openItems.push(item)
  }

  // Group open items by category in fixed order
  const byCat = new Map(CATEGORY_ORDER.map((c) => [c.id, []]))
  for (const item of openItems) {
    const bucket = byCat.get(item.category) || byCat.get('project')
    bucket.push(item)
  }

  const openGroups = CATEGORY_ORDER.map((meta) => ({
    id: meta.id,
    label: meta.label,
    items: [...(byCat.get(meta.id) || [])].sort(compareItems),
  })).filter((g) => g.items.length > 0)

  inProgressItems.sort((a, b) => (b.dispatched?.sentAt || 0) - (a.dispatched?.sentAt || 0))
  observingItems.sort(compareItems)

  return {
    openGroups,
    openCount: openItems.length,
    inProgress: inProgressItems,
    observing: observingItems,
    closed: closedItems,
  }
}

function addMinutesToHHMM(hhmm, minutes) {
  const [h, m] = hhmm.split(':').map(Number)
  const total = Math.min(23 * 60 + 55, Math.max(0, h * 60 + m + minutes))
  return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0')
}

export function buildCalendarEvents(days, nowDate, nowTime) {
  const events = []
  for (const day of days || []) {
    for (const m of day.meetings || []) {
      if (m.cancelled || m.completed) continue
      const editKey = m.editKey || `${m.date}/${m.id}`

      if (m.timeStatus === 'allDay' || m.timeStatus === 'tentative') {
        const isTentative = m.timeStatus === 'tentative'
        events.push({
          id: editKey,
          allDay: true,
          start: `${day.date}T00:00:00`,
          end: `${day.date}T23:59:00`,
          title: isTentative ? `待定 · ${m.title}` : m.title,
          startEditable: true,
          durationEditable: false,
          classNames: [isTentative ? 'ag-ev-tentative' : 'ag-ev-allday'],
          extendedProps: { meeting: m, editKey, isTentative },
        })
        continue
      }

      const startHHMM = m.start || '09:00'
      const endHHMM = m.end || addMinutesToHHMM(startHHMM, m.minutes || 45)
      const isPast =
        day.date < nowDate ||
        (day.date === nowDate && (m.end ? nowTime >= m.end : nowTime > startHHMM))

      let cls = 'ag-ev-future'
      if (m.localEdited) cls = 'ag-ev-edited'
      else if (m.timeStatus === 'draft') cls = 'ag-ev-draft'
      else if (m.timeStatus === 'window') cls = isPast ? 'ag-ev-window-past' : 'ag-ev-window'
      else if (isPast) cls = m.conflicts?.length ? 'ag-ev-conflict-past' : 'ag-ev-past'
      else if (m.conflicts?.length) cls = 'ag-ev-conflict'

      const titlePrefix =
        m.timeStatus === 'window'
          ? `[窗口${m.minutes ? m.minutes + '分' : ''}] `
          : m.timeStatus === 'draft'
            ? '[草案] '
            : ''

      events.push({
        id: editKey,
        allDay: false,
        start: `${day.date}T${startHHMM}:00`,
        end: `${day.date}T${endHHMM === '24:00' ? '23:59' : endHHMM}:00`,
        title: `${titlePrefix}${m.title}`,
        startEditable: true,
        durationEditable: true,
        classNames: [cls],
        extendedProps: { meeting: m, editKey, isPast },
      })
    }
  }
  return events
}
