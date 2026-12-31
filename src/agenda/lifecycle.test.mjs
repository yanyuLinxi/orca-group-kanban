import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'
import { buildCalendarEvents, buildLifecycleBuckets, extractDdl } from './lifecycle.mjs'
import {
  applyCalendarEdits,
  hashTaskSnapshot,
  readUserState,
  reconcileUserState,
  writeUserState,
} from './user-state.mjs'
import { createService } from './service.mjs'

const TODAY = '2026-12-28'
const TOMORROW = '2026-12-29'

test('extractDdl distinguishes explicit DDL, urgent DDL, inline date anchor, watchDdl and no-DDL', () => {
  assert.deepEqual(
    extractDdl({ id: '1', date: TODAY, title: 'a', detail: '', dueText: '下午会前' }),
    {
      hasDdl: true,
      urgent: true,
      label: '有 DDL · 下午会前',
      rawText: '下午会前',
    },
  )
  assert.deepEqual(
    extractDdl({ id: '2', date: TODAY, title: 'b', detail: '', dueText: '近期跟进' }),
    {
      hasDdl: false,
      urgent: false,
      label: '无明确 DDL',
      rawText: '',
    },
  )
  assert.equal(
    extractDdl({ id: '3', date: TODAY, title: '报价', detail: '', action: '周三前定稿硬件报价' })
      .label,
    '有 DDL · 周三前',
  )
  assert.equal(
    extractDdl({ id: '4', date: TODAY, title: '样例', detail: '' }, { watchDdl: '明天中午前' })
      .urgent,
    true,
  )
  assert.equal(
    extractDdl({ id: '5', date: TODAY, title: '跟进', detail: '' }, { watchDdl: '无硬 DDL' })
      .hasDdl,
    false,
  )
})

test('3-state lifecycle classifies open/in_progress/observing/closed with DDL-first sorting and safe legacy fallback', () => {
  const tasks = [
    { id: 'legacy', date: TODAY, title: '无扩展字段旧任务', detail: '很长一段原始详情背景' },
    {
      id: 'proj-noddl',
      date: TODAY,
      title: '数据整理',
      detail: '',
      category: 'project',
      ownerType: 'shared',
      dueText: '近期推进',
    },
    {
      id: 'proj-ddl',
      date: TODAY,
      title: '示例报告',
      detail: '',
      category: 'project',
      ownerType: 'mine',
      dueText: '今天',
      priority: 'medium',
    },
    {
      id: 'dec-1',
      date: TODAY,
      title: '样例送审',
      detail: '',
      category: 'decision',
      ownerType: 'decision',
      dueText: '今天',
      priority: 'high',
      choices: [{ id: 'w', label: '方案甲', recommended: true }],
    },
    {
      id: 'other-1',
      date: TODAY,
      title: '协作模式',
      detail: '',
      category: 'coordination',
      ownerType: 'others',
      ownerLabel: '协作方主责',
      dueText: '待他人敲定',
    },
    {
      id: 'other-ddl',
      date: TODAY,
      title: '示例排期',
      detail: '',
      category: 'coordination',
      ownerType: 'shared',
      ownerLabel: '负责同事',
      dueText: '周二给节点',
    },
    { id: 'done-1', date: TODAY, title: '已完成项', detail: '' },
    { id: 'del-1', date: TODAY, title: '删掉项', detail: '' },
  ]

  const userState = {
    version: 1,
    updatedAt: '',
    items: {
      'dec-1': {
        stage: 'in_progress',
        selectedChoice: '方案甲',
        dispatched: {
          targetType: 'bot',
          targetName: '任务管家',
          subject: '[议程:dec-1] 样例送审',
          prompt: '方案甲',
          sentAt: 1000,
        },
      },
      'done-1': { stage: 'done' },
      'del-1': { stage: 'dismissed' },
    },
    calendarEdits: {},
  }
  const liveProgress = {
    'dec-1': {
      state: 'settled',
      lastSaid: '已按方案甲准备好送审材料',
      chatId: 'c-1',
      botName: '任务管家',
    },
  }

  const buckets = buildLifecycleBuckets(tasks, userState, liveProgress)
  assert.equal(buckets.inProgress.length, 1)
  assert.equal(buckets.inProgress[0].progress?.lastSaid, '已按方案甲准备好送审材料')
  assert.equal(buckets.closed.length, 2)

  const projGroup = buckets.openGroups.find((g) => g.id === 'project')
  assert.deepEqual(
    projGroup.items.map((i) => i.id),
    ['proj-ddl', 'legacy', 'proj-noddl'],
  )
  assert.deepEqual(
    buckets.observing.map((i) => i.id),
    ['other-ddl', 'other-1'],
  )
})

