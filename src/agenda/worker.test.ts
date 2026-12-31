import { test, assert } from 'orca/testing'
import { calendarEvents, expand, group, range, timeText } from './agenda.mjs'
import { createService, decode } from './service.mjs'
import { status } from './status'
import type { Meeting } from './protocol'

const now = Date.parse('2026-12-27T16:00:00Z')
const { today, dates } = range(now, 7)
const plan = {
  id: 'plan',
  weekdays: [1],
  title: '计划',
  source: '正式制度',
  timeStatus: 'window',
  start: '09:00',
  end: '12:00',
  minutes: 30,
}
const fixed = {
  id: 'a',
  title: '周会',
  date: today,
  source: '通知',
  start: '09:10',
  timeStatus: 'fixed',
}
const config = {
  recurringRules: [plan],
  oneOffMeetings: [fixed],
  tasks: [],
  policy: { url: 'doc', revision: 10 },
}

test('Shanghai midnight, year rollover and future ranges exclude the next midnight', () => {
  assert.equal(range(now - 1, 7).today, '2026-12-27')
  assert.equal(today, '2026-12-28')
  assert.equal(dates.length, 8)
  assert.equal(dates[7], '2027-01-04')
  assert.equal(range(now, 14).end, '2027-01-12T00:00:00+08:00')
  const records = expand(config, dates)
  assert.deepEqual(
    records
      .filter((x: { title: string }) => x.title === '计划')
      .map((x: { date: string }) => x.date),
    [today, dates[7]],
  )
  assert.equal(records.filter((x: { title: string }) => x.title === '周会').length, 1)
})

test('a reschedule from before the range appears exactly once, explicit cancellation removes only its date', () => {
  const events = expand(
    {
      ...config,
      overrides: [
        { ruleId: 'plan', originalDate: '2026-12-21', date: dates[1], changes: { title: '补会' } },
        { ruleId: 'plan', originalDate: today, cancelled: true },
      ],
    },
    dates,
  )
  assert.deepEqual(
    events.map((x: { title: string }) => x.title).sort(),
    ['补会', '周会', '计划'].sort(),
  )
  assert.equal(events.find((x: { title: string }) => x.title === '补会').date, dates[1])
})

test('window, unknown duration, same-start collision and touching intervals', () => {
  assert.equal(timeText(plan), '09:00–12:00 之间，具体时刻未确认，30 分钟')
  const [day] = group(
    [
      ...expand(config, dates),
      { ...fixed, title: '专项' },
      { ...fixed, title: '午会', start: '12:00' },
    ],
    [],
    dates,
  )
  const weekly = day.meetings.find((e: Meeting) => e.title === '周会')
  assert.deepEqual(weekly.conflicts, ['专项'])
  assert.deepEqual(weekly.overlaps, ['计划'])
  assert.equal(weekly.end, undefined)
  assert.equal(status(weekly, { date: today, time: '09:11' }), '已过时点，完成未确认')
  assert.equal(status(day.meetings[0], { date: today, time: '09:11' }), '窗口内 · 具体时刻待确认')
  assert.deepEqual(day.meetings.at(-1).overlaps, [])
})

test('calendar title and start deduplicate, multi-day and all-day events use exclusive end', () => {
  const stamp = Date.parse('2026-12-28T01:10:00Z') / 1000
  const { events } = calendarEvents(
    {
      data: {
        items: [
          {
            summary: '周会',
            start_time: { timestamp: String(stamp) },
            end_time: { timestamp: String(stamp + 1200) },
          },
          { title: '周会', start: '2026-12-28T09:10:00+08:00' },
          { title: '跨日', start: '2026-12-28T15:30Z', end: '2026-12-28T16:15Z' },
          { title: '休假', start: { date: today }, end: { date: dates[1] } },
          { title: '取消', start: today, status: 'cancelled' },
          {
            summary: '飞书实测',
            start_time: { datetime: '2026-12-28T17:00:00+08:00' },
            end_time: { datetime: '2026-12-28T17:30:00+08:00' },
          },
        ],
      },
    },
    dates,
  )
  const days = group([fixed], events, dates)
  assert.equal(days[0].meetings.length, 4)
  assert.equal(days[0].meetings[1].calendar, true)
  assert.equal(days[0].meetings[1].end, '09:30')
  assert.equal(days[0].meetings[2].start, '17:00')
  assert.equal(days[0].meetings[2].end, '17:30')
  assert.equal(days[0].meetings[3].end, '24:00')
  assert.equal(days[1].meetings.length, 1)
  assert.equal(days[1].meetings[0].end, '00:15')
})

test('scope refusal preserves local meetings, get caches only revision, refresh bypasses it', async () => {
  const calls: string[] = []
  const fetch = createService(
    async (args: string[]) => {
      calls.push(args[0])
      if (args[0] === 'calendar')
        return decode(
          '',
          JSON.stringify({
            ok: false,
            error: {
              subtype: 'missing_scope',
              message: 'calendar:calendar.event:read',
            },
          }),
          1,
        )
      return { data: { document: { revision_id: 11 } } }
    },
    async () => config,
  )
  const a = await fetch({ now })
  assert.equal(a.days[0].meetings.length, 2)
  assert.equal(a.calendar.error, 'missing_scope · calendar:calendar.event:read')
  assert.equal(a.document.changed, true)
  await fetch({ now })
  await fetch({ now, force: true })
  assert.deepEqual(calls, ['calendar', 'docs', 'calendar', 'calendar', 'docs'])
})

test('calendar response survives a failed document lookup', async () => {
  const fetch = createService(
    async (args: string[]) => {
      if (args[0] === 'docs') throw Error('timeout')
      return { data: { events: [{ summary: '外部会议', start: today + 'T16:30:00' }] } }
    },
    async () => config,
  )
  const a = await fetch({ now })
  assert.equal(a.calendar.ok, true)
  assert.equal(a.document.error, 'timeout')
  assert.equal(a.days[0].meetings.at(-1).source, '飞书日历')
})
