import type { Meeting } from './protocol'

const beijing = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
export function clock(now = Date.now()) {
  const stamp = beijing.format(now)
  return { date: stamp.slice(0, 10), time: stamp.slice(-5) }
}

export function status(e: Meeting, now: ReturnType<typeof clock>) {
  const past = '已过时点，完成未确认'
  if (e.date < now.date) return past
  if (e.timeStatus === 'draft') return '讨论稿 · 待确认'
  if (e.timeStatus === 'tentative') return '时间待定'
  if (e.timeStatus === 'allDay') return '全天窗口'
  if (e.timeStatus === 'window') {
    if (e.date > now.date || now.time < e.start!) return '窗口待定'
    return now.time >= e.end! ? past : '窗口内 · 具体时刻待确认'
  }
  if (e.date > now.date) return '已定开始时间'
  if (now.time < e.start!) {
    const minutes = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3))
    return minutes(e.start!) - minutes(now.time) <= 30 ? '即将开始' : '稍后'
  }
  if (!e.end && now.time === e.start) return '到开始时点'
  return e.end && now.time < e.end ? '进行中' : past
}
