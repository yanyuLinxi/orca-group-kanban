import type { OrcaWorkerApi } from 'orca/worker'
import { randomUUID } from 'node:crypto'
import { join, dirname } from 'node:path'
import { createService, readAgenda } from './service.mjs'
import { readUserState } from './user-state.mjs'
import { source, schedule } from './file.mjs'
import { registerJsonHandlers } from './transport.mjs'
import { initial, projectPlan, editPlan, layout, type Plan } from './plan'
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
  // One short-lived undo per worker. Reject a stale panel instead of rolling back
  // edits from another window. Calendar changes and navigation are independent.
  const checkpoint = () => {
    const { tabs, layouts, ...plan } = working.plan
    return { plan, items: working.user.items }
  }
  let undo:
    | { id: string; before: ReturnType<typeof checkpoint>; after: string; expires: number }
    | undefined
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
        allTasks: model.tasks,
        tasks: model.tasks.filter((t) => t.date === data.today),
        days: data.days.map((d: { date: string }) => ({
          ...d,
          tasks: model.tasks.filter((t) => t.date === d.date),
        })),
        rows: model.rows,
        inbox: model.inbox,
        layouts: working.plan.layouts,
        tasksIndex: Array.from(model.all.values()).filter((x) => x.key.startsWith('t:')),
        tabs: working.plan.tabs,
        options: model.options,
      }
    }),
  )
  handle('plan.edit', (a, signal) =>
    serial(async () => {
      if (signal.aborted) throw Error()
      let undoId
      if (
        a.op === 'layout' &&
        ['rail', 'wide'].includes(a.key) &&
        ['height', 'folded', 'calendarFolded'].includes(a.field)
      ) {
        const layouts = (working.plan.layouts ??= {})
        layouts[a.key] = layout({ ...layouts[a.key], [a.field]: a.value })
      } else if (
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
              taskKey:
                row && working.plan.manual.some((t) => 't:' + t.id === row.key)
                  ? row.key.slice(2)
                  : row?.key,
              titleOverride: row && working.plan.edits[row.key]?.title,
            },
            file,
          )
          for (const key of Object.keys(working.user.calendarEdits))
            if (key.endsWith('/' + meeting.id)) delete working.user.calendarEdits[key]
          api.panels.post('plan.changed', {})
        } else if (a.op === 'revert') {
          if (
            !undo ||
            undo.id !== a.value ||
            Date.now() > undo.expires ||
            undo.after !== JSON.stringify(checkpoint())
          )
            throw Error('操作已过期或有其他修改，请刷新')
          Object.assign(working.plan, undo.before.plan)
          working.user.items = undo.before.items
          undo = undefined
        } else {
          const before = structuredClone(checkpoint())
          if (a.op === 'new') a = { ...a, key: 't:manual-' + randomUUID() }
          editPlan(working.plan, model, a, working.user.items)
          projectPlan(working.plan, data.today, data.allTasks, board().cards, working.user.items)
          undoId = randomUUID()
          undo = {
            id: undoId,
            before,
            after: JSON.stringify(checkpoint()),
            expires: Date.now() + 30000,
          }
        }
      }
      await save(a.op !== 'tab')
      if (a.op === 'tab') api.panels.post('plan.tab', { key: a.key, value: a.value })
      return { ok: true, undoId }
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
