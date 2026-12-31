import { readFile, lstat, writeFile, rename, unlink } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'

export const source = fileURLToPath(
  new URL('../../../orca-meeting-agenda/agenda.json', import.meta.url),
)

export async function loadFile(file) {
  const data = JSON.parse(await readFile(file, 'utf8'))
  if (
    data.timezone !== 'Asia/Shanghai' ||
    !['tasks', 'recurringRules', 'oneOffMeetings'].every((k) => Array.isArray(data[k])) ||
    !data.policy?.revision ||
    !/^https:\/\/[a-z0-9-]+\.feishu\.cn\/docx\/[a-z0-9]+$/i.test(data.policy.url)
  )
    throw Error('请检查议程结构与制度来源')
  return data
}
async function version(file) {
  const st = await lstat(file, { bigint: true })
  if (!st.isFile()) throw Error('议程须为普通文件')
  return [st.dev, st.ino, st.size, st.mtimeNs, st.ctimeNs].join(':')
}
export function span({ date, start, end }) {
  const valid = (t) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t)
  if (
    !/^\d{4}-\d\d-\d\d$/.test(date) ||
    new Date(date).toISOString().slice(0, 10) !== date ||
    !valid(start) ||
    (!valid(end) && end !== '24:00') ||
    end <= start
  )
    throw Error('时间须在同一天内')
  const min = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3))
  return { date, start, end, minutes: min(end) - min(start), timeStatus: 'fixed' }
}
// Re-apply only the intended mutation to a fresh document after an external replace.
/** @param {any} input @param {string} [file] @param {(attempt:number)=>Promise<void>} [beforeCommit] */
export async function schedule(input, file = source, beforeCommit = async () => {}) {
  const timing = span(input)
  const key = input.taskKey
  const id = key ? 'block-' + encodeURIComponent(key) : 'meeting-' + randomUUID()
  for (let attempt = 0; attempt < 4; attempt++) {
    const seen = await version(file)
    const data = await loadFile(file)
    const task = key?.startsWith('t:')
      ? data.tasks.find((t) => String(t?.id) === key.slice(2))
      : null
    if (key?.startsWith('t:') && (!task || task.cancelled === true || task.completed === true))
      throw Error('待办已变化，请刷新')
    const title = String(
      input.titleOverride || task?.title || task?.action || input.title || '',
    ).trim()
    if (!title || title.length > 500) throw Error('请填写有效标题')
    const prev = data.oneOffMeetings.find((m) => m.id === id)
    if (prev && prev.source !== '待办排期') throw Error('时间块标识冲突')
    const meeting = { ...prev, id, title, source: key ? '待办排期' : '手动新建', ...timing }
    if (prev) Object.assign(prev, meeting)
    else data.oneOffMeetings.push(meeting)
    const tmp = file + '.tmp-' + randomUUID()
    try {
      const json = JSON.stringify(data, null, 2) + '\n'
      JSON.parse(json)
      await writeFile(tmp, json, { mode: 0o600, flag: 'wx', flush: true })
      await beforeCommit(attempt)
      if ((await version(file)) !== seen) continue
      await rename(tmp, file)
      return meeting
    } finally {
      await unlink(tmp).catch(() => {})
    }
  }
  throw Error('议程持续变动，请稍后重试')
}
