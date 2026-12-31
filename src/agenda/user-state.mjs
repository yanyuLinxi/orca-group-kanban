import { readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { timeText } from './agenda.mjs'
import { hashTaskSnapshot, stableHash } from './lifecycle.mjs'

export { hashTaskSnapshot, stableHash }
export const defaultStatePath = new URL('./user-state.json', import.meta.url)

export function emptyUserState() {
  return { version: 1, updatedAt: '', items: {}, calendarEdits: {} }
}

/** @param {URL|string} [fileUrlOrPath] */
export async function readUserState(fileUrlOrPath = defaultStatePath) {
  try {
    const raw = await readFile(fileUrlOrPath, 'utf8')
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return emptyUserState()
    return {
      version: 1,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
      items: parsed.items && typeof parsed.items === 'object' ? parsed.items : {},
      calendarEdits:
        parsed.calendarEdits && typeof parsed.calendarEdits === 'object'
          ? parsed.calendarEdits
          : {},
    }
  } catch (err) {
    if (err?.code === 'ENOENT') return emptyUserState()
    return emptyUserState()
  }
}

export async function writeUserState(state, fileUrlOrPath = defaultStatePath) {
  const normalized = {
    version: 1,
    updatedAt: new Date().toISOString(),
    items: state?.items && typeof state.items === 'object' ? state.items : {},
    calendarEdits:
      state?.calendarEdits && typeof state.calendarEdits === 'object' ? state.calendarEdits : {},
  }
  const serialized = JSON.stringify(normalized, null, 2) + '\n'
  JSON.parse(serialized)
  const targetPath = fileUrlOrPath instanceof URL ? fileUrlOrPath.pathname : String(fileUrlOrPath)
  const tmpPath = join(dirname(targetPath), `.user-state.json.tmp.${process.pid}.${Date.now()}`)
  try {
    await writeFile(tmpPath, serialized, 'utf8')
    await rename(tmpPath, targetPath)
  } catch (err) {
    await unlink(tmpPath).catch(() => {})
    throw err
  }
  return normalized
}

/**
 * Detect when agenda.json was rewritten by patrol/assistant after a user dispatch.
 * Returns a shallow-cloned userState where rewritten items automatically return to normal view
 * without needing a separate "rewriting" state.
 */
export function reconcileUserState(userState, allTasks) {
  if (!userState?.items) return emptyUserState()
  const taskMap = new Map((allTasks ?? []).map((t) => [t.id, t]))
  const nextItems = {}
  for (const [id, entry] of Object.entries(userState.items)) {
    if (!entry || typeof entry !== 'object') continue
    const task = taskMap.get(id)
    if (
      task &&
      entry.stage === 'in_progress' &&
      entry.dispatched?.itemHashAtSend &&
      hashTaskSnapshot(task) !== entry.dispatched.itemHashAtSend
    ) {
      const { dispatched, ...rest } = entry
      nextItems[id] = {
        ...rest,
        stage: 'open',
        rewrittenAt: Date.now(),
      }
    } else {
      nextItems[id] = entry
    }
  }
  return {
    ...userState,
    items: nextItems,
  }
}

/**
 * Apply local calendar drag/resize/resolve edits from user-state.json onto expanded days.
 * Keeps original fields in `originalTime` so user can always reset.
 */
export function applyCalendarEdits(days, calendarEdits = {}) {
  if (!calendarEdits || !Object.keys(calendarEdits).length) return days
  const cloned = days.map((d) => ({ ...d, meetings: [] }))
  const byDate = new Map(cloned.map((d) => [d.date, d]))

  for (const day of days) {
    for (const meeting of day.meetings) {
      const editKey = `${meeting.date}/${meeting.id}`
      const edit = calendarEdits[editKey] || calendarEdits[meeting.id]
      if (!edit) {
        byDate.get(day.date)?.meetings.push(meeting)
        continue
      }
      if (edit.cancelled) continue
      if (edit.date && !byDate.has(edit.date)) continue
      const targetDate = edit.date || meeting.date
      const updated = {
        ...meeting,
        date: targetDate,
        timeStatus: edit.timeStatus || 'fixed',
        localEdited: true,
        editKey,
        originalDate: meeting.date,
        ...(meeting.start != null ? { originalStart: meeting.start } : {}),
        ...(meeting.end != null ? { originalEnd: meeting.end } : {}),
      }
      // Tentative and all-day meetings can have no times. Orca rejects explicit undefined.
      for (const key of ['start', 'end', 'minutes']) {
        if (edit[key] != null) updated[key] = edit[key]
      }
      updated.timeText = timeText(updated)
      byDate.get(targetDate)?.meetings.push(updated)
    }
  }

  for (const d of cloned) {
    d.meetings.sort((a, b) => {
      const ka = a.timeStatus === 'allDay' ? '' : (a.start ?? '99:99')
      const kb = b.timeStatus === 'allDay' ? '' : (b.start ?? '99:99')
      return ka.localeCompare(kb)
    })
  }
  return cloned
}
