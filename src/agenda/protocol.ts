import type { Plan, Row, Topic } from './plan'

export type Rule = {
  id: string
  title: string
  source: string
  timeStatus: 'window' | 'draft' | 'fixed' | 'tentative' | 'allDay'
  start?: string
  end?: string
  minutes?: number
  prepMinutes?: number
  cancelled?: boolean
  completed?: boolean
  period?: string
  weekdays?: number[]
  owner?: string
  origin?: string
  note?: string
  prepare?: string[]
  agenda?: string[]
  output?: string
  links?: ('policy' | 'plan' | 'draft')[]
}
export type Meeting = Rule & {
  date: string
  timeText: string
  calendar?: boolean
  url?: string
  conflicts: string[]
  overlaps: string[]
  localEdited?: boolean
  editKey?: string
  originalDate?: string
  originalStart?: string
  originalEnd?: string
}
export type Policy = {
  title: string
  revision: number
  updated: string
  url: string
  planUrl: string
  draftTitle: string
  draftDate: string
  draftUrl: string
  cadence: string
  bimonthly: string[]
  mondayNotes: string[]
}
export type Category = 'decision' | 'communication' | 'project' | 'coordination' | 'personal'
export type OwnerType = 'mine' | 'shared' | 'others' | 'decision'
export type Priority = 'high' | 'medium' | 'low'
export type ItemStage = 'open' | 'in_progress' | 'observing' | 'done' | 'dismissed'

export type TaskChoice = {
  id: string
  label: string
  detail?: string
  recommended?: boolean
  meetingTime?: string
  meetingCancelled?: boolean
}

export type TaskDdl = {
  hasDdl: boolean
  text?: string
  at?: string
}

export type Task = {
  id: string
  date: string
  title: string
  detail: string
  category?: Category
  action?: string
  ownerType?: OwnerType
  ownerLabel?: string
  priority?: Priority
  dueText?: string
  dueTime?: string
  ddl?: TaskDdl
  choices?: TaskChoice[]
  linkedMeetingId?: string
  source?: string
  output?: string
  completed?: boolean
  cancelled?: boolean
}

export type DispatchedRecord = {
  targetType: 'bot' | 'group'
  targetName: string
  chatId?: string
  messageId?: string
  subject: string
  prompt: string
  sentAt: number
  itemHashAtSend?: string
}

export type UserItemState = {
  stage: ItemStage
  selectedChoice?: string
  watchDdl?: string
  watchNote?: string
  dispatched?: DispatchedRecord
  rewrittenAt?: number
  updatedAt?: number
}

export type CalendarEdit = {
  date?: string
  start?: string
  end?: string
  minutes?: number
  timeStatus?: 'fixed' | 'window' | 'tentative' | 'draft' | 'allDay'
  cancelled?: boolean
  updatedAt?: number
}

export type UserState = {
  version: number
  updatedAt: string
  items: Record<string, UserItemState>
  calendarEdits: Record<string, CalendarEdit>
}

export type DispatchTarget = {
  id: string
  type: 'bot' | 'group'
  name: string
  label: string
  chatId?: string
  specialty?: string
}

export type LiveProgress = {
  state: 'open' | 'settled' | 'unknown'
  lastSaid?: string
  lastAt?: number
  chatId?: string
  botName?: string
  title?: string
}

export type Day = { date: string; weekday: string; meetings: Meeting[]; tasks?: Task[] }

export type Agenda = {
  today: string
  days: Day[]
  tasks: Task[]
  allTasks?: Task[]
  tasksAsOf: string
  rules: Rule[]
  policy: Policy
  calendar: { ok: boolean; count?: number; error?: string; warning?: string }
  document: { ok: boolean; error?: string; revision?: string; changed?: boolean }
  userState?: UserState
  targets?: DispatchTarget[]
  liveProgress?: Record<string, LiveProgress>
}

type SnapshotPage = { snapshotId: number; pages: number; chunk: string }
type Slot = { date: string; start: string; end: string }
type Surface = 'rail' | 'wide'
type PlanInput = { day: string } & (
  | { op: 'layout'; key: Surface; field: 'folded' | 'calendarFolded'; value: boolean }
  | { op: 'layout'; key: Surface; field: 'height'; value: number }
  | { op: 'tab'; key: Surface; value: 'agenda' | 'chat' }
  | { op: 'new'; fields: { title: string; due?: string } }
  | { op: 'edit'; key: string; fields: Plan['edits'][string] }
  | { op: 'complete' | 'undo' | 'add' | 'remove' | 'delete' | 'keep' | 'up' | 'down'; key: string }
  | { op: 'move'; key: string; value: string; after: boolean }
  | { op: 'link'; key: string; value: string }
  | { op: 'keepOverdue'; key?: '' }
  | { op: 'revert'; value: string }
  | ({ op: 'create'; title: string } & Slot)
  | ({ op: 'drop'; key: string } & Slot)
)
type PlanView = Agenda &
  Pick<Plan, 'layouts' | 'tabs'> & {
    linkedDates: Record<string, string>
    rows: Row[]
    tasksIndex: Row[]
    inbox: string[]
    options: Topic[]
  }

declare module 'orca' {
  interface PluginRequests {
    'agenda.page': { input: { id: number; index: number }; output: SnapshotPage }
    'plan.view': { input: { anchor?: string }; output: PlanView | SnapshotPage }
    'plan.edit': { input: PlanInput; output: { ok: true; undoId?: string } | SnapshotPage }
    'agenda.remote': {
      input: { anchor?: string; force: boolean }
      output:
        | SnapshotPage
        | (Pick<Agenda, 'calendar' | 'document' | 'targets' | 'liveProgress'> & {
            remoteEvents: Meeting[]
          })
    }
    'agenda.dispatch': {
      input: {
        itemId: string
        itemKind: 'task' | 'meeting'
        title: string
        contextText: string
        selectedChoice?: string
        note?: string
        targetName: string
        itemHash?: string
      } & ({ targetType: 'bot' } | { targetType: 'group'; chatId: string })
      output:
        | SnapshotPage
        | {
            ok: true
            mode: 'dispatched'
            messageId: string
            chatId: string
            userState: UserState
          }
        | {
            ok: true
            mode: 'opened_group'
            clipText: string
            clipboardCopied: boolean
            opened: boolean
            userState: UserState
          }
    }
    'agenda.setItemState': {
      input: {
        itemId: string
        stage?: ItemStage
        selectedChoice?: string
        watchDdl?: string
        watchNote?: string
        restore?: UserItemState | null
      }
      output: SnapshotPage | { ok: boolean; previous: UserItemState | null; userState: UserState }
    }
    'agenda.updateMeetingTime': {
      input: {
        editKey: string
        date?: string
        start?: string
        end?: string
        minutes?: number
        timeStatus?: CalendarEdit['timeStatus']
        cancelled?: boolean
      }
      output: SnapshotPage | { ok: boolean; previous: CalendarEdit | null; userState: UserState }
    }
    'agenda.clearMeetingEdit': {
      input: { editKey: string }
      output: SnapshotPage | { ok: boolean; userState: UserState }
    }
    'agenda.openChat': {
      input: { chatId: string; botName?: string }
      output: SnapshotPage | { ok: boolean }
    }
  }
}
