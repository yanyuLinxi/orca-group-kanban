// All civil dates use Shanghai. Day arithmetic on ISO dates is independent of host TZ.
const formatter = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
export const shanghai = (instant) => formatter.format(instant).replace(',', '')
export const shift = (date, offset) =>
  new Date(Date.parse(date + 'T00:00:00Z') + offset * 86400000).toISOString().slice(0, 10)
const weekday = (date) => new Date(date + 'T00:00:00Z').getUTCDay()
export function range(now, days, anchor) {
  const today = shanghai(now).slice(0, 10)
  const first = /^\d{4}-\d\d-\d\d$/.test(anchor) ? anchor : today
  const dates = Array.from({ length: (days === 14 ? 14 : 7) + 1 }, (_, i) => shift(first, i))
  return {
    today,
    dates,
    start: first + 'T00:00:00+08:00',
    end: shift(first, dates.length) + 'T00:00:00+08:00',
  }
}

export function expand(config, dates) {
  const events = config.oneOffMeetings.filter((e) => dates.includes(e.date))
  for (const rule of config.recurringRules) {
    const overrides = config.overrides?.filter((o) => o.ruleId === rule.id) ?? []
    // Include originals outside the range that have moved into it.
    for (const original of new Set([...dates, ...overrides.map((o) => o.originalDate)])) {
      if (
        !rule.weekdays.includes(weekday(original)) ||
        original < rule.from ||
        original > rule.until
      )
        continue
      const change = overrides.find((o) => o.originalDate === original)
      const date = change?.date ?? original
      if (change?.cancelled || !dates.includes(date)) continue
      events.push({ ...rule, ...change?.changes, date, id: rule.id + '-' + original })
    }
  }
  return events
}

export function timeText(e) {
  if (e.timeStatus === 'allDay') return '全天'
  if (e.timeStatus === 'tentative') return (e.period || '拟定') + '，具体时刻未定'
  const span = e.start + (e.end ? '–' + e.end : '')
  const minutes = e.minutes ? e.minutes + ' 分钟' : '时长未写'
  if (e.timeStatus === 'window') return span + ' 之间，具体时刻未确认，' + minutes
  if (e.timeStatus === 'draft') return span + '（拟）· 最长 ' + minutes
  return span + ' · ' + minutes
}

function parseTime(value) {
  const raw =
    value?.timestamp ||
    value?.datetime ||
    value?.date_time ||
    value?.dateTime ||
    value?.date ||
    value
  if (typeof raw !== 'number' && typeof raw !== 'string') return null
  if (/^\d{10,13}$/.test(raw)) return Number(raw) * (String(raw).length < 12 ? 1000 : 1)
  const text = String(raw).replace(' ', 'T')
  const local = /^\d{4}-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d(?:\.\d+)?)?)?$/.test(text)
  const ms = Date.parse(local ? text + (text.length === 10 ? 'T00:00' : '') + '+08:00' : text)
  return Number.isFinite(ms) ? ms : null
}

export function calendarEvents(response, dates) {
  const data = response.data ?? response
  const rows = Array.isArray(data)
    ? data
    : (data.items ?? data.events ?? data.event_list ?? data.agenda)
  if (!Array.isArray(rows)) throw Error('飞书日历返回了无法识别的事件列表')
  const result = []
  let skipped = 0,
    count = 0
  for (const [i, row] of rows.entries()) {
    const event = row?.event ?? row ?? {}
    if (['cancelled', 'canceled'].includes(event.status) || event.is_cancelled) continue
    const start = event.start_time ?? event.start ?? event.startTime ?? event.start_at
    const begin = parseTime(start)
    const finish = parseTime(event.end_time ?? event.end ?? event.endTime ?? event.end_at)
    if (begin === null || Math.abs(begin) > 8.64e15) {
      skipped++
      continue
    }
    const allDay = !!(
      start?.date ||
      event.is_all_day ||
      event.all_day ||
      /^\d{4}-\d\d-\d\d$/.test(start)
    )
    const first = shanghai(begin).slice(0, 10)
    const until = finish > begin ? finish : null
    const url = event.app_link || event.html_link || event.url
    const before = result.length
    for (const date of dates) {
      const midnight = parseTime(date)
      if (date < first || (until ? midnight >= until : date !== first)) continue
      const next = midnight + 86400000
      const entry = {
        id: 'lark-' + i + '-' + date,
        date,
        source: '飞书日历',
        title: String(event.summary || event.title || '未命名日程').slice(0, 160),
        timeStatus: allDay ? 'allDay' : 'fixed',
      }
      if (typeof url === 'string' && /^https:\/\//i.test(url) && url.length < 2048) entry.url = url
      if (!allDay) {
        entry.start = date === first ? shanghai(begin).slice(-5) : '00:00'
        if (until) {
          entry.end = until >= next ? '24:00' : shanghai(until).slice(-5)
          entry.minutes = Math.round((Math.min(until, next) - Math.max(begin, midnight)) / 60000)
          if (date !== first || until > next) entry.note = '跨日会议，仅展示当天时段。'
        }
      }
      result.push(entry)
    }
    if (result.length > before) count++
  }
  return { events: result, count, skipped, partial: Boolean(data.has_more || data.hasMore) }
}

// An unknown end is a point. Only a known interval containing that point can overlap it.
function overlap(a, b) {
  if (!a.start || !b.start) return false
  if (a.start === b.start) return true
  return a.start < b.start ? b.start < a.end : a.start < b.end
}

export function group(local, remote, dates) {
  const byStart = new Map()
  const events = []
  for (const item of [...local, ...remote]) {
    // A window's sort anchor and a draft's proposed time are not confirmed starts.
    const key = [
      item.date,
      item.title.trim().replace(/\s+/g, ' '),
      item.start,
      item.timeStatus,
    ].join('|')
    const prior = byStart.get(key)
    if (prior && item.source === '飞书日历') {
      if (prior.source !== item.source) prior.calendar = true
      if (item.url) prior.url = item.url
      if (!prior.end && item.end) {
        prior.end = item.end
        prior.minutes = item.minutes
        prior.note = [prior.note, '结束时间来自飞书日历。'].filter(Boolean).join(' ')
      }
      continue
    }
    const entry = { ...item, conflicts: [], overlaps: [] }
    byStart.set(key, entry)
    events.push(entry)
  }
  const sortKey = (e) => (e.timeStatus === 'allDay' ? '' : (e.start ?? '99:99'))
  return dates.map((date) => {
    const meetings = events
      .filter((e) => e.date === date)
      .sort((a, b) => sortKey(a).localeCompare(sortKey(b)))
    for (const [i, a] of meetings.entries()) {
      a.timeText = timeText(a)
      for (const b of meetings.slice(i + 1)) {
        if (!overlap(a, b)) continue
        const bucket =
          a.timeStatus === 'fixed' && b.timeStatus === 'fixed' ? 'conflicts' : 'overlaps'
        for (const [current, other] of [
          [a, b],
          [b, a],
        ]) {
          if (current[bucket].length < 3) current[bucket].push(other.title)
        }
      }
    }
    return { date, weekday: '周' + '日一二三四五六'[weekday(date)], meetings }
  })
}
