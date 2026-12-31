import { test, assert } from 'orca/testing'
import { mkdtemp, readFile, writeFile, rm, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseProgress, origin } from './progress.mjs'
import { initial, editPlan, projectPlan, layout } from './plan'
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
test('manual order survives upstream reorder, new rows enter inbox, completed tombstones stay reversible', () => {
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
    ],
  )
  assert.deepEqual(get().inbox, ['t:d'])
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
    [],
  )
  assert.deepEqual(get().inbox, ['t:a', 't:b', 't:c'])
  assert(get().all.get('t:b')?.overdue)
  editPlan(p, get(), { op: 'add', key: 't:a' }, items)
  assert.equal(get().rows.length, 1)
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
  assert.deepEqual(projectPlan(p, '2099-12-31', list, [], {}).inbox, ['t:a'])
})

test('only the first import may migrate explicit commitments and manual choices', () => {
  const p = initial()
  p.date = '2040-04-05'
  const list = [
    'past',
    'plain',
    'left',
    'right',
    'link',
    'checked',
    'added',
    'talk',
    'fixed',
    'evening',
  ].map((id) => ({ id, title: id, date: p.date, dueText: '', ownerType: 'mine' }))
  list[0].dueText = '原定 4/1，已逾期'
  list[7].title = '今日主讲'
  list[8].dueText = '4 月 5 日截止'
  list[9].dueText = '今晚交付'
  p.order = list.map((t) => 't:' + t.id)
  ;[p.order[2], p.order[3]] = [p.order[3], p.order[2]]
  p.links['t:link'] = 'g:thread'
  p.added = ['t:added']
  const get = () => projectPlan(p, p.date, list, cards, { checked: { stage: 'done' } })
  assert.deepEqual(get().inbox, ['t:past', 't:plain'])
  assert.deepEqual(
    get().rows.map((r) => r.key),
    p.order.slice(2),
  )
  list.unshift({ ...list[9], id: 'fresh' })
  list[2].dueText = '今晚交付'
  assert.deepEqual(get().inbox, ['t:fresh', 't:past', 't:plain'])
  editPlan(p, get(), { op: 'keepOverdue', key: '' }, {})
  assert.deepEqual(get().inbox, ['t:fresh', 't:plain'])
  editPlan(p, get(), { op: 'keep', key: 't:plain' }, {})
  editPlan(p, get(), { op: 'add', key: 't:fresh' }, {})
  assert.deepEqual(get().inbox, [])
  editPlan(p, get(), { op: 'remove', key: 't:fresh' }, {})
  assert(!get().rows.some((r) => r.key === 't:fresh'))
  assert.equal(get().tasks.length, list.length)
  assert.deepEqual(projectPlan(p, '2040-04-06', list, cards, {}).inbox, [])
})
test('empty migration closes the gate even for linked automatic tasks with hard deadlines', () => {
  const p = initial()
  const start = projectPlan(p, day, [], cards, {})
  editPlan(p, start, { op: 'add', key: 'g:thread' }, {})
  const later = projectPlan(
    p,
    day,
    [{ ...tasks[0], threadKey: 'thread', dueTime: '16:00' }],
    cards,
    {},
  )
  assert.deepEqual(later.inbox, ['t:a'])
  assert.deepEqual(
    later.rows.map((r) => r.key),
    ['g:thread'],
  )
})
test('pointer moves skip completed rows and persist through new imports and source reversal', () => {
  const list = structuredClone(tasks)
  const { get, p, act, items } = fixture(list)
  act('complete', 't:b')
  editPlan(p, get(), { op: 'move', key: 't:a', value: 't:c', after: true }, items)
  list.reverse()
  list.push({ ...tasks[0], id: 'new' })
  assert.deepEqual(
    get()
      .rows.filter((r) => !r.done)
      .map((r) => r.key),
    ['t:c', 't:a'],
  )
  editPlan(p, get(), { op: 'move', key: 't:a', value: 't:c', after: false }, items)
  assert.deepEqual(
    get()
      .rows.filter((r) => !r.done)
      .map((r) => r.key),
    ['t:a', 't:c'],
  )
})
test('only edited fields mask future imports, manual tasks start first and remain editable', () => {
  const p = initial()
  const source = [{ ...tasks[0], notes: '样例背景', dueTime: '12:30' }]
  const get = () => projectPlan(p, day, source, [], {})
  editPlan(p, get(), { op: 'edit', key: 't:a', fields: { title: '新的标题', due: '' } }, {})
  source[0].title = '外部改写'
  source[0].notes = '新的记录'
  assert.equal(get().rows[0].title, '新的标题')
  assert.equal(get().rows[0].due, '')
  assert.equal(get().tasks[0].detail, '新的记录')
  editPlan(p, get(), { op: 'edit', key: 't:a', fields: { notes: '本地备注' } }, {})
  source[0].notes = '重复导入'
  assert.equal(get().tasks[0].detail, '本地备注')
  assert.equal(source[0].title, '外部改写')
  assert.throws(() => editPlan(p, get(), { op: 'edit', key: 't:a', fields: { title: ' ' } }, {}))
  editPlan(
    p,
    get(),
    { op: 'new', key: 't:manual-demo', fields: { title: '手工示例', due: '明早' } },
    {},
  )
  assert.equal(get().rows[0].title, '手工示例')
  assert.equal(get().tasks.length, 2)
  assert.deepEqual(get().inbox, [])
})
test('compact layout validates each persisted size and fold independently', () => {
  assert.deepEqual(layout(), { height: 300, folded: false, calendarFolded: false })
  assert.equal(layout({ height: 0 }).height, 220)
  assert.equal(layout({ height: 1000 }).height, 680)
  assert.equal(layout({ height: NaN }).height, 300)
  assert.deepEqual(layout({ height: 350.2, folded: true }), {
    height: 350,
    folded: true,
    calendarFolded: false,
  })
})
test('sparse notes, ordinary times and source badges avoid invented history', () => {
  assert.deepEqual(parseProgress(''), { background: '', latest: undefined, history: [], total: 0 })
  const plain = '准备彩纸，下午 16:30 使用。'
  assert.equal(parseProgress(plain).background, plain)
  assert.equal(origin({ source: '例会纪要' })[0], '会议')
  assert.equal(origin({ source: '定时巡检' })[0], '巡检')
  assert.equal(origin({ source: '群聊记录' })[0], '群聊')
  assert.equal(origin({ source: '手工新建' })[0], '手工')
})
test('synthetic patrols collapse, preserve meaningful progress, and keep embedded times intact', () => {
  const repeat = ['仍未拍板', '仍无完成证据', '运行失败未更新']
  const idle = Array.from(
    { length: 12 },
    (_, i) => String(i + 11) + ':00 巡检：' + repeat[i % 3],
  ).join('。')
  const parsed = parseProgress(
    '整理彩纸。04/07 早会：已确认蓝色。' +
      idle +
      '。23:00 巡检：已交付纸样，明天 13:00 使用，但仍未确认数量。23:30 巡检：无变化',
  )
  assert.equal(parsed.background, '整理彩纸')
  assert.equal(parsed.latest?.time, '23:00')
  assert(parsed.latest?.text.includes('13:00'))
  assert.equal(parsed.total, 14)
  assert.equal(parsed.history[0].time, '23:30')
  assert.equal(parsed.history[1].count, 12)
  assert.equal(parsed.history[1].end, '22:00')
  assert.equal(parsed.history[2].kind, '早会')
})
test('midnight, backfill, failures and a substantive update between repeats', () => {
  const item = parseProgress(
    '22:00 巡检：仍未确认。23:00 巡检：仍未确认。08:00 巡检：已提交。10:00 已确认。09:10 已完成。11:00 巡检：仍未拍板。12:00 巡检：仍无变化',
  )
  assert.equal(item.latest?.time, '10:00')
  assert.deepEqual(
    item.history.map((e: any) => [e.time, e.count]),
    [
      ['11:00', 2],
      ['09:10', 1],
      ['08:00', 1],
      ['22:00', 2],
    ],
  )
  assert.equal(
    parseProgress('08:10–09:15 巡检：运行失败未更新；10:00 巡检：仍未确认').latest?.time,
    '10:00',
  )
})
test('worker persists folds and manual drafts and refuses stale undo across surfaces', () =>
  isolated(async (file) => {
    const handlers = new Map(),
      storage = new Map()
    const api = {
      storage: {
        get: async (k: string) => storage.get(k),
        set: async (k: string, v: unknown) => storage.set(k, v),
      },
      panels: { post: () => {}, handle: (k: string, v: unknown) => handlers.set(k, v) },
    } as unknown as OrcaWorkerApi
    const mount = () =>
      connectAgenda(
        api,
        () => ({ cards }) as View,
        file,
        () => loadFile(file),
      )
    const call = (name: string, a = {}) =>
      handlers.get(name)(a, {
        panel: { surface: 'panel', contributionId: 'rail' },
        signal: new AbortController().signal,
      })
    const edit = (op: string, a = {}) => call('plan.edit', { day, op, ...a })
    const stop = mount()
    const original = await call('plan.view')
    await writeFile(
      file,
      JSON.stringify({ ...doc, tasks: [...tasks, { ...tasks[0], id: 'late', dueText: '已逾期' }] }),
    )
    const batch = await edit('keepOverdue')
    assert.deepEqual((await call('plan.view')).inbox, [])
    await edit('layout', { key: 'rail', field: 'height', value: 480 })
    await edit('layout', { key: 'rail', field: 'calendarFolded', value: true })
    await edit('layout', { key: 'rail', field: 'folded', value: true })
    await edit('revert', { value: batch.undoId })
    assert.deepEqual((await call('plan.view')).inbox, ['t:late'])
    for (const op of ['add', 'keep', 'delete']) {
      const { undoId } = await edit(op, { key: 't:late' })
      assert.deepEqual((await call('plan.view')).inbox, [])
      await edit('revert', { value: undoId })
      assert.deepEqual((await call('plan.view')).inbox, ['t:late'])
    }
    const created = await edit('new', { fields: { title: '试排样件' } })
    await edit('revert', { value: created.undoId })
    assert.deepEqual((await call('plan.view')).rows, original.rows)
    const prior = await edit('link', { key: 't:a', value: 'g:thread' })
    await edit('edit', { key: 't:a', fields: { title: '编辑示例' } })
    await assert.rejects(edit('revert', { value: prior.undoId }))
    stop()
    mount()
    const result = await call('plan.view')
    assert.deepEqual(result.layouts.rail, { folded: true, calendarFolded: true, height: 480 })
    assert.equal(result.rows[0].title, '编辑示例')
    assert.equal(result.rows[0].topic.key, 'g:thread')
    assert.equal((await loadFile(file)).tasks[0].title, tasks[0].title)
  }))

test('a concrete test result outweighs an unresolved follow-up in the same report', () => {
  const parsed = parseProgress(
    '检查纸样。09:10 已收到材料。11:20 巡检：耐水测试完成，仍待确认配色。11:30 巡检：配色仍待确认。',
  )
  assert.equal(parsed.latest?.time, '11:20')
  assert.equal(parsed.history[0].time, '11:30')
})
