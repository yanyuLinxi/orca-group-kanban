import type { OrcaWorkerApi } from 'orca/worker'
import { join, dirname } from 'node:path'
import { createService, readAgenda } from './service.mjs'
import { readUserState } from './user-state.mjs'
import { source, schedule } from './file.mjs'
import { registerJsonHandlers } from './transport.mjs'
import { initial, projectPlan, editPlan, type Plan } from './plan'
import type { View } from '../model'

const STORE = 'kanban.v1.agenda'
type State = { plan: Plan; user: Awaited<ReturnType<typeof readUserState>> }
export function connectAgenda(
  api: OrcaWorkerApi,
  board: () => View,
  file = source,
  load = readAgenda,
) {
  let queue = Promise.resolve(),
    disposed = false
  let working: State
  let previous = ''
  const service = createService(undefined, load, {
    readState: async () => structuredClone(working.user),
    saveState: async (user: State['user']) => (working.user = user),
  })
  async function read() {
    const stored = (await api.storage.get(STORE)) as unknown as State | null
    working = structuredClone(
      stored || {
        plan: initial(),
        user: await readUserState(join(dirname(file), 'user-state.json')),
      },
    )
    previous = JSON.stringify(stored)
  }
  async function save(notify: boolean) {
    const json = JSON.stringify(working)
    if (json === previous) return
    if (disposed) throw Error('插件已关闭')
    await api.storage.set(STORE, JSON.parse(json))
    if (notify) api.panels.post('plan.changed', {})
  }
  function serial<T>(fn: () => Promise<T>) {
    const run = queue.then(async () => {
      if (disposed) throw Error()
      await read()
      return fn()
    })
    queue = run.then(
      () => {},
      () => {},
    )
    return run
  }
  const handlers = registerJsonHandlers(api.panels)
  const snap = async (anchor?: string) => {
    const data = await service.localSnapshot({ days: 14, anchor })
    working.user = data.userState
    const model = projectPlan(
      working.plan,
      data.today,
      data.allTasks,
      board().cards,
      data.userState.items,
    )
    return { model, data }
  }
  const handle = (key: string, fn: (a: any, signal: AbortSignal) => Promise<unknown>) =>
    handlers(key, (input: any, ctx: any) => {
      const { surface, contributionId } = ctx.panel
      if (
        !(
          (surface === 'panel' && contributionId === 'rail') ||
          (surface === 'editor' && contributionId === 'kanban')
        ) ||
        ctx.signal.aborted
      )
        throw Error('无效来源')
      return fn(input, ctx.signal)
    })
  handle('plan.view', (a) =>
    serial(async () => {
      const { model, data } = await snap(a.anchor)
      await save(false)
      return {
        ...data,
        rows: model.rows,
        tasksIndex: Array.from(model.all.values()).filter((x) => x.key.startsWith('t:')),
        tabs: working.plan.tabs,
        options: model.options,
      }
    }),
  )
  handle('plan.edit', (a, signal) =>
    serial(async () => {
      if (signal.aborted) throw Error()
      if (
        a.op === 'tab' &&
        ['rail', 'wide'].includes(a.key) &&
        ['chat', 'agenda'].includes(a.value)
      ) {
        working.plan.tabs[a.key] = a.value
      } else {
        const { model, data } = await snap()
        if (a.day !== data.today) throw Error('已跨日，请刷新')
        if (a.op === 'create' || a.op === 'drop') {
          const row = a.op === 'drop' ? model.all.get(a.key) : undefined
          if (a.op === 'drop' && !row) throw Error('待办已变化')
          const meeting = await schedule(
            {
              date: a.date,
              start: a.start,
              end: a.end,
              title: row?.title || a.title,
              taskKey: row?.key,
            },
            file,
          )
          for (const key of Object.keys(working.user.calendarEdits))
            if (key.endsWith('/' + meeting.id)) delete working.user.calendarEdits[key]
          api.panels.post('plan.changed', {})
        } else editPlan(working.plan, model, a, working.user.items)
      }
      await save(a.op !== 'tab')
      if (a.op === 'tab') api.panels.post('plan.tab', { key: a.key, value: a.value })
      return { ok: true }
    }),
  )
  // Slow CLI reads never hold the mutation queue. Only source data is returned.
  handle('agenda.remote', async (a, signal) => {
    const state = await serial(async () => structuredClone(working.user))
    const remote = createService(undefined, load, { readState: async () => state })
    const result = await remote({ days: 14, anchor: a.anchor, force: !!a.force, signal })
    const { calendar, document, targets, liveProgress, remoteEvents } = result
    return { calendar, document, targets, liveProgress, remoteEvents }
  })
  for (const op of [
    'dispatch',
    'setItemState',
    'updateMeetingTime',
    'clearMeetingEdit',
    'openChat',
  ] as const) {
    handle('agenda.' + op, (a, signal) =>
      serial(async () => {
        if (signal.aborted) throw Error()
        const result = await service[op](a, signal)
        if (op === 'setItemState' && ('stage' in a || 'restore' in a)) {
          const key = 't:' + a.itemId
          delete working.plan.checked[key]
          if (working.user.items[a.itemId]?.stage === 'done') {
            const { model } = await snap()
            const row = model.all.get(key)
            if (row) working.plan.checked[key] = { ...row, done: true }
          }
        }
        await save(true)
        return result
      }),
    )
  }
  return () => {
    disposed = true
  }
}
