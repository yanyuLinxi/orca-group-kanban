import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'
import { buildLifecycleBuckets } from './lifecycle.mjs'
import { applyCalendarEdits, writeUserState } from './user-state.mjs'
import { createService, registerHandlers } from './service.mjs'
import { requestJson } from './transport.mjs'

const today = '2026-12-29'
const now = Date.parse(today + 'T12:00:00+08:00')
const queries = ['agenda.local', 'agenda.get', 'agenda.refresh']

// Exercise the actual registered handlers with a frozen clock, no external calls or writes.
async function withWorker(data, state, check) {
  const dir = mkdtempSync(join(tmpdir(), 'agenda-reply-'))
  try {
    const statePath = join(dir, 'user-state.json')
    await writeUserState(state, statePath)
    const service = createService(
      async () => ({ items: [], revision: 1 }),
      async () => data,
      { statePath },
    )
    const handlers = new Map()
    const frozen = Object.assign((opts) => service({ ...opts, now }), {
      localSnapshot: (opts) => service.localSnapshot({ ...opts, now }),
    })
    registerHandlers({ handle: (name, fn) => handlers.set(name, fn) }, frozen)
    const request = async (name, input) => {
      const value = await handlers.get(name)(input)
      const json = JSON.stringify(value)
      assert.deepEqual(value, JSON.parse(json)) // stringify alone silently skips undefined
      assert.ok(Buffer.byteLength(json) < 1024 * 1024)
      return value
    }
    await check(request)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('sample agenda and calendar edits round-trip without losing any active tasks', async () => {
  const data = {
    tasks: [{ id: 'sample', title: '示例', date: today }],
    recurringRules: [],
    oneOffMeetings: [],
    policy: { revision: 1 },
  }
  const active = data.tasks.filter((t) => t && !t.completed && !t.cancelled)
  const ids = (rows) => rows.map((t) => t.id)
  await withWorker(data, {}, async (request) => {
    for (const name of queries) {
      const result = await requestJson(request, name, { days: 7 })
      assert.deepEqual(ids(result.allTasks), ids(active))
      assert.deepEqual(ids(result.tasks), ids(active.filter((t) => t.date === today)))
      for (const day of result.days) {
        assert.deepEqual(ids(day.tasks), ids(active.filter((t) => t.date === day.date)))
      }
    }
  })
})

test('tentative to all-day edits omit absent original times before transport', () => {
  const meeting = { date: today, id: 'tentative', title: '待定', timeStatus: 'tentative' }
  const edited = applyCalendarEdits([{ date: today, meetings: [meeting] }], {
    [today + '/tentative']: { timeStatus: 'allDay' },
  })
  assert.deepEqual(edited, JSON.parse(JSON.stringify(edited)))
  assert.equal(edited[0].meetings[0].timeStatus, 'allDay')
})

test('over 100 tasks, malformed legacy fields and a rewritten dispatch stay visible', async () => {
  const tasks = Array.from({ length: 125 }, (_, i) => ({
    id: 't' + i,
    date: today,
    title: '事项' + i,
  }))
  tasks.push(
    null,
    false,
    {
      id: 42,
      date: today,
      title: {},
      detail: [],
      dueTime: 123,
      ddl: { text: {}, hasDdl: 'false' },
      completed: 'false',
      choices: [null, {}, { label: '可选' }],
    },
    { date: today, choices: 'bad' },
    { id: 'undated' },
    { id: 'finished', completed: true },
  )
  const state = { items: { t0: { stage: 'in_progress', dispatched: { itemHashAtSend: 'old' } } } }
  const data = { tasks, recurringRules: [], oneOffMeetings: [], policy: { revision: 1 } }
  await withWorker(data, state, async (request) => {
    for (const name of queries) {
      const result = await request(name, { days: 7 })
      assert.equal(result.allTasks.length, 128)
      assert.equal(result.tasks.length, 127)
      assert.equal(result.userState.items.t0.stage, 'open')
      const buckets = buildLifecycleBuckets(result.days[0].tasks, result.userState)
      assert.equal(buckets.openCount, 127)
      assert.ok(buckets.openGroups.flatMap((g) => g.items).some((t) => t.id === 't124'))
      assert.equal(result.tasks[125].id, '42')
      assert.ok(result.tasks[126].id)
    }
  })
})

test('oversized UTF-8 snapshots load all pages before filtering or counting', async () => {
  const tasks = Array.from({ length: 160 }, (_, i) => ({
    id: 'large' + i,
    title: '会议',
    date: today,
    detail: '任务📅'.repeat(350),
  }))
  const data = { tasks, recurringRules: [], oneOffMeetings: [], policy: { revision: 1 } }
  await withWorker(data, {}, async (request) => {
    for (const name of queries) {
      let pages = 0
      const result = await requestJson(
        (key, input) => {
          if (key === 'agenda.page') pages++
          return request(key, input)
        },
        name,
        { days: 14 },
      )
      assert.ok(pages > 0)
      assert.deepEqual(result.allTasks, tasks)
      assert.deepEqual(result.days[0].tasks, tasks)
      assert.equal(buildLifecycleBuckets(result.tasks).openCount, 160)
    }
  })
})