test('reconcileUserState auto-clears in_progress when patrol rewrites agenda.json task', () => {
  const original = {
    id: 't1',
    date: TODAY,
    title: '原题',
    detail: '旧内容',
    category: 'project',
    ownerType: 'mine',
  }
  const rewritten = { ...original, ownerType: 'others', ownerLabel: '同事甲主责' }
  const userState = {
    version: 1,
    updatedAt: '',
    items: {
      t1: {
        stage: 'in_progress',
        dispatched: {
          targetType: 'bot',
          targetName: '任务管家',
          subject: '[议程:t1] 原题',
          prompt: '重写：改为同事甲主责',
          sentAt: 1000,
          itemHashAtSend: hashTaskSnapshot(original),
        },
      },
    },
    calendarEdits: {},
  }

  assert.equal(reconcileUserState(userState, [original]).items.t1.stage, 'in_progress')
  const reconciled = reconcileUserState(userState, [rewritten])
  assert.equal(reconciled.items.t1.stage, 'open')
  assert.ok(reconciled.items.t1.rewrittenAt > 0)
})

test('buildCalendarEvents and applyCalendarEdits support drag-move across days, resize, tentative and cancel', () => {
  const days = [
    {
      date: TODAY,
      weekday: '周一',
      meetings: [
        {
          id: 'weekly',
          date: TODAY,
          title: '周会',
          source: '群通知',
          timeStatus: 'fixed',
          start: '09:10',
          timeText: '',
          conflicts: ['专项'],
          overlaps: [],
        },
        {
          id: 'report',
          date: TODAY,
          title: '向团队汇报',
          source: '临时',
          timeStatus: 'tentative',
          period: '下午（拟）',
          timeText: '',
          conflicts: [],
          overlaps: [],
        },
        {
          id: 'plan',
          date: TODAY,
          title: '周计划会',
          source: '正式制度',
          timeStatus: 'window',
          start: '09:00',
          end: '12:00',
          minutes: 30,
          timeText: '',
          conflicts: [],
          overlaps: [],
        },
      ],
    },
    { date: TOMORROW, weekday: '周二', meetings: [] },
  ]

  const baseEvents = buildCalendarEvents(days, TODAY, '14:20')
  assert.equal(baseEvents.find((e) => e.id === `${TODAY}/report`)?.allDay, true)
  assert.ok(
    baseEvents.find((e) => e.id === `${TODAY}/weekly`)?.classNames.includes('ag-ev-conflict-past'),
  )
  assert.ok(
    baseEvents.find((e) => e.id === `${TODAY}/plan`)?.classNames.includes('ag-ev-window-past'),
  )

  const edited = applyCalendarEdits(days, {
    [`${TODAY}/report`]: {
      date: TODAY,
      start: '15:00',
      end: '16:00',
      minutes: 60,
      timeStatus: 'fixed',
    },
    [`${TODAY}/weekly`]: {
      date: TOMORROW,
      start: '10:00',
      end: '11:00',
      minutes: 60,
      timeStatus: 'fixed',
    },
  })
  assert.equal(edited[0].meetings.find((m) => m.id === 'report')?.start, '15:00')
  assert.equal(edited[1].meetings.find((m) => m.id === 'weekly')?.start, '10:00')
  const editedEvents = buildCalendarEvents(edited, TODAY, '14:20')
  assert.equal(editedEvents.find((e) => e.id === `${TODAY}/report`)?.allDay, false)
  assert.ok(
    editedEvents.find((e) => e.id === `${TODAY}/report`)?.classNames.includes('ag-ev-edited'),
  )
})

