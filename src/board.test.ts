import { homedir } from 'node:os'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { test, assert, mockEditorHost } from 'orca/testing'
import type { OrcaWorkerApi } from 'orca/worker'
import { mkdtemp, rm, readFile, writeFile, symlink } from 'node:fs/promises'
import { realpathSync } from 'node:fs'
import { join } from 'node:path'
import {
  DAY,
  today,
  topicTitle,
  decisionText,
  summaryText,
  expected,
  OTHER,
  columns,
  fresh,
  mark,
  project,
  splitOthers,
  statusText,
  type Source,
  type Link,
  type View,
} from './model'
import {
  readMapping,
  collect,
  parseMapping,
  merge,
  pages,
  itemDetail,
  detail,
  focus,
  type Cli,
  type Feed,
} from './source'
import { connect, change, ensurePlaceholder, openBoard, service, validate } from './worker'
import { drawer, render, archive, renderRail } from './render'
const now = 1800000000000
const item = (status: string, n = 7): Link => ({
  status,
  number: n,
  title: '事项',
  askedAt: now - 100,
  event: 'e4',
  gist: '决定方向',
})
const card = (args: Partial<Source> = {}): Source => ({
  key: 's:s1',
  source: OTHER,
  title: '会话',
  summary: '测试摘要',
  activity: now - 1000,
  turn: now - 1000,
  owner: 'hash',
  seq: 0,
  items: [],
  working: false,
  session: 's1',
  ...args,
})
const feed = (args: Partial<Feed> = {}): Feed => ({
  agents: [],
  items: [],
  chats: [],
  runs: [],
  automations: [],
  ...args,
})
function rows() {
  const members = (i: number) =>
    Array.from({ length: 6 }, (_, j) => ({ sessionId: 'seat' + (i * 6 + j) }))
  return [0, 1, 2, 3].map((i) => ({
    kind: 'group',
    gid: 'g' + i,
    record: JSON.stringify({
      id: 'g' + i,
      name: '群' + i,
      folderWorkspaceId: 'w' + i,
      members: members(i),
      threads: Array.from({ length: [0, 0, 3, 2][i] }, (_, j) => ({
        id: 't' + j,
        members: members((i === 2 ? 4 : 7) + j),
      })),
    }),
  }))
}
function board(...sources: Source[]) {
  const local = fresh(now),
    cols = columns(local, [])
  const view: View = {
    cards: sources.map((s) => project(s, local, cols, 7, now)),
    columns: cols,
    days: 30,
    override: 7,
    warnings: [],
    sync: now,
    seconds: 18,
  }
  return { local, view }
}
test('54 unique seats → 4 groups / 9 threads, main and child sequences, open seat and union dedup', () => {
  const messages = ['main', 't0', 't0'].map((threadId, i) => ({
    kind: 'message',
    gid: 'g2',
    seq: i + 1,
    record: JSON.stringify({
      groupId: 'g2',
      threadId: threadId === 'main' ? undefined : threadId,
      text: '消息' + i,
      createdAt: now + i,
      author: { kind: 'owner' },
      automationId: i === 2 ? 'job' : undefined,
    }),
  }))
  const map = parseMapping([...rows(), ...messages])
  assert.equal(map.seats.size, 54)
  assert.equal(map.groups.length, 4)
  const chats = [...map.seats.keys(), 'a'].map((id) => ({ id, bot: 'Bot' }))
  const cards = merge(
    feed({
      chats,
      agents: ['seat24', 'a', 'b'].map((orcaSessionId) => ({
        kind: 'chat',
        orcaSessionId,
        state: 'working',
      })),
    }),
    map,
  )
  assert.equal(cards.length, 11)
  assert.equal(cards.find((s) => s.key === 'g:g2/main')?.seq, 1)
  const t = cards.find((s) => s.key === 'g:g2/t0')!
  assert.equal(t.seq, 2)
  assert.equal(t.bot, 'Bot')
  assert(t.working)
})
test('duplicate, unknown schema and orphan messages fail closed', () => {
  assert.throws(() => parseMapping([...rows(), rows()[0]]))
  assert.throws(() => parseMapping([{ kind: 'group', record: '{}' }]))
  assert.throws(() => parseMapping([{ kind: 'message', seq: 1, gid: 'missing', record: '{}' }]))
})
const publicCli: Cli = async (...a) => {
  if (a[0] === 'workspace') return { inactive: { afterDays: 3 } }
  if (a[0] === 'agent') return { agents: [] }
  if (a[0] === 'automations') return { automations: [], runs: [] }
  if (a[1] === 'list') return { bots: [{ name: 'Bot' }] }
  if (a[1] === 'chats')
    return {
      chats: [{ id: 's1', title: '单聊', lastAsked: '绝不保存正文', lastTurn: { at: now } }],
    }
  return { items: [] }
}
test('read-only failure preserves manual assignments, pin, alias and confirmation', async () => {
  const f = await collect(publicCli, async () => {
    throw Error('readonly')
  })
  assert.equal(f.groups.length, 0)
  assert.equal(f.sources.length, 1)
  assert(f.warnings.length)
  const { local } = board(...f.sources)
  local.custom.push({ id: 'custom:1', name: '人工' })
  const s = f.sources[0]
  local.cards[s.key] = { column: 'custom:1', alias: '短名', mark: mark(s, now), pinned: true }
  const c = project(s, local, columns(local, []), 3, now)
  assert(c.pinned)
  assert.equal(c.label, '短名')
  assert.equal(c.column, 'custom:1')
  assert.equal(c.status, 'confirmed')
  assert(!JSON.stringify(local).includes('绝不保存正文'))
})
test('seven-day baseline includes boundary, running and Needs you, suppresses old history', () => {
  for (const [age, extras, status] of [
    [7, {}, 'reply'],
    [8, {}, 'confirmed'],
    [40, {}, 'archived'],
    [40, { working: true }, 'running'],
    [40, { items: [item('needs_you')] }, 'decision'],
  ] as [number, Partial<Source>, string][]) {
    const s = card({ ...extras, activity: now - age * DAY })
    assert.equal(project(s, fresh(now), [], 30, now).status, status)
  }
})
test('only working or Item waiting runs, simultaneous Needs you wins and keeps badge', () => {
  for (const state of ['blocked', 'waiting', 'done', 'working']) {
    const [s] = merge(
      feed({ agents: [{ kind: 'chat', orcaSessionId: 's1', state, updatedAt: now }] }),
      parseMapping([]),
    )
    assert.equal(s.working, state === 'working')
  }
  const s = card({ items: [item('waiting')] })
  assert.equal(board(s).view.cards[0].status, 'running')
  s.items.push(item('needs_you', 8))
  const c = board(s).view.cards[0]
  assert(c.red && c.waiting)
  assert.equal(c.status, 'decision')
  assert.match(render(board(s).view), /后台等待/)
})
test('confirmation rejects rename, timestamp jitter, duplicate question, late and stale signals', () => {
  const s = card({ seq: 5, items: [item('needs_you')] })
  const { local, view } = board(s)
  change(local, view, { op: 'check', key: s.key }, now)
  const status = (extra: Partial<Source>) =>
    project({ ...s, ...extra }, structuredClone(local), [], 7, now + DAY).status
  assert.equal(status({ title: '改名', activity: now + 200, turn: now + 200 }), 'confirmed')
  assert.equal(status({ seq: 6, activity: now - 50 }), 'confirmed')
  assert.equal(status({ seq: 6, activity: now + 500 }), 'decision')
  assert.equal(status({ owner: 'new', turn: now + 500 }), 'decision')
  assert.equal(
    status({ items: [{ ...item('needs_you'), event: 'e5', askedAt: now + 2 }] }),
    'decision',
  )
  assert.equal(status({ items: [{ ...item('needs_you'), askedAt: now + 2 }] }), 'confirmed')
  change(local, view, { op: 'check', key: s.key }, now)
  assert.equal(status({}), 'decision')
})
test('max(activity, confirmation) controls soft archive, every open item protects, restore clears mark', () => {
  const s = card(),
    { local, view } = board(s)
  local.cards[s.key].mark = mark(s, now)
  for (const status of ['planned', 'in_progress', 'waiting', 'needs_you'])
    assert.equal(
      project({ ...s, items: [item(status)] }, local, [], 3, now + 9 * DAY).status,
      'confirmed',
    )
  assert.equal(
    project({ ...s, activity: now + 2 * DAY }, local, [], 3, now + 4 * DAY).status,
    'confirmed',
  )
  view.cards = [project(s, local, [], 3, now + 4 * DAY)]
  assert.equal(view.cards[0].status, 'archived')
  assert.match(archive(view, '会话'), /移回/)
  change(local, view, { op: 'restore', key: s.key }, now + 4 * DAY)
  assert.equal(project(s, local, [], 3, now + 4 * DAY).status, 'reply')
})
test('dedicated runs fold, reused chat survives with old activity and two failures aggregate', () => {
  const runs = ['a', 'b', 'c'].map((chatSessionId, i) => ({
    chatSessionId,
    automationId: i === 2 ? 'reuse' : 'job',
    createdAt: now - i,
    title: '例行',
    status: 'dispatch_failed',
  }))
  const chats = runs.map((r) => ({
    id: r.chatSessionId,
    title: '例行',
    lastTurn: { at: now },
    lastAsked: '自动任务',
  }))
  const src = merge(
    feed({ runs, chats, automations: [{ id: 'reuse', bot: { runsIn: 'chat' } }] }),
    parseMapping([]),
    [card({ key: 's:c', activity: now - 10000 })],
  )
  assert.equal(src.filter((x) => x.alert).length, 1)
  const reused = src.find((s) => s.key === 's:c')!
  assert(!reused.run)
  assert.equal(reused.activity, now - 10000)
  const { view } = board(...src)
  assert.equal(splitOthers(view.cards).runs.length, 1)
  assert.match(render(view), /自动运行记录 \(1\)/)
})
test('pagination passes exact cursor, refuses loops and arbitrary option-like IDs', async () => {
  const calls: string[][] = []
  const out = await pages(
    async (...a) => {
      calls.push(a)
      return { items: [{}], nextCursor: calls.length === 1 ? 'abc' : null }
    },
    'items',
    ['bot', 'item', 'list'],
  )
  assert.equal(out.length, 2)
  assert.deepEqual(calls[1].slice(-2), ['--cursor', 'abc'])
  await assert.rejects(pages(async () => ({ runs: [], nextCursor: 'loop' }), 'runs', []))
  await assert.rejects(async () => focus(publicCli, card({ session: '--help', bot: 'x' })))
})
test('urgent strip before columns, alias escaping, 10 recent, today and older confirmed', () => {
  const { view } = board(
    ...Array.from({ length: 13 }, (_, i) =>
      card({ key: 's:' + i, title: '<img src=x onerror=bad>' }),
    ),
  )
  view.cards[0].pinned = true
  view.cards[1].status = 'confirmed'
  view.cards[1].confirmedAt = 1
  const page = render(view)
  assert(page.includes('📌 加急') && page.indexOf('📌 加急') < page.indexOf('<main'))
  assert(!page.includes('<img'))
  assert.match(page, /更早已确认/)
  assert.match(page, /更早 \(3\)/)
})
test('read-only detail shows replaced question, recommendations, complete escaped text and filtered recent request', async () => {
  const { view } = board(card({ items: [item('needs_you')] }))
  const d = itemDetail({
    item: {
      number: 7,
      title: '审阅',
      status: 'needs_you',
      question: {
        eventId: 'e2',
        text: '全文 A 和 B',
        gist: '<script>abc</script>',
        decisions: [
          { question: '怎么选', replies: [{ label: 'A', recommended: true }, { label: 'B' }] },
        ],
      },
    },
    events: ['e1', 'e2'].map((id) => ({ id, data: { ask: {}, text: '事件' }, at: now })),
  })
  const out = drawer(view, view.cards[0], d)
  for (const token of [
    '速览模式',
    '已由较新的问题取代',
    '★ 推荐',
    '2. B',
    '直达原会话',
    '&lt;script&gt;',
  ])
    assert(out.includes(token))
  assert(!out.includes('<script>') && !out.includes('全文 A 和 B'))
  let args: string[] = []
  await detail(async (...a) => {
    args = a
    return { entries: [] }
  }, card())
  assert.deepEqual(args, ['agent', 'read', 'orca_session_id:s1', '--limit', '100'])
})
test('handler denies unknown actions, unlisted sessions, injected fields, arbitrary Item and target', () => {
  const { view } = board(card())
  for (const a of [
    { op: '__proto__' },
    { op: 'exec' },
    { op: 'pin', key: 's:s1', args: [] },
    { op: 'tasks', key: 's:s1', number: 42 },
    { op: 'jump', key: 'external' },
    { op: 'bind', key: 's:s1', value: 'bad' },
    { op: 'days', value: -1 },
    { op: 'alias', key: 's:s1', value: 'bad\n' },
  ])
    assert.throws(() => validate(a, view))
})
function host() {
  const calls: any[] = [],
    state: Record<string, any> = {}
  const api = {
    host: {
      call: async (method: string, args: unknown) => {
        calls.push([method, args])
        if (method === 'workspace.open') return { opened: true }
        return { workspaces: [{ id: 'folder:test', path: homedir() + '/orca/projects/Home' }] }
      },
    },
    storage: {
      get: async (k: string) => state[k] ?? null,
      set: async (k: string, v: unknown) => (state[k] = v),
    },
    settings: { get: async () => ({}) },
  } as unknown as OrcaWorkerApi
  return { api, calls, state }
}
test('Home placeholder isolated exclusive creation, symlink rejected and existing text unchanged', async () => {
  const dir = await mkdtemp(join(realpathSync(process.cwd()), '.orca/fixture-'))
  try {
    await ensurePlaceholder(dir)
    const p = join(dir, '.kanban.orca')
    assert.equal(await readFile(p, 'utf8'), '{}\n')
    await writeFile(p, 'keep')
    await ensurePlaceholder(dir)
    assert.equal(await readFile(p, 'utf8'), 'keep')
    await rm(p)
    await symlink('nonexistent', p)
    await assert.rejects(ensurePlaceholder(dir))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
test('command orders placeholder → workspace.open → editor.open; no change to mock document', async () => {
  const { api, calls } = host()
  await openBoard(api, async () => {
    calls.push(['ensure'])
  })
  assert.deepEqual(
    calls.map((x) => x[0]),
    ['workspace.list', 'ensure', 'workspace.open', 'editor.open'],
  )
  assert.deepEqual(calls.at(-1)[1], { workspaceId: 'folder:test', path: '.kanban.orca' })
  const h = mockEditorHost({ text: 'fixture' })
  try {
    await orca.document!.session()
    assert.equal(h.edits.length, 0)
  } finally {
    h.dispose()
  }
})
test('single-flight refresh, failed snapshot retention, safe storage and status', async () => {
  let n = 0
  const { api, state } = host(),
    svc = service(api, async () => {
      if (++n > 1) throw Error()
      return { groups: [], sources: [card({ activity: Date.now() })], days: 30, warnings: [] }
    })
  const [v, w] = await Promise.all([svc.refresh(), svc.refresh()])
  assert.equal(n, 1)
  assert.equal(v.sync, w.sync)
  assert.match(statusText(v.cards), /0 需拍板 · 1 待回复/)
  await svc.handle({ op: 'pin', key: 's:s1' })
  const stale = await svc.refresh()
  assert(stale.cards[0].pinned)
  assert.equal(stale.sync, v.sync)
  assert(stale.warnings.length)
  assert(!JSON.stringify(state).includes('测试摘要'))
  assert.equal(state['kanban.v1'].schemaVersion, 1)
  svc.dispose()
})
test('rejects removed actions, bot focus and workspace fallback use only snapshot destinations', async () => {
  const { api, calls } = host()
  let args: string[] = []
  const svc = service(
    api,
    async () => ({
      days: 3,
      warnings: [],
      groups: [],
      sources: [
        card({ bot: 'Bot', items: [item('waiting')] }),
        card({ key: 's:s2', workspace: 'folder:w' }),
      ],
    }),
    async (...a) => {
      args = a
      return { focused: true }
    },
  )
  await svc.refresh()
  await svc.handle({ op: 'jump', key: 's:s1' })
  assert.deepEqual(args, ['bot', 'chats', 'open', 's1', '--bot', 'Bot', '--focus'])
  await assert.rejects(svc.handle({ op: 'tasks', key: 's:s1', number: 7 }))
  assert(!calls.some((x) => x[0] === 'commands.run'))
  await svc.handle({ op: 'jump', key: 's:s2' })
  assert.deepEqual(
    calls.find((x) => x[0] === 'workspace.open'),
    ['workspace.open', { workspaceId: 'folder:w' }],
  )
  svc.dispose()
})
test('routine runs do not inflate status, one Needs you alert surfaces, home reuse never hides', () => {
  const runs = ['a', 'b', 'home'].map((chatSessionId, i) => ({
    chatSessionId,
    automationId: 'job',
    createdAt: now - i,
    title: '检查',
    status: 'completed',
  }))
  const chats = runs.map((r) => ({
    id: r.chatSessionId,
    title: '检查',
    home: r.chatSessionId === 'home',
    lastTurn: { at: now },
  }))
  const normal = merge(feed({ runs, chats }), parseMapping([]))
  assert.equal(normal.filter((x) => x.run).length, 2)
  const { view } = board(...normal)
  assert.equal(
    statusText(view.cards.filter((c) => c.run)),
    '▦ 看板 · 0 需拍板 · 0 待回复 · 0 进行中',
  )
  assert.match(render(view), /待回复 \(1\)/)
  const items = ['a', 'b'].map((id, i) => ({
    chat: { id },
    number: i + 1,
    status: 'needs_you',
    question: { eventId: 'e' + i, asked: { at: now }, gist: '检查结果' },
  }))
  const alerted = board(...merge(feed({ runs, chats, items }), parseMapping([]))).view
  assert.equal(alerted.cards.filter((c) => c.alert).length, 1)
  assert.equal(alerted.cards.find((c) => c.alert)?.items.length, 2)
  assert.equal(splitOthers(alerted.cards).runs.length, 1)
})
test('custom columns reorder and collapse, bind and reset, pin ceiling', () => {
  const { local, view } = board(...Array.from({ length: 6 }, (_, i) => card({ key: 's:' + i })))
  for (const value of ['甲', '乙']) change(local, view, validate({ op: 'add', value }, view), now)
  view.columns = columns(local, [])
  const key = view.columns[1].id
  change(local, view, validate({ op: 'left', key }, view), now)
  change(local, view, validate({ op: 'collapse', key }, view), now)
  view.columns = columns(local, [])
  assert.equal(view.columns[0].name, '乙')
  assert(view.columns[0].collapsed)
  for (const value of [key, '']) {
    change(local, view, validate({ op: 'bind', key: 's:0', value }, view), now)
    assert.equal(project(view.cards[0], local, view.columns, 3, now).column, value || OTHER)
  }
  for (const c of view.cards.slice(0, 5)) {
    change(local, view, validate({ op: 'pin', key: c.key }, view), now)
    c.pinned = true
  }
  assert.throws(() => change(local, view, { op: 'pin', key: 's:5' }, now))
})
test('new-thread action copies only the user title then opens the verified group, no message call', async () => {
  const { api, calls } = host()
  const copies: string[] = []
  const svc = service(
    api,
    async () => ({
      days: 3,
      warnings: [],
      groups: [{ id: 'g:1', workspace: 'folder:group', name: '群' }],
      sources: [],
    }),
    async () => {
      throw Error('unexpected CLI')
    },
    async (t) => {
      copies.push(t)
      calls.push(['copy'])
    },
  )
  await svc.refresh()
  await svc.handle({ op: 'create', key: 'g:1', value: '草稿 $(echo unsafe)' })
  assert.deepEqual(copies, ['草稿 $(echo unsafe)'])
  assert.deepEqual(
    calls.filter((x) => x[0] !== 'statusBar.update'),
    [['copy'], ['workspace.open', { workspaceId: 'folder:group' }]],
  )
  await assert.rejects(svc.handle({ op: 'create', key: 'other', value: '标题' }))
  svc.dispose()
})
test('unsupported storage version is never overwritten', async () => {
  const { api, state } = host()
  state['kanban.v1'] = { schemaVersion: 2, keep: true }
  const svc = service(api, async () => {
    throw Error('must not read')
  })
  const result = await svc.refresh()
  assert.equal(result.sync, 0)
  assert(result.warnings.length)
  assert.deepEqual(state['kanban.v1'], { schemaVersion: 2, keep: true })
  svc.dispose()
})
test('real sqlite3 read-only connection sees committed WAL fixture and leaves DB and WAL bytes untouched', async () => {
  const dir = await mkdtemp(join(realpathSync(process.cwd()), '.orca/wal-')),
    file = join(dir, 'fixture.db')
  const writer = spawn('/usr/bin/sqlite3', ['-batch', '-init', '/dev/null', '-bail', file])
  const exit = once(writer, 'exit')
  try {
    const ready = new Promise<void>((resolve, reject) => {
      writer.stdout.on('data', (data) => {
        if (String(data).includes('fixture-ready')) resolve()
      })
      writer.stderr.on('data', () => reject(Error('fixture failed')))
      writer.once('exit', () => reject(Error('early exit')))
    })
    writer.stdin.write(
      "PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; CREATE TABLE bot_groups(id TEXT,record TEXT); CREATE TABLE bot_group_messages(group_id TEXT,sequence INTEGER,record TEXT); INSERT INTO bot_groups VALUES ('g0','" +
        rows()[0].record +
        "');\n.print fixture-ready\n",
    )
    await ready
    const bytes = () => Promise.all([readFile(file), readFile(file + '-wal')])
    const before = await bytes()
    const m = await readMapping(file)
    assert.equal(m.seats.size, 6)
    assert.deepEqual(await bytes(), before)
    await assert.rejects(readMapping(join(dir, 'missing.db')))
  } finally {
    writer.stdin.end()
    await exit
    await rm(dir, { recursive: true, force: true })
  }
})
import { TitleQueue, parseResult, modelInput, due, excerpt, watermark } from './title'
const line = (text: string, at = now) => ({ text, at, who: '主人' })
const dataOf = (...sources: Source[]) => ({ groups: [], sources, days: 7, warnings: [] })
const wait = (n = 1) => new Promise((r) => setTimeout(r, n))
async function until(fn: () => boolean) {
  for (let i = 0; i < 100 && !fn(); i++) await wait(2)
  assert(fn())
}
test('only owner text and actual turn replies survive, pure mailbox cannot move watermarks or wake', async () => {
  const message = (seq: number, owner: boolean, reply?: string, mailFollowUp = false) => ({
    kind: 'message',
    gid: 'g0',
    seq,
    record: JSON.stringify({
      groupId: 'g0',
      author: { kind: owner ? 'owner' : 'bot' },
      text: owner ? '主人正文' : 'internal asked',
      createdAt: now + seq,
      mailFollowUp,
      turns: [{ mailbox: !owner, reply, endedAt: now + seq + 1 }],
    }),
  })
  const input = [
    message(1, true, '有效回复'),
    message(2, false, 'NO_REPLY', true),
    message(3, false, '  '),
    message(4, false, '转交后真实回复', true),
  ]
  const group = () => merge(feed(), parseMapping([...rows(), ...input]))[0]
  const s = group()
  assert.equal(s.summary, '转交后真实回复')
  assert.equal(s.rounds, 2)
  assert.deepEqual(
    s.dialogue?.map((x) => x.text),
    ['主人正文', '有效回复', '转交后真实回复'],
  )
  const { local, view } = board(s)
  change(local, view, { op: 'check', key: s.key }, now + 8)
  input.push(message(10, false, ' NO_REPLY ', true), message(11, false))
  const quiet = group()
  assert.equal(quiet.seq, 4)
  assert.equal(quiet.activity, s.activity)
  assert.equal(project(quiet, local, [], 7, now + 12).status, 'confirmed')
  input.push(message(13, false, '刚刚回复'))
  assert.equal(project(group(), local, [], 7, now + 15).status, 'reply')
  const d = await detail(async () => {
    throw Error('no seat fallback')
  }, s)
  assert.equal(d.dialogue?.length, 3)
})
test('decision gist and choices occur once alongside the recent chat, no obsolete navigation', async () => {
  const s = card({ dialogue: [line('会话正文')], items: [item('needs_you')] })
  const { view } = board(s)
  const d = await detail(
    async () => ({
      item: {
        number: 7,
        status: 'needs_you',
        title: '审批',
        question: {
          eventId: 'q',
          gist: '背景信息',
          text: '选项一/选项二',
          decisions: [{ question: '怎么选', replies: [{ label: '选项一' }, { label: '选项二' }] }],
        },
      },
      events: [
        {
          id: 'q',
          data: { ask: { questions: [{ prompt: '怎么选', options: [{ label: '选项一' }] }] } },
        },
      ],
    }),
    s,
    7,
  )
  const out = drawer(view, view.cards[0], d)
  for (const x of ['选项一', '选项二', '背景信息', '怎么选', '会话正文'])
    assert.equal(out.split(x).length, 2)
  for (const name of ['worker', 'render', 'frame', 'panel', 'editor'])
    assert(
      !(await readFile(join(process.cwd(), 'src/' + name + '.ts'), 'utf8')).includes(
        ['view', 'tasks'].join('.'),
      ),
    )
  for (const page of [render(view), renderRail(view)]) {
    assert.match(page, /article[^>]+data-op="jump"/)
    assert.match(page, /data-op="show"/)
    assert.match(page, /需拍板/)
    assert.match(page, /待回复/)
  }
})
test('V1 migration keeps alias, column order, baseline, pin and confirmation. AI and fallback priorities are stable', () => {
  const s = card({ title: '主聊 · 群', items: [item('waiting')] })
  const local = fresh(now)
  local.custom = [{ id: 'custom:1', name: '本地' }]
  local.order = ['custom:1']
  local.collapsed = ['custom:1']
  const p = (local.cards[s.key] = {
    alias: '旧标题',
    pinned: true,
    column: 'custom:1',
    mark: mark(s, now),
    autoTitle: '智能标题',
  })
  const cols = columns(local, [])
  const c = project(s, local, cols, 7, now)
  assert.equal(c.label, '旧标题')
  assert.equal(c.column, 'custom:1')
  assert(c.pinned && cols[0].collapsed)
  assert.equal(local.cards[s.key].manualAlias, '旧标题')
  assert.equal(local.baselineAt, now)
  assert.deepEqual(local.cards[s.key].mark, p.mark)
  assert(due(c, local.cards[s.key]))
  const x = fresh(now)
  x.cards[s.key] = { autoTitle: p.autoTitle }
  assert.equal(project(s, x, [], 7, now).label, p.autoTitle)
  assert.equal(project(s, fresh(now), [], 7, now).label, '事项')
  assert.equal(project({ ...s, items: [] }, fresh(now), [], 7, now).label, '群')
})
const result = (title = '指挥台交互布局优化', bg = '背景信息') =>
  JSON.stringify({ title, bg, done: '进展', ask: '' })
test('brief covers short, pinned and locked titles and detects each input change only once', () => {
  const c = board(card({ title: '短标题', rounds: 7, seq: 17, items: [item('needs_you')] })).view
    .cards[0]
  assert(due(c, {}))
  assert(due(c, { manualAlias: '锁定' }))
  assert(!due({ ...c, run: 'auto' }, {}))
  assert(!due({ ...c, status: 'confirmed' }, {}))
  assert(!due({ ...c, pinned: true, status: 'archived' }, {}))
  const pref = {
    autoBrief: { day: today(), bg: '信息', done: '', ask: '' },
    autoBriefWatermark: watermark(c),
  }
  assert(!due({ ...c, activity: c.activity + 100 }, pref))
  for (const patch of [
    { seq: 18 },
    { rounds: 8 },
    { lastReplyAt: now },
    { messageDigest: 'changed' },
    { items: [] },
    { items: [item('waiting')] },
    { items: [{ ...item('needs_you'), event: 'next' }] },
    { items: [{ ...item('needs_you'), gist: '新的问题' }] },
  ])
    assert(due({ ...c, ...patch }, pref))
})
test('strict four fields, ANSI, fences, thoughts, limits and Markdown', () => {
  const raw = result('**指挥台交互布局优化**', '项目'.repeat(20))
  const parsed = parseResult('\x1b[32m<think>discard</think>\n```json\n' + raw + '\n```\x1b[0m')
  assert.equal(parsed?.title, '指挥台交互布局优化')
  assert.equal(parsed?.bg.length, 20)
  for (const bad of [
    '标题',
    '<think>' + raw,
    '解释' + raw,
    raw + '尾注',
    result('短'),
    result(undefined, ''),
    raw.replace('"进展"', '1'),
    raw.replace('}', ',"extra":""}'),
    raw.replace('ask', 'unknown'),
  ])
    assert(!parseResult(bad))
  const data = excerpt(
    Array.from({ length: 9 }, () =>
      line('面板设计 https://example.org/abc 邮箱 me@example.org 密码 abcd 13123456789'),
    ),
  )
  assert.equal(data.length, 6)
  assert(!JSON.stringify(data).match(/example|abcd|131/))
})
test('single flight queue deduplicates, backs off after failure and cancels on dispose', async () => {
  let calls = 0,
    active = 0,
    max = 0,
    aborted = false
  const queue = new TitleQueue(async (k, force, signal) => {
    active++
    max = Math.max(active, max)
    calls++
    try {
      if (k === 'slow') {
        await new Promise<void>((r) =>
          signal.addEventListener('abort', () => {
            aborted = true
            r()
          }),
        )
        return
      }
      await wait(2)
      if (calls === 1) throw Error()
    } finally {
      active--
    }
  }, 35)
  queue.offer('x')
  queue.offer('x')
  queue.offer('y')
  queue.offer('y')
  await until(() => calls === 2)
  await wait(5)
  queue.offer('x')
  assert.equal(calls, 2)
  await until(() => calls === 3)
  assert.equal(max, 1)
  queue.offer('slow')
  await until(() => calls === 4)
  queue.dispose()
  assert(aborted)
})
test('refresh never waits for model. Manual edits invalidate even a late successful response', async () => {
  const { api, state } = host()
  let finish!: (x: string) => void,
    started = 0
  const s = card({ title: '主聊 · 主题', dialogue: [line('不落盘正文')], rounds: 4 })
  const svc = service(
    api,
    async () => dataOf(s),
    publicCli,
    undefined,
    async () => {
      started++
      return new Promise((r) => (finish = r))
    },
  )
  const v = await Promise.race([svc.refresh(), wait(350).then(() => undefined)])
  assert(v)
  await until(() => !!finish)
  await svc.refresh()
  assert.equal(started, 1)
  await svc.handle({ op: 'alias', key: s.key, value: '手动锁定' })
  finish(result('在途生成标题不得覆盖'))
  await wait(5)
  const p = state['kanban.v1'].cards[s.key]
  assert.equal(p.manualAlias, '手动锁定')
  assert.equal(p.autoTitle, undefined)
  assert(!JSON.stringify(state).includes('不落盘正文'))
  assert.equal(p.autoBrief.bg, '背景信息')
  await svc.handle({ op: 'regenerate', key: s.key })
  await until(() => started === 2)
  finish(result('锁定后不得覆盖标题', '新摘要'))
  await until(() => state['kanban.v1'].cards[s.key].autoBrief.bg === '新摘要')
  assert.equal(state['kanban.v1'].cards[s.key].autoTitle, undefined)
  svc.dispose()
})
test('title evolution and explicit rename use snapshot state, do not call CLI automatically', async () => {
  const { api, state } = host()
  const s = card({ title: '主聊 · 测试', rounds: 1, dialogue: [line('样例正文')] })
  let calls = 0
  const args: string[][] = []
  const svc = service(
    api,
    async () => dataOf(s),
    async (...a) => {
      args.push(a)
      return {}
    },
    undefined,
    async () => {
      calls++
      return result('群聊指挥台功能优化')
    },
  )
  await svc.refresh()
  await until(() => !!state['kanban.v1'].cards[s.key].autoTitle)
  await svc.refresh()
  assert.equal(calls, 1)
  s.rounds = 4
  await svc.refresh()
  await until(() => state['kanban.v1'].cards[s.key].autoTitleWatermark.count === 4)
  assert.equal(calls, 2)
  assert.equal(args.length, 0)
  await assert.rejects(svc.handle({ op: 'rename', key: s.key, expected: '偽造' }))
  await svc.handle({
    op: 'rename',
    key: s.key,
    expected: JSON.stringify(['s1', '群聊指挥台功能优化']),
  })
  assert.deepEqual(args, [['chat', 'rename', '--session', 's1', '--name', '群聊指挥台功能优化']])
  svc.dispose()
})
test('both authorized surfaces receive broadcasts, stale actions fail, workspace changes keep revision order', async () => {
  const { api } = host()
  const posts: any[] = []
  let handler: any
  Object.assign(api, {
    panels: {
      post: (...a: any[]) => posts.push(a),
      handle: (name: string, h: any) => {
        assert.equal(name, 'board.action')
        handler = h
      },
    },
  })
  const svc = service(api, async () => dataOf(card()))
  connect(api, svc)
  const ask = (surface: string, contributionId: string, a: any, aborted = false) =>
    handler(a, { panel: { surface, contributionId }, signal: { aborted } })
  for (const pair of [
    ['panel', 'kanban'],
    ['editor', 'rail'],
    ['x', 'rail'],
  ])
    await assert.rejects(ask(pair[0], pair[1], { op: 'refresh' }))
  await assert.rejects(ask('panel', 'rail', { op: 'refresh' }, true))
  const v = await ask('panel', 'rail', { op: 'refresh' })
  const action = { op: 'check', key: 's:s1', expected: expected(v, 'check', 's:s1') }
  const res = await Promise.allSettled([
    ask('editor', 'kanban', action),
    ask('panel', 'rail', action),
  ])
  assert.equal(res.filter((x) => x.status === 'fulfilled').length, 1)
  svc.context('folder:abc')
  assert.equal(posts.length, 3)
  assert(
    posts.every(([name, v, ...rest]) => name === 'board.updated' && !!v.revision && !rest.length),
  )
  assert.equal(posts[2][1].workspace, 'folder:abc')
  assert.equal(posts[2][1].cards[0].status, 'confirmed')
  svc.dispose()
})
test('late replies in a previously acknowledged V1 row wake once, even with unchanged sequence', () => {
  const s = card({ seq: 5, messageAt: now - 1, lastReplyAt: now - 1 })
  const { local } = board(s)
  const old = mark(s, now)
  delete old.lastReplyAt
  local.cards[s.key].mark = old
  assert.equal(project(s, local, [], 7, now + 3).status, 'confirmed')
  assert.equal(project({ ...s, lastReplyAt: now + 2 }, local, [], 7, now + 3).status, 'reply')
})
test('unmapped group seats, private excerpts, oversized posts and stopped workers fail closed', async () => {
  const [lost] = merge(
    feed({
      chats: [
        {
          id: 'bot-group-member-1',
          lastSaid: 'internal log',
          lastAsked: 'internal',
          lastTurn: { at: now },
        },
      ],
    }),
    parseMapping([]),
  )
  assert(lost.filtered && !lost.summary.includes('internal'))
  const { api } = host()
  const sent: any[] = []
  Object.assign(api, { panels: { post: (_: string, x: any) => sent.push(x) } })
  const svc = service(api, async () =>
    dataOf(card({ dialogue: [line('不广播正文')], excerpts: [line('不广播摘录')] })),
  )
  await svc.refresh()
  assert(!JSON.stringify(sent).includes('不广播'))
  svc.dispose()
  await assert.rejects(svc.handle({ op: 'refresh' }))
  const big = service(api, async () => dataOf(card({ summary: '超'.repeat(90000) })))
  await big.refresh()
  assert(sent.at(-1).invalidate)
  assert(((await big.handle({ op: 'snapshot' })) as View).cards.length)
  big.dispose()
})
test('dual stale alias saves conflict and explicit unlock can restart a cancelled title', async () => {
  const { api, state } = host()
  let writes = 0,
    release!: () => void
  const s = card({ title: '主聊 · 一', dialogue: [line('新内容')], rounds: 1 })
  const svc = service(
    api,
    async () => dataOf(s),
    publicCli,
    undefined,
    async () => {
      if (++writes === 1) await new Promise<void>((r) => (release = r))
      return result('群聊会话看板显示优化')
    },
  )
  await svc.refresh()
  await until(() => !!release)
  await svc.handle({ op: 'alias', key: s.key, value: '新手改', expected: '' })
  await assert.rejects(svc.handle({ op: 'alias', key: s.key, value: '过期手改', expected: '' }))
  await svc.handle({ op: 'alias', key: s.key, value: '', expected: '新手改' })
  release()
  await until(() => !!state['kanban.v1'].cards[s.key].autoTitle)
  assert.equal(writes, 2)
  svc.dispose()
})

import { css } from './style'
const seat = (i: number, bot: string, closed = false) => ({ id: 'seat' + i, bot, closed })
const agent = (i: number, state = 'done') => ({ kind: 'chat', orcaSessionId: 'seat' + i, state })
function picked(chats: Feed['chats'], agents: Feed['agents'] = []) {
  return merge(feed({ chats, agents }), parseMapping(rows()))[0]
}
test('idle group and single bot chats focus exact paired seats without an agent, toast or workspace call', async () => {
  const group = picked([seat(0, '同事'), seat(2, '总管家')])
  const [single] = merge(feed({ chats: [{ id: 'solo', bot: '助手' }] }), parseMapping([]))
  const { api, calls } = host(),
    cliCalls: string[][] = []
  const svc = service(
    api,
    async () => dataOf(group, single),
    async (...a) => {
      cliCalls.push(a)
      return { focused: true }
    },
  )
  await svc.refresh()
  calls.length = 0
  for (const c of [group, single])
    assert.deepEqual(await svc.handle({ op: 'jump', key: c.key }), { ok: true, focused: true })
  assert.deepEqual(cliCalls, [
    ['bot', 'chats', 'open', 'seat2', '--bot', '总管家', '--focus'],
    ['bot', 'chats', 'open', 'solo', '--bot', '助手', '--focus'],
  ])
  assert.deepEqual(calls, [])
  svc.dispose()
})
test('seat tiers and ties are stable in either traversal order, including closed and agent-only rows', () => {
  const chats = [seat(0, '总管家'), seat(1, '甲'), seat(2, '乙'), seat(3, '丙', true)]
  for (const [choices, agents, winner] of [
    [chats, [agent(0), agent(1, 'working'), agent(2), agent(3, 'working')], 1],
    [chats, [agent(2), agent(3, 'working')], 2],
    [chats, [agent(5, 'working')], 0],
    [chats.map((c) => ({ ...c, closed: true })), [agent(1, 'working')], 0],
    [chats.slice(1).map((c) => ({ ...c, closed: true })), [], 1],
    [chats, [agent(0, 'working'), agent(2, 'working')], 0],
    [chats.slice(1), [agent(1, 'working'), agent(2, 'working')], 1],
    [[seat(0, '总管家', true), seat(2, '乙')], [agent(0, 'working')], 2],
  ] as [Feed['chats'], Feed['agents'], number][]) {
    for (const list of [choices, [...choices].reverse()])
      for (const active of [agents, [...agents].reverse()]) {
        const c = picked(list, active)
        assert.equal(c.session, 'seat' + winner)
        assert.equal(c.bot, list.find((x) => x.id === c.session)?.bot)
      }
  }
})
test('failed or unconfirmed focus never reports success and fallback uses only the short label', async () => {
  const { api, state, calls } = host()
  const s = card({
    bot: 'Bot',
    workspace: 'folder:g',
    source: 'g:x',
    title: '原始长指令'.repeat(30),
  })
  state['kanban.v1'] = { ...fresh(now), cards: { [s.key]: { alias: '短标题' } } }
  for (const response of [{ focused: false }, { ok: false, focused: true }, {}, null]) {
    const svc = service(
      api,
      async () => dataOf(s),
      async () => {
        if (!response) throw Error()
        return response
      },
    )
    await svc.refresh()
    calls.length = 0
    const result = await svc.handle({ op: 'jump', key: s.key })
    assert.deepEqual(result, { ok: false, focused: false, hint: '未聚焦，请选线程 · 短标题' })
    assert.equal(calls[0][0], 'workspace.open')
    assert.equal(calls[1][1].text, '▦ 未聚焦，请选线程 · 短标题')
    assert(!JSON.stringify(calls).includes('原始长指令'))
    svc.dispose()
  }
  const lone = service(
    api,
    async () => dataOf(card({ bot: 'Bot' })),
    async () => ({ focused: false }),
  )
  await lone.refresh()
  await assert.rejects(lone.handle({ op: 'jump', key: s.key }))
  lone.dispose()
})
test('workspace-only fallback is single-line, bounded, and never displays the original prompt', async () => {
  const { api, state } = host()
  const s = card({ workspace: 'folder:plain', title: '隐藏原文'.repeat(40) })
  state['kanban.v1'] = { ...fresh(now), cards: { [s.key]: { alias: '**短名称**' } } }
  const svc = service(
    api,
    async () => dataOf(s),
    async () => {
      throw Error()
    },
  )
  await svc.refresh()
  assert.deepEqual(await svc.handle({ op: 'jump', key: s.key }), {
    ok: false,
    focused: false,
    hint: '请选择标签 · 短名称',
  })
  const toast = css.match(/#toast\{([^}]+)\}/)![1].replace(/\s+/g, '')
  for (const property of [
    'white-space:nowrap',
    'overflow:hidden',
    'text-overflow:ellipsis',
    'max-width:calc(100%-24px)',
  ])
    assert(toast.includes(property))
  svc.dispose()
})
test('summary strips markdown before limiting, preserves visible words, newlines and full dialogue', () => {
  const text =
    '# 已完成 **「示例工具」插件 v0.2.0**\n> - __重点__ 与 `code`\n- 详见 [彻底切换](https://example.test/' +
    'a'.repeat(2000) +
    '(doc)) 保留尾文'
  const expected = '已完成 「示例工具」插件 v0.2.0 重点 与 code 详见 彻底切换 保留尾文'
  assert.equal(summaryText(text), expected)
  assert.equal(summaryText('**' + '字'.repeat(200) + '**'), '字'.repeat(150))
  assert.equal(
    summaryText('保留 A-B 与 foo_bar、#123 和 3 > 2'),
    '保留 A-B 与 foo_bar、#123 和 3 > 2',
  )
  const map = parseMapping([
    ...rows(),
    {
      kind: 'message',
      gid: 'g0',
      seq: 1,
      record: JSON.stringify({
        groupId: 'g0',
        author: { kind: 'bot' },
        mailFollowUp: true,
        text: '内部事件',
        createdAt: now,
        turns: [{ reply: text }],
      }),
    },
  ])
  const group = merge(feed(), map)[0]
  assert.equal(group.summary, expected)
  assert(group.dialogue?.[0].text.includes('**「示例工具」插件 v0.2.0**'))
  const [single] = merge(feed({ chats: [{ id: 'a', lastSaid: text }] }), parseMapping([]))
  assert.equal(single.summary, expected)
  const [q] = merge(
    feed({
      items: [
        {
          chat: { id: 's' },
          owner: { name: 'Bot' },
          status: 'needs_you',
          number: 9,
          question: { gist: text },
        },
      ],
    }),
    parseMapping([]),
  )
  assert.equal(q.summary, expected)
})
test('already clipped CLI snippets do not reveal partial URLs or coordination envelopes', () => {
  assert.equal(summaryText('工作完成，详见 [说明](https://example.com/a...'), '工作完成，详见 说明')
  assert.equal(summaryText('完成 **草稿'), '完成 草稿')
  assert.equal(summaryText('──── From: ORCA_SESSION_ID:bot-group-member-1 (status) ────'), '')
  const [s] = merge(
    feed({
      chats: [{ id: 'x', lastSaid: '──── From: ORCA_SESSION_ID:staff', lastAsked: '**有效提问**' }],
    }),
    parseMapping([]),
  )
  assert.equal(s.summary, '有效提问')
})
test('realistic preview cleans reply syntax and folds a linked ballot without losing the reply body', () => {
  const { view } = board(card({ items: [item('needs_you')] }))
  const d = {
    number: 7,
    title: '确认方向',
    status: 'needs_you',
    context: '**开场**',
    questions: [{ question: '确定方案吗', replies: [{ label: '立即实施', recommended: true }] }],
    events: [],
    dialogue: [line('**正文** 与 `代码`，请在 [详情](item:7) 点选：1. **立即实施** 后续原文')],
  }
  const out = drawer(view, view.cards[0], d)
  assert(!/\*\*|`|\]\(item:/.test(out))
  assert(out.includes('正文 与 代码') && out.includes('展开余文') && out.includes('后续原文'))
  assert.equal(out.replace(/<details[\s\S]*?<\/details>/g, '').split('立即实施').length, 2)
})

test('only full Markdown separator lines disappear before folding and truncation', () => {
  const body = '型号 AB-1234、A--B，温度 -12°C，保留句中 --- 符号。'
  const raw = '开头。\r\n --- \r\n一、调研结论\n* * *\n' + body + '\n___\n- - -\n结尾'
  assert.equal(summaryText(raw), '开头。 一、调研结论 ' + body + ' 结尾')
  assert.equal(summaryText('前文\n' + '-'.repeat(1900) + '\n后文', 5), '前文 后文')
  assert.equal(
    summaryText('A-1\n--\n-3.5\n---保留正文\n2026-12-29'),
    'A-1 -- -3.5 ---保留正文 2026-12-29',
  )
})
test('group and single previews remove thematic breaks before compacting the original conversation', async () => {
  const text = '正文。\n---\n一、调研结论\n***\n型号 X-12，负数 -9'
  const map = parseMapping([
    ...rows(),
    {
      kind: 'message',
      gid: 'g0',
      seq: 1,
      record: JSON.stringify({
        groupId: 'g0',
        author: { kind: 'bot' },
        text: '内部',
        createdAt: now,
        turns: [{ reply: text }],
      }),
    },
  ])
  const group = merge(feed(), map)[0]
  const single = card()
  for (const s of [group, single]) {
    const d = await detail(
      async () => ({ entries: [{ kind: 'message', role: 'assistant', text, at: now }] }),
      s,
    )
    assert.equal(d.dialogue?.[0].text, '正文。 一、调研结论 型号 X-12，负数 -9')
    const { view } = board(s)
    const out = drawer(view, view.cards[0], d)
    assert(out.includes('正文。 一、调研结论 型号 X-12，负数 -9'))
    assert(!out.includes('---'))
  }
})
test('wide navigation starts silently, failure hint is short and toasts stay above controls', async () => {
  const frame = await readFile(join(process.cwd(), 'src/frame.ts'), 'utf8')
  assert(frame.includes("navigate('open', {})"))
  assert(!frame.includes('正在打开宽屏'))
  assert(frame.includes('宽屏打开失败，请重试'))
  assert.match(css, /#toast\{[^}]*bottom:64px;[^}]*pointer-events:none;/)
})

const railArgs = ['plugin', 'open', 'local.group-kanban', '--panel', 'rail']
async function navigationFixture(
  invoke: Cli = async () => ({ focused: true }),
  openWorkspace: () => Promise<{ opened: boolean }> = async () => ({ opened: true }),
  copy: (text: string) => Promise<void> = async () => {},
) {
  const { api } = host()
  const calls: string[][] = []
  let handler: any
  const groups = [{ id: 'g:test', name: '测试群', workspace: 'folder:target' }]
  const sources = [
    card({
      key: 'g:test/main',
      source: 'g:test',
      session: 'seat',
      bot: 'Bot',
      workspace: 'folder:target',
    }),
    card({ key: 's:fallback', workspace: 'folder:other' }),
    card({ key: 's:solo', bot: 'Bot', session: 'solo' }),
  ]
  Object.assign(api, {
    panels: {
      post() {},
      handle(_: string, h: any) {
        handler = h
      },
    },
    host: {
      call: async (method: string, p: any) => {
        if (method === 'workspace.open') {
          calls.push(['workspace', p.workspaceId])
          return openWorkspace()
        }
        return {}
      },
    },
  })
  const svc = service(
    api,
    async () => ({ ...dataOf(...sources), groups }),
    async (...args) => {
      calls.push(args)
      return invoke(...args)
    },
    copy,
    undefined,
    async () => {
      calls.push(['wide'])
    },
  )
  connect(api, svc)
  await svc.refresh()
  svc.context('folder:source')
  const send = (body: unknown, rail = true, signal = new AbortController().signal) =>
    handler(body, {
      panel: rail
        ? { id: 'test', surface: 'panel', contributionId: 'rail' }
        : { id: 'test', surface: 'editor', contributionId: 'kanban' },
      signal,
    })
  return { svc, send, calls }
}
const jumpGroup = { op: 'jump', key: 'g:test/main' }
const jumpWorkspace = { op: 'jump', key: 's:fallback' }
const newThread = { op: 'create', key: 'g:test', value: '' }
test('trusted rail restores exactly once after real focus or workspace fallback, never on passive events', async () => {
  const { svc, send, calls } = await navigationFixture()
  assert.deepEqual(await send(jumpGroup), { ok: true, focused: true })
  assert.deepEqual(calls, [['bot', 'chats', 'open', 'seat', '--bot', 'Bot', '--focus'], railArgs])
  calls.length = 0
  await send(jumpWorkspace)
  assert.deepEqual(calls, [['workspace', 'folder:other'], railArgs])
  svc.context('folder:other')
  svc.context('folder:manual')
  await send({ op: 'refresh' })
  await send({ op: 'snapshot' })
  await send({ op: 'pin', key: jumpGroup.key })
  assert.equal(calls.length, 2)
  svc.dispose()
})
test('rail create opens only workspace then rail, editor jump, create, wide and forged origins never restore', async () => {
  const { svc, send, calls } = await navigationFixture()
  await send(newThread)
  assert.deepEqual(calls, [['workspace', 'folder:target'], railArgs])
  calls.length = 0
  await send(jumpGroup, false)
  await send(jumpWorkspace, false)
  await send(newThread, false)
  await send({ op: 'open' })
  for (const field of ['fromRail', 'surface', 'panel', 'ctx'])
    await assert.rejects(send({ ...jumpGroup, [field]: true }, false))
  await assert.rejects(send({ ...jumpGroup, fromRail: false }))
  assert.deepEqual(
    calls.map((a) => a[0]),
    ['bot', 'workspace', 'workspace', 'wide'],
  )
  svc.dispose()
})
test('rail opening failure does not retry, roll back or turn successful focus or create into failure', async () => {
  const { svc, send, calls } = await navigationFixture(async (...args) => {
    if (args[0] === 'plugin') throw Error('cannot show panel')
    return { focused: true }
  })
  assert.equal((await send(jumpGroup)).focused, true)
  assert.equal((await send(newThread)).ok, true)
  assert.equal((await send(jumpWorkspace)).focused, false)
  assert.deepEqual(
    calls.map((a) => a[0]),
    ['bot', 'plugin', 'workspace', 'plugin', 'workspace', 'plugin'],
  )
  svc.dispose()
})
test('negative focus restores only after successful fallback, failed navigation and aborted requests never open rail', async () => {
  const { svc, send, calls } = await navigationFixture(async () => ({ focused: false }))
  assert.equal((await send(jumpGroup)).focused, false)
  assert.deepEqual(
    calls.map((a) => a[0]),
    ['bot', 'workspace', 'plugin'],
  )
  calls.length = 0
  await assert.rejects(send({ op: 'jump', key: 's:solo' }))
  const ac = new AbortController()
  ac.abort()
  await assert.rejects(send(jumpGroup, true, ac.signal))
  assert.deepEqual(
    calls.map((a) => a[0]),
    ['bot'],
  )
  svc.dispose()
  for (const open of [
    async () => ({ opened: false }),
    async () => {
      throw Error('failed')
    },
  ]) {
    const f = await navigationFixture(async () => {
      throw Error('no focus')
    }, open)
    for (const a of [newThread, jumpGroup, jumpWorkspace]) await assert.rejects(f.send(a))
    assert(!f.calls.some((x) => x[0] === 'plugin'))
    f.svc.dispose()
  }
})
test('a superseded focus cannot reopen rail or fall back after a newer rail or editor jump', async () => {
  for (const rail of [true, false]) {
    let done!: (r: { focused: boolean }) => void
    const { svc, send, calls } = await navigationFixture(async (...a) =>
      a[0] === 'bot' ? new Promise((r) => (done = r)) : {},
    )
    const first = send(jumpGroup)
    await send(jumpWorkspace, rail)
    done({ focused: rail })
    await first
    assert.deepEqual(
      calls.map((x) => x[0]),
      rail ? ['bot', 'workspace', 'plugin'] : ['bot', 'workspace'],
    )
    svc.dispose()
  }
})
test('closed frame, worker shutdown, manual workspace change and wide navigation invalidate an in-flight restore', async () => {
  for (const mode of ['abort', 'dispose', 'manual', 'wide', 'landed']) {
    let done!: (r: { focused: boolean }) => void
    const { svc, send, calls } = await navigationFixture(async (...a) =>
      a[0] === 'bot' ? new Promise((r) => (done = r)) : {},
    )
    const ac = new AbortController()
    const first = send(jumpGroup, true, ac.signal)
    if (mode === 'abort') ac.abort()
    if (mode === 'dispose') svc.dispose()
    if (mode === 'manual') {
      svc.context('folder:target')
      svc.context('folder:elsewhere')
    }
    if (mode === 'wide') await send({ op: 'open' })
    if (mode === 'landed') svc.context('folder:target')
    done({ focused: true })
    await first
    assert.equal(calls.filter((x) => x[0] === 'plugin').length, mode === 'landed' ? 1 : 0)
    svc.dispose()
  }
})
test('stale create while copying cannot redirect the newer selection', async () => {
  let done!: () => void
  const { svc, send, calls } = await navigationFixture(
    undefined,
    undefined,
    async () => new Promise<void>((r) => (done = r)),
  )
  const first = send({ ...newThread, value: '虚拟草稿' })
  await send(jumpGroup)
  done()
  await first
  assert.deepEqual(
    calls.map((x) => x[0]),
    ['bot', 'plugin'],
  )
  svc.dispose()
})

test('active signals outrank a decision, passive wait does not and counts agree', () => {
  for (const signal of [{ working: true }, { dispatching: true }, { inFlight: true }]) {
    const { view } = board(card({ ...signal, items: [item('needs_you'), item('waiting', 8)] }))
    const c = view.cards[0]
    assert.equal(c.status, 'running')
    assert.match(statusText([c]), /0 需拍板 · 0 待回复 · 1 进行中/)
    for (const page of [render(view), renderRail(view)]) {
      const article = page.match(/<article[\s\S]*?<\/article>/)![0]
      assert.match(article, /dot running/)
      assert(!article.includes('dot red'))
      assert.match(article, /进行中[\s\S]*含待拍板/)
      assert(!article.includes('后台等待'))
    }
  }
})
test('only the latest non-automation turn within 20 minutes counts, even with no text', () => {
  function msg(seq: number, age: number, endedAt?: number, automationId?: string) {
    return {
      kind: 'message',
      seq,
      gid: 'g0',
      record: JSON.stringify({
        author: { kind: 'bot' },
        groupId: 'g0',
        createdAt: now - age,
        turns: [{ endedAt }],
        automationId,
      }),
    }
  }
  const read = (...messages: ReturnType<typeof msg>[]) =>
    merge(feed(), parseMapping([...rows(), ...messages]), [], now)[0]
  assert(read(msg(1, 1199999)).inFlight)
  assert(!read(msg(1, 1200000)).inFlight)
  assert(!read(msg(1, -1)).inFlight)
  assert(!read(msg(1, 100), msg(2, 10, now)).inFlight)
  const live = read(msg(1, 100), msg(2, 10, now, 'auto'))
  assert(live.inFlight)
  assert.equal(live.workAt, now - 100)
})
test('dispatch excludes every settled state, closed Items and unrelated links', () => {
  function read(state: string, settledAt = 0, kind = 'dispatch', closedAt = 0) {
    return merge(
      feed({
        chats: [{ id: 'x' }],
        items: [
          {
            chat: { id: 'x' },
            number: 7,
            status: 'needs_you',
            links: [{ kind, state, startedAt: now, settledAt }],
            closedAt,
          },
        ],
      }),
      parseMapping([]),
    )[0]
  }
  assert(read('working').dispatching)
  assert.equal(read('working').workAt, now)
  for (const state of [
    'completed',
    'succeeded',
    'done',
    'failed',
    'cancelled',
    'canceled',
    'stopped',
  ])
    assert(!read(state).dispatching)
  assert(!read('working', now).dispatching)
  assert(!read('working', 0, 'other').dispatching)
  assert(!read('working', 0, 'dispatch', now).dispatching)
})
test('a confirmed card wakes for later work, never for a new poll alone', () => {
  const s = card({ working: true, workAt: now })
  const { local } = board(s)
  local.cards[s.key].mark = mark(s, now)
  assert.equal(project({ ...s, activity: now + 10 }, local, [], 7, now + 5000).status, 'confirmed')
  assert.equal(project({ ...s, workAt: now + 1 }, local, [], 7, now + 5001).status, 'running')
  assert(!local.cards[s.key].mark)
})
test('Beijing midnight hides stale done immediately while preserving background and ask', () => {
  const t = Date.parse('2026-12-29T15:59:59.999Z')
  const s = card(),
    { local, view } = board(s)
  const p = local.cards[s.key]
  p.autoBrief = { bg: '背景', done: '昨日完成的事', ask: '需回复', day: today(t) }
  p.autoBriefWatermark = watermark(view.cards[0])
  assert(!due(view.cards[0], p, t))
  assert(due(view.cards[0], p, t + 1))
  const c = project(s, local, [], 7, t + 1)
  assert.equal(c.autoBrief?.done, '')
  assert.equal(c.autoBrief?.ask, '需回复')
  p.autoBrief.done = ''
  assert(!due(c, p, t + 1))
})
test('relative days and the same redaction for messages, open item titles and gists', () => {
  const project = 'Sample v0.3 r100 42 Calendar'
  const bad = [
    'https://example.org/private',
    '/home/private/a',
    'C:\\Users\\private',
    'me@example.org',
    '@private',
    '密码: private',
    'api_key=private',
    'Bearer private',
    '+86 138-1234-5678',
    'sk-private',
    'dispatch:private',
    'orca_session_id:private',
    'task_private',
    'ctx_private',
    '[Agent mail private]',
  ]
  for (const value of bad) {
    const text = project + ' ' + value
    const c = board(card({ items: [{ ...item('needs_you'), title: text, gist: text }] })).view
      .cards[0]
    const data = modelInput([line(text)], c, now)
    assert(!/example|private|138|5678/.test(JSON.stringify(data)))
  }
  const rows = excerpt([line(project, now - 2 * DAY), line(project, now - DAY), line(project)], now)
  assert(rows.every((x) => x.includes(project)))
  assert.match(rows.join(' '), /\[更早\].*\[昨日\].*\[今日 \d\d:\d\d\]/)
})
test('compact and full briefs omit empty rows, locked refresh stays accessible', () => {
  const { view } = board(card())
  const c = view.cards[0]
  c.autoBrief = { day: today(), bg: '版本 v0.3', done: '', ask: '' }
  c.alias = '已锁定'
  for (const page of [renderRail(view), render(view), drawer(view, c)]) {
    assert(page.includes('版本 v0.3') && page.includes('仅刷新摘要'))
    assert(!page.includes('ask-line') && !page.includes('brief-row progress'))
  }
  Object.assign(c.autoBrief, { done: '已完成', ask: '待确认' })
  assert.match(drawer(view, c), /三行速览[\s\S]*今日完成[\s\S]*待你决策/)
})
test('changed source aborts stale output, repeated refresh deduplicates and failed refresh preserves brief', async () => {
  const { api, state } = host()
  let release!: (x: string) => void,
    calls = 0
  const s = card({ dialogue: [line('内容')], seq: 4 })
  const svc = service(
    api,
    async () => dataOf(s),
    publicCli,
    undefined,
    async () => {
      if (++calls === 1) return new Promise<string>((r) => (release = r))
      return calls === 2 ? result('新的标题成功更新', '有效摘要') : 'invalid'
    },
  )
  await svc.refresh()
  await until(() => !!release)
  s.seq++
  await svc.refresh()
  release(result('过期结果不再生效', '旧摘要'))
  const pref = () => state['kanban.v1'].cards[s.key]
  await until(() => !!pref().autoBrief)
  assert.equal(pref().autoBrief.bg, '有效摘要')
  await svc.refresh()
  assert.equal(calls, 2)
  await svc.handle({ op: 'regenerate', key: s.key })
  await until(() => calls === 3)
  await wait(3)
  assert.equal(pref().autoBrief.bg, '有效摘要')
  svc.dispose()
})
test('queued manual refresh outranks pinned work, active work and recency', async () => {
  const order: string[] = []
  let release!: () => void
  const queue = new TitleQueue(async (k) => {
    order.push(k)
    if (k === 'first') await new Promise<void>((r) => (release = r))
  })
  queue.offer('first')
  queue.offer('old', false, 0, 1)
  queue.offer('new', false, 0, 2)
  queue.offer('active', false, 1, 1)
  queue.offer('pin', false, 2, 1)
  queue.offer('manual', true)
  release()
  await until(() => order.length === 6)
  assert.deepEqual(order, ['first', 'manual', 'pin', 'active', 'new', 'old'])
  queue.dispose()
})

function ballot(question: Record<string, unknown> | undefined, status = 'needs_you') {
  const [s] = merge(
    feed({
      chats: [{ id: 'demo' }],
      items: [
        {
          number: 123,
          title: '部署演示站',
          status,
          question,
          chat: { id: 'demo' },
        },
      ],
    }),
    parseMapping([]),
  )
  return s
}
test('current decision text wins over title, gist and model before generation and while running', () => {
  const s = ballot({
    decisions: [{ question: '**选哪种缓存策略？**' }, { question: '次问' }],
    gist: '背景',
    text: '描述',
  })
  const q = '选哪种缓存策略？'
  for (const working of [false, true]) {
    const { view } = board({ ...s, working })
    const c = view.cards[0]
    assert.equal(c.items[0].askQuestion, q)
    for (const cached of [false, true]) {
      if (cached) c.autoBrief = { day: today(), bg: '测试背景', done: '', ask: '错误的发布提问' }
      assert.equal(decisionText(c), q)
      for (const page of [renderRail(view), render(view), drawer(view, c)]) {
        assert(page.includes('ask-line') && page.includes('>' + q + '</div>'))
        assert(!page.includes('错误的发布提问') && !page.includes('**') && !page.includes('次问'))
      }
      if (working) assert(renderRail(view).includes('含待拍板'))
    }
  }
})
test('only absent decisions can fall back to gist or text, never to title or generated guesses', () => {
  for (const [q, expected] of [
    [{ gist: '**简问**', text: '说明' }, '简问'],
    [{ decisions: [], text: '请选渠道' }, '请选渠道'],
    [{ decisions: [{ question: '  ' }], gist: '无效候补' }, ''],
    [{ decisions: [{ question: 'https://example.test' }] }, ''],
    [{ decisions: [{ question: '？？' }] }, ''],
    [undefined, ''],
  ] as [Record<string, unknown> | undefined, string][]) {
    const { view } = board(ballot(q))
    const c = view.cards[0]
    c.autoBrief = { day: today(), bg: '主题', done: '', ask: '凭空猜测' }
    assert.equal(decisionText(c), expected)
    assert.equal(renderRail(view).includes('ask-line'), !!expected)
    assert(!drawer(view, c).includes('凭空猜测'))
  }
})
test('multi-item drawer follows the requested number during loading and after the reply', () => {
  const a = { ...item('needs_you', 30), askQuestion: '选择计划甲？' }
  const b = { ...item('needs_you', 31), askQuestion: '选择计划乙？' }
  const { view } = board(card({ items: [a, b, item('waiting', 32)] }))
  const c = view.cards[0]
  assert.equal(decisionText(c), a.askQuestion)
  const d = {
    number: 31,
    status: 'needs_you',
    events: [],
    questions: [],
    context: '',
    title: '第二项',
  }
  for (const page of [drawer(view, c, undefined, '', 31), drawer(view, c, d)]) {
    assert(page.includes(b.askQuestion) && !page.includes(a.askQuestion))
  }
  assert(!drawer(view, c, undefined, '', 32).includes('ask-line'))
  c.items[0].askQuestion = ''
  assert.equal(decisionText(c), b.askQuestion)
  assert.equal(decisionText(c, 30), '')
})
test('waiting item ignores stale API questions and previous model ask, normal replies still show asks', () => {
  const s = ballot({ decisions: [{ question: '已解决的旧问' }], eventId: 'old' }, 'waiting')
  assert.equal(s.items[0].askQuestion, '')
  const { local, view } = board(s)
  local.cards[s.key].autoBrief = { day: today(), bg: '背景', done: '', ask: '无依据的旧问' }
  const c = project(s, local, [], 7, now)
  assert(!drawer(view, c).includes('ask-line'))
  assert.equal(decisionText(c), '')
  local.cards[s.key].autoBriefWatermark = watermark(view.cards[0])
  assert.equal(decisionText(project({ ...s, items: [] }, local, [], 7, now)), '')
  const reply = board(card()).view.cards[0]
  reply.autoBrief = { day: today(), bg: '主题', done: '', ask: '请核对版本' }
  assert.equal(decisionText(reply), '请核对版本')
})
test('status suffixes are rejected before and after truncation, valid topics and manual titles survive', () => {
  for (const suffix of [
    '压测中',
    '进行中',
    '处理中',
    '等待中',
    '（执行中）',
    '正在修复中…',
    '待您确认',
  ]) {
    const label = '性能优化方案' + suffix
    assert(!parseResult(result(label)))
    assert.equal(topicTitle(label), '性能优化方案')
  }
  assert(!parseResult(result('跨地域应用系统资源管理平台部署压测中')))
  for (const label of [
    '平台研发中心设计',
    '分布式测试中间件',
    '任务处理中心',
    '调研中的样本偏差',
    '汉字排版居中',
  ]) {
    assert.equal(topicTitle(label), label)
    assert.equal(parseResult(result(label))?.title, label)
  }
  const s = ballot({ gist: '实际问题' })
  const { local } = board(s)
  const p = local.cards[s.key]
  p.autoTitle = '服务性能压测中'
  assert.equal(project(s, local, [], 7, now).label, '服务性能')
  p.manualAlias = '人工标题测试中'
  assert.equal(project(s, local, [], 7, now).label, p.manualAlias)
})
test('current question is scrubbed and bounded in all inputs, never serialized in watermark', () => {
  const q = '**内存分配方式？** @private https://example.org /home/private 密码 abcde'
  const s = ballot({ decisions: [{ question: q }] })
  const c = board(s).view.cards[0]
  assert.equal(c.items[0].askQuestion, '内存分配方式？')
  assert.equal(modelInput([], c).items[0].askQuestion, '内存分配方式？')
  c.items[0].askQuestion = q
  assert.equal(modelInput([], c).items[0].askQuestion, '内存分配方式？')
  assert(!JSON.stringify(watermark(c)).includes('内存分配方式'))
  assert.equal(
    ballot({ decisions: [{ question: '长'.repeat(100) }] }).items[0].askQuestion?.length,
    80,
  )
})
test('running to decision, changed question and event each invalidate once, polling does not', () => {
  const c = board({ ...ballot({ eventId: 'e1', gist: '问句甲' }), working: true }).view.cards[0]
  const p = {
    manualAlias: '锁定',
    autoBrief: { day: today(), bg: '资料', ask: '', done: '' },
    autoBriefWatermark: watermark(c),
  }
  assert(!due({ ...c, activity: now + 1 }, p))
  assert(due({ ...c, status: 'decision', working: false }, p))
  assert(due({ ...c, items: [{ ...c.items[0], event: 'e2' }] }, p))
  assert(due({ ...c, items: [{ ...c.items[0], askQuestion: '问句乙' }] }, p))
})
test('late generation cannot replace a new question or reintroduce a resolved one', async () => {
  const { api, state } = host()
  const s = { ...ballot({ eventId: 'e1', gist: '旧问题' }), dialogue: [line('正文')] }
  let release!: (x: string) => void,
    calls = 0
  const svc = service(
    api,
    async () => dataOf(s),
    publicCli,
    undefined,
    async () => {
      if (++calls === 1) return new Promise<string>((r) => (release = r))
      return JSON.stringify({ title: '平台分配机制评估', bg: '新背景', done: '', ask: '过期猜测' })
    },
  )
  const first = await svc.refresh()
  assert.equal(decisionText(first.cards[0]), '旧问题')
  await until(() => !!release)
  await svc.handle({ op: 'alias', key: s.key, value: '人工锁定' })
  s.items = [{ ...s.items[0], event: 'e2', askQuestion: '新问题' }]
  assert.equal(decisionText((await svc.refresh()).cards[0]), '新问题')
  release(result('旧主题不可写回', '旧结果'))
  await until(() => state['kanban.v1'].cards[s.key].autoBrief?.bg === '新背景')
  assert.equal(state['kanban.v1'].cards[s.key].autoBrief.ask, '')
  s.items = []
  const after = await svc.refresh()
  assert.equal(decisionText(after.cards[0]), '')
  await until(() => calls === 3)
  await wait(5)
  const c = ((await svc.handle({ op: 'snapshot' })) as View).cards[0]
  assert.equal(c.label, '人工锁定')
  assert.equal(decisionText(c), '')
  assert(!JSON.stringify(state).includes('新问题'))
  svc.dispose()
})

test('a CJK unit ratio and closing punctuation survive without exposing adjacent real paths', () => {
  const q = '指标（次/日%）+ 样本，是否保留？'
  const c = board(ballot({ decisions: [{ question: q }] })).view.cards[0]
  assert.equal(decisionText(c), q)
  assert.equal(modelInput([], c).items[0].askQuestion, q)
  for (const raw of [
    '项目/home/private/a',
    '路径/内部/秘密',
    '路径/日%/private',
    '目录 ~/private/path',
  ]) {
    assert(!summaryText(raw).includes('private'))
    assert(!summaryText(raw).includes('秘密'))
  }
})
