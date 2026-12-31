import { test, assert } from 'orca/testing'
import { mkdtemp, readFile, writeFile, rm, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { initial, editPlan, projectPlan } from './plan'
import { loadFile, schedule, span } from './file.mjs'
import { connectAgenda } from './bridge'
import { today, type Card, type View } from '../model'
import type { OrcaWorkerApi } from 'orca/worker'
const day = today()
const tasks = ['a', 'b', 'c'].map((id) => ({
  id,
  date: day,
  ownerType: 'mine',
  title: '示例事项',
  dueText: '今晚',
}))
const cards = [
  { key: 'thread', label: '示例事项', items: [{ itemUid: 'uid', number: 7, title: '示例事项' }] },
] as Card[]
function fixture(source = tasks) {
  const p = initial(),
    items = {}
  const get = () => projectPlan(p, day, source, cards, items)
  const act = (op: string, key: string, value?: string) =>
    editPlan(p, get(), { op, key, value }, items)
  return { p, get, items, act }
}
test('manual order survives upstream reorder, new rows append, completed tombstones stay reversible', () => {
  const list = structuredClone(tasks)
  const { act, get } = fixture(list)
  act('down', 't:a')
  act('complete', 't:b')
  list.reverse()
  list.splice(1, 1)
  list.unshift({ ...tasks[0], id: 'd' })
  assert.deepEqual(
    get().rows.map((r) => [r.key, r.done]),
    [
      ['t:b', true],
      ['t:a', false],
      ['t:c', false],
      ['t:d', false],
    ],
  )
  list.push({ ...tasks[1], title: '已重写' })
  assert.equal(get().rows[0].title, '已重写')
  act('undo', 't:b')
  assert(!get().rows[0].done)
})
test('read confirmation and completed task never imply each other', () => {
  const card = { ...cards[0], confirmedAt: 1 }
  const p = initial(),
    items = {}
  const get = () => projectPlan(p, day, [{ ...tasks[0], threadKey: card.key }], [card], items)
  assert(!get().rows[0].done)
  editPlan(p, get(), { op: 'complete', key: 't:a' }, items)
  assert.equal(card.confirmedAt, 1)
  card.confirmedAt = 0
  assert(get().rows[0].done)
})
test('identical titles never bind, explicit bind and detach survive polling', () => {
  const { get, act } = fixture()
  act('add', 'i:uid')
  assert.equal(get().rows.length, 4)
  act('link', 't:a', 'i:uid')
  assert.equal(get().rows.length, 3)
  assert.equal(get().rows[0].topic?.threadKey, 'thread')
  assert.equal(get().rows[0].due, '今晚')
  assert.deepEqual(get().rows, get().rows)
  act('link', 't:a', '')
  assert.equal(get().rows.length, 4)
})
test('exact itemUid, threadKey, and reverse agendaTaskId support manual opt-out', () => {
  for (const by of ['itemUid', 'threadKey', 'agendaTaskId']) {
    const p = initial(),
      items = {}
    const t = { ...tasks[0], [by]: by === 'threadKey' ? 'thread' : by === 'itemUid' ? 'uid' : 'a' }
    const c = structuredClone(cards[0])
    if (by === 'agendaTaskId') c.items[0].agendaTaskId = 'a'
    const get = () => projectPlan(p, day, [t], [c], items)
    const topic = by === 'threadKey' ? 'g:thread' : 'i:uid'
    editPlan(p, get(), { op: 'add', key: topic }, items)
    assert.equal(get().rows.length, 1)
    assert.equal(get().rows[0].topic?.key, topic)
    editPlan(p, get(), { op: 'link', key: 't:a', value: '' }, items)
    assert(!get().rows[0].topic)
  }
})
test('quiet ownership, overdue and acceptance, date rollover and manual include', () => {
  const list = tasks.map((t) => ({ ...t, ownerType: 'others', dueText: '' }))
  const p = initial(),
    items = {}
  const get = () =>
    projectPlan(
      p,
      day,
      [list[0], { ...list[1], ddl: { at: '2001-01-01' } }, { ...list[2], needsAcceptance: true }],
      [],
      items,
    )
  assert.deepEqual(
    get().rows.map((x) => x.key),
    ['t:b', 't:c'],
  )
  editPlan(p, get(), { op: 'add', key: 't:a' }, items)
  assert.equal(get().rows.length, 3)
  assert.equal(projectPlan(p, '2099-01-01', list, [], items).rows.length, 0)
})
const doc = {
  timezone: 'Asia/Shanghai',
  policy: { revision: 1, url: 'https://example.feishu.cn/docx/test' },
  recurringRules: [],
  tasks,
  oneOffMeetings: [],
  unknown: { keep: true },
}
const timing = { date: day, start: '11:15', end: '12:00' }
async function isolated(fn: (file: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), 'planner-'))
  try {
    const file = join(dir, 'agenda.json')
    await writeFile(file, JSON.stringify(doc))
    await fn(file)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
test('select commits a meeting after a racing external update, preserving unrelated records', () =>
  isolated(async (file) => {
    await schedule({ ...timing, title: '示例会议' }, file, async (n: number) => {
      if (!n) await writeFile(file, JSON.stringify({ ...doc, tasks: [...tasks, { id: 'new' }] }))
    })
    const saved = await loadFile(file)
    assert.equal(saved.tasks.length, 4)
    assert.equal(saved.oneOffMeetings[0].minutes, 45)
    assert.deepEqual(saved.unknown, doc.unknown)
    assert.deepEqual(await readdir(join(file, '..')), ['agenda.json'])
  }))
test('drop twice moves one block and preserves original task date and deadline', () =>
  isolated(async (file) => {
    await schedule({ ...timing, taskKey: 't:a' }, file)
    await schedule({ ...timing, taskKey: 't:a', date: '2099-01-01' }, file)
    const saved = await loadFile(file)
    assert.equal(saved.oneOffMeetings.length, 1)
    assert.equal(saved.oneOffMeetings[0].date, '2099-01-01')
    assert.deepEqual(saved.tasks, tasks)
  }))
test('invalid interval or persistent version conflict never replaces the external file', () =>
  isolated(async (file) => {
    assert.throws(() => span({ ...timing, end: '11:00' }))
    assert.equal(span({ ...timing, start: '23:45', end: '24:00' }).minutes, 15)
    await assert.rejects(
      schedule({ ...timing, title: '冲突' }, file, async (n: number) => {
        await writeFile(file, JSON.stringify({ ...doc, n }))
      }),
    )
    assert.equal((await loadFile(file)).n, 3)
    assert.equal((await loadFile(file)).oneOffMeetings.length, 0)
  }))
test('two frames serialize writes, retain ticks and order across restart and external edit', () =>
  isolated(async (file) => {
    const storage = new Map(),
      handlers = new Map()
    const api = {
      storage: {
        get: async (k: string) => storage.get(k) ?? null,
        set: async (k: string, v: unknown) => storage.set(k, v),
      },
      panels: { post: () => {}, handle: (k: string, fn: unknown) => handlers.set(k, fn) },
    } as unknown as OrcaWorkerApi
    const mount = () =>
      connectAgenda(
        api,
        () => ({ cards }) as View,
        file,
        () => loadFile(file),
      )
    const call = (k: string, a = {}, surface = 'rail') =>
      handlers.get(k)(a, {
        panel: { contributionId: surface, surface: surface === 'rail' ? 'panel' : 'editor' },
        signal: new AbortController().signal,
      })
    const stop = mount()
    await call('plan.view')
    await Promise.all([
      call('plan.edit', { op: 'down', day, key: 't:a' }),
      call('plan.edit', { op: 'complete', day, key: 't:c' }, 'kanban'),
    ])
    stop()
    await writeFile(file, JSON.stringify({ ...doc, tasks: [...tasks].reverse() }))
    mount()
    const latest = await call('plan.view')
    assert.deepEqual(
      latest.rows.map((r: any) => r.key),
      ['t:b', 't:a', 't:c'],
    )
    assert(latest.rows[2].done)
    assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).tasks, [...tasks].reverse())
    await assert.rejects(async () =>
      call('plan.edit', { op: 'complete', day, key: 't:b' }, 'other'),
    )
  }))
test('undo returns an in-progress task to its original stage, repeated input is idempotent', () => {
  const p = initial(),
    items = { a: { stage: 'in_progress' } }
  const get = () => projectPlan(p, day, tasks, cards, items)
  for (const op of ['complete', 'complete', 'undo', 'undo'])
    editPlan(p, get(), { op, key: 't:a' }, items)
  assert.equal(items.a.stage, 'in_progress')
  assert.equal(get().rows.length, 3)
})
test('quiet future collaboration is not promoted by a relative due word before its date', () => {
  const p = initial()
  const list = [{ ...tasks[0], ownerType: 'shared', date: '2099-12-31' }]
  assert.equal(projectPlan(p, '2099-12-30', list, [], {}).rows.length, 0)
  assert.equal(projectPlan(p, '2099-12-31', list, [], {}).rows.length, 1)
})