test('worker dispatch (bot + group), live progress tracking, state persistence and calendar edits work end-to-end', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agenda-state-test-'))
  const statePath = join(dir, 'user-state.json')
  try {
    const orcaCalls = []
    let clipboardText = ''
    const service = createService(
      async (args) => {
        if (args[0] === 'calendar') return { data: { items: [] } }
        return { data: { document: { revision_id: 42 } } }
      },
      async () => ({
        timezone: 'Asia/Shanghai',
        recurringRules: [],
        oneOffMeetings: [
          {
            id: 'report',
            date: TODAY,
            title: '向团队汇报',
            source: '临时',
            timeStatus: 'tentative',
            period: '下午（拟）',
          },
        ],
        tasks: [
          {
            id: 'sample-review',
            date: TODAY,
            title: '样例送审',
            detail: '选渠道',
            category: 'decision',
            ownerType: 'decision',
            priority: 'high',
            dueText: '今天',
          },
        ],
        tasksAsOf: TODAY,
        policy: {
          title: '制度',
          revision: 42,
          url: 'https://example.feishu.cn/docx/abc',
          planUrl: '',
          updated: TODAY,
          draftTitle: '',
          draftDate: TODAY,
          draftUrl: '',
          cadence: '',
          bimonthly: [],
          mondayNotes: [],
        },
      }),
      {
        statePath,
        enableOrcaLive: true,
        copyToClipboard: async (txt) => {
          clipboardText = txt
          return true
        },
        runOrca: async (args) => {
          orcaCalls.push(args)
          if (args[0] === 'terminal' && args[1] === 'create')
            return { ok: true, result: { terminal: { handle: 'term_example' } } }
          if (args[0] === 'bot' && args[1] === 'list') {
            return {
              ok: true,
              result: {
                bots: [
                  { name: '任务管家', specialty: '统筹' },
                  { name: '总管家', specialty: '协调' },
                ],
              },
            }
          }
          if (args[0] === 'bot' && args[1] === 'chats' && args[2] === 'open') {
            return { ok: true }
          }
          if (args[0] === 'bot' && args[1] === 'chats') {
            return {
              ok: true,
              result: {
                chats: [
                  { id: 'bot-group-member-1', title: '示例 事项', closed: false },
                  {
                    id: 'chat-new-1',
                    title: '[议程:sample-review] 样例送审',
                    lastTurn: { state: 'settled', at: 2000 },
                    lastSaid: '已准备方案甲送审清单',
                  },
                ],
              },
            }
          }
          if (args[0] === 'orchestration' && args[1] === 'send') {
            return { ok: true, result: { messageId: 'msg_test_1', chatId: 'chat-new-1' } }
          }
          return { ok: true }
        },
      },
    )

    const botRes = await service.dispatch({
      itemId: 'sample-review',
      itemKind: 'task',
      title: '样例送审',
      contextText: '背景',
      selectedChoice: '选择方案甲',
      note: '请发给团队前先整理预览',
      targetType: 'bot',
      targetName: '任务管家',
    })
    assert.equal(botRes.mode, 'dispatched')
    assert.equal(botRes.messageId, 'msg_test_1')
    const persisted = await readUserState(statePath)
    assert.equal(persisted.items['sample-review'].stage, 'in_progress')

    const agenda = await service({ now: Date.parse('2026-12-28T06:00:00Z') })
    assert.equal(agenda.liveProgress['sample-review']?.state, 'settled')
    assert.equal(agenda.liveProgress['sample-review']?.lastSaid, '已准备方案甲送审清单')

    const grpRes = await service.dispatch({
      itemId: 'sample-review',
      itemKind: 'task',
      title: '样例送审',
      contextText: '背景',
      selectedChoice: '选择方案甲',
      note: '同步一下进度',
      targetType: 'group',
      targetName: '示例 事项',
      chatId: 'bot-group-member-1',
    })
    assert.equal(grpRes.mode, 'opened_group')
    assert.equal(grpRes.opened, true)
    assert.match(clipboardText, /选择方案甲/)

    const obsRes = await service.setItemState({
      itemId: 'sample-review',
      stage: 'observing',
      watchDdl: '明天中午前',
    })
    assert.equal(obsRes.userState.items['sample-review'].stage, 'observing')
    await service.setItemState({ itemId: 'sample-review', restore: obsRes.previous })
    assert.equal((await readUserState(statePath)).items['sample-review'].stage, 'in_progress')

    await service.updateMeetingTime({
      editKey: `${TODAY}/report`,
      date: TODAY,
      start: '15:00',
      end: '16:00',
      minutes: 60,
      timeStatus: 'fixed',
    })
    const afterEdit = await service({ now: Date.parse('2026-12-28T06:00:00Z') })
    assert.equal(afterEdit.days[0].meetings[0].start, '15:00')
    await service.clearMeetingEdit({ editKey: `${TODAY}/report` })
    const afterClear = await service({ now: Date.parse('2026-12-28T06:00:00Z') })
    assert.equal(afterClear.days[0].meetings[0].timeStatus, 'tentative')

    await writeUserState({ version: 1, items: {}, calendarEdits: {} }, statePath)
    assert.deepEqual((await readUserState(statePath)).items, {})
    assert.ok(orcaCalls.some((c) => c[0] === 'orchestration' && c[1] === 'send'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
