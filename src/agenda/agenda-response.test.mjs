import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'
import { buildLifecycleBuckets } from './lifecycle.mjs'
import { applyCalendarEdits, writeUserState } from './user-state.mjs'
import { createService, registerHandlers } from './service.mjs'
import { requestJson, actionError } from './transport.mjs'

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

test('panel requests omit missing properties without losing explicit undo, zero or false', async () => {
  const received = []
  const request = async (name, input) => {
    assert.deepEqual(input, JSON.parse(JSON.stringify(input)))
    received.push([name, input])
    return { ok: true }
  }
  const task = {
    itemId: 'sample',
    itemKind: 'task',
    title: '试排',
    contextText: '',
    targetType: 'bot',
    targetName: '示例助手',
  }
  for (const extra of [{ note: '先排版' }, { selectedChoice: '方案甲 | 横版' }, {}]) {
    await requestJson(request, 'agenda.dispatch', {
      ...task,
      note: undefined,
      selectedChoice: undefined,
      chatId: undefined,
      ...extra,
    })
    assert.deepEqual(received.at(-1), ['agenda.dispatch', { ...task, ...extra }])
  }
  const fields = {
    restore: null,
    checked: false,
    position: 0,
    title: '',
    rows: [{ due: undefined, notes: '测试' }],
  }
  await requestJson(request, 'plan.edit', { op: 'edit', fields })
  assert.deepEqual(received.at(-1)[1].fields, { ...fields, rows: [{ notes: '测试' }] })
  assert.ok(Object.hasOwn(fields.rows[0], 'due'))
  for (const bad of [NaN, Infinity, () => {}, [undefined], Array(1), new Date(), 1n]) {
    await assert.rejects(requestJson(request, 'plan.edit', { bad }), /检查提交内容/)
  }
  assert.equal(received.length, 4)
})

test('host, timeout and CLI diagnostics are translated before reaching a toast', () => {
  assert.match(actionError(Error('input: Invalid input')), /刷新/)
  assert.match(actionError(Error('Could not determine the calling terminal')), /工作区/)
  assert.match(actionError(Error('There is no bot named sample')), /重新选择/)
  assert.match(actionError(Error('timeout')), /避免重复/)
  assert.equal(actionError(Error('已跨日，请刷新')), '已跨日，请刷新')
  assert.ok(!actionError(Error('spawn failed (trace)')).includes('spawn'))
})

function senderFixture(response) {
  const calls = []
  let state = { items: {}, calendarEdits: {} }
  const service = createService(undefined, async () => ({ tasks: [] }), {
    readState: async () => structuredClone(state),
    saveState: async (next) => (state = next),
    runOrca: async (args, options) => {
      calls.push({ args, options })
      if (args[1] === 'create') return { ok: true, result: { terminal: { handle: 'term_sample' } } }
      if (args[1] === 'close') return { ok: true }
      return response()
    },
  })
  return { service, calls, state: () => state }
}
const sampleDispatch = {
  itemId: 'demo',
  itemKind: 'task',
  title: '纸样测试',
  targetType: 'bot',
  targetName: '示例助手',
  contextText: '示例背景',
}
test('dedicated sender parses full receipts, reuses the destination chat and keeps text off argv', async () => {
  const { service, calls } = senderFixture(() => ({
    ok: true,
    result: { message: { id: 'msg_sample', to_handle: 'orca_session_id:sample' } },
  }))
  const note = '试排 “甲”\n$placeholder'
  const first = await service.dispatch({ ...sampleDispatch, note })
  assert.equal(first.messageId, 'msg_sample')
  assert.equal(first.chatId, 'sample')
  assert.equal(first.userState.items.demo.dispatched.prompt, note)
  await service.dispatch({ ...sampleDispatch, selectedChoice: '另一方案' })
  await service.dispatch({ ...sampleDispatch, targetName: '另一助手', itemKind: 'meeting' })
  for (const [i, chat] of ['new', 'sample', 'new'].entries()) {
    const [create, send, close] = calls.slice(i * 3, i * 3 + 3)
    assert.deepEqual(create.args.slice(0, 2), ['terminal', 'create'])
    assert.deepEqual(send.args.slice(0, 2), ['orchestration', 'send'])
    assert.ok(send.args.includes('--full'))
    for (const [key, value] of [
      ['--chat', chat],
      ['--from', 'term_sample'],
      ['--body-file', '-'],
      ['--to', i === 2 ? 'bot:另一助手' : 'bot:示例助手'],
    ]) {
      assert.equal(send.args[send.args.indexOf(key) + 1], value)
    }
    assert.deepEqual(close.args, ['terminal', 'close', '--terminal', 'term_sample', '--json'])
  }
  assert.ok(calls[1].options.stdin.includes(note))
  assert.ok(!calls[1].args.includes(note))
  assert.ok(calls[4].options.stdin.includes('另一方案'))
})
test('failed or incomplete sends close only their own sender and never mark progress', async () => {
  for (const response of [
    () => {
      throw Error('timeout')
    },
    () => ({ ok: true, result: {} }),
  ]) {
    const { service, calls, state } = senderFixture(response)
    await assert.rejects(service.dispatch(sampleDispatch), /timeout|回执/)
    assert.equal(calls.length, 3)
    assert.equal(calls.at(-1).args[1], 'close')
    assert.deepEqual(state().items, {})
  }
})
test('invalid targets and state fields are rejected before any side effect', async () => {
  const { service, calls, state } = senderFixture(() => {
    throw Error('unexpected call')
  })
  for (const patch of [
    { itemId: '__proto__' },
    { title: ' ' },
    { targetType: 'other' },
    { targetType: 'group' },
    { targetName: '' },
    { itemKind: 'invalid' },
    { note: [] },
  ]) {
    await assert.rejects(service.dispatch({ ...sampleDispatch, ...patch }), /检查事项/)
  }
  await assert.rejects(service.setItemState({ itemId: 'sample', stage: 'wrong' }))
  await assert.rejects(service.setItemState({ itemId: 'sample', restore: [] }))
  await assert.rejects(service.openChat({ chatId: '--help' }))
  await assert.rejects(
    service.updateMeetingTime({ editKey: 'sample', date: today, start: '23:45', end: '23:00' }),
  )
  await assert.rejects(
    service.updateMeetingTime({
      editKey: 'sample',
      date: today,
      start: '23:45',
      end: '24:00',
      minutes: 60,
    }),
  )
  assert.deepEqual(state(), { items: {}, calendarEdits: {} })
  assert.equal(calls.length, 0)
})
