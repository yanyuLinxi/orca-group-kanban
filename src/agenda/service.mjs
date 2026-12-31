import { homedir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { range, expand, calendarEvents, group } from './agenda.mjs'
import { registerJsonHandlers } from './transport.mjs'
import {
  applyCalendarEdits,
  defaultStatePath,
  hashTaskSnapshot,
  readUserState,
  reconcileUserState,
  stableHash,
  writeUserState,
} from './user-state.mjs'

import { source, loadFile, span } from './file.mjs'
const defaultOrcaBin =
  process.env.ORCA_CLI_COMMAND || '/Applications/Orca.app/Contents/Resources/bin/orca'

const FALLBACK_BOTS = [
  {
    id: 'bot:任务管家',
    type: 'bot',
    name: '任务管家',
    label: '任务管家（日常任务/议程更新 · 直接发去执行）',
  },
  {
    id: 'bot:总管家',
    type: 'bot',
    name: '总管家',
    label: '总管家（统筹协调与跟进 · 直接发去执行）',
  },
  {
    id: 'bot:技术主管',
    type: 'bot',
    name: '技术主管',
    label: '技术主管（技术评估与工程交付 · 直接发去执行）',
  },
  {
    id: 'bot:产品参谋',
    type: 'bot',
    name: '产品参谋',
    label: '产品参谋（产品规划与商业分析 · 直接发去执行）',
  },
  {
    id: 'bot:信息检索',
    type: 'bot',
    name: '信息检索',
    label: '信息检索（外部调研与核验 · 直接发去执行）',
  },
  {
    id: 'bot:知识管家',
    type: 'bot',
    name: '知识管家',
    label: '知识管家（内部资料与纪要检索 · 直接发去执行）',
  },
]

export const readAgenda = () => loadFile(source)

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const isTrue = (value) => value === true || value === 1 || value === 'true'
const taskText = (value) =>
  typeof value === 'string' || Number.isFinite(value) ? String(value) : ''

// Normalize only the in-memory view. In particular, "false" is not completion.
export function activeTasks(rows) {
  return rows
    .filter((t) => isRecord(t) && !isTrue(t.completed) && !isTrue(t.cancelled))
    .map((row) => {
      const task = { ...row }
      for (const key of [
        'id',
        'date',
        'title',
        'detail',
        'action',
        'category',
        'priority',
        'ownerType',
        'ownerLabel',
        'dueText',
        'dueTime',
        'source',
        'output',
        'linkedMeetingId',
      ]) {
        if (key in task) task[key] = taskText(task[key])
      }
      if (!task.id?.trim()) task.id = 'legacy-' + stableHash(JSON.stringify(row))
      if (!task.date) task.date = ''
      for (const flag of ['completed', 'cancelled']) {
        if (flag in task) task[flag] = false
      }
      if (isRecord(task.ddl)) {
        task.ddl = { ...task.ddl, hasDdl: isTrue(task.ddl.hasDdl) }
        for (const key of ['text', 'at']) {
          if (key in task.ddl) task.ddl[key] = taskText(task.ddl[key])
        }
      } else delete task.ddl
      if (Array.isArray(task.choices)) {
        task.choices = task.choices
          .filter((c) => isRecord(c) && typeof c.label === 'string' && c.label.trim())
          .map((c) =>
            Object.fromEntries(
              Object.entries(c).filter(([, v]) => ['string', 'boolean'].includes(typeof v)),
            ),
          )
      } else delete task.choices
      return task
    })
}

function concise(error) {
  return String(error?.message ?? error)
    .replace(/(Bearer\s+|(?:access_token|refresh_token|app_secret)\s*[:=]\s*)\S+/gi, '$1***')
    .slice(0, 320)
}

export function decode(stdout, stderr, code) {
  let payload
  for (const stream of [stdout, stderr]) {
    try {
      payload = JSON.parse(stream)
      break
    } catch {
      /* try the other stream */
    }
  }
  if (
    payload?.error ||
    payload?.ok === false ||
    (payload?.code != null && Number(payload.code) !== 0) ||
    code !== 0
  ) {
    const err = payload?.error ?? payload
    const kind = err?.subtype || err?.code || err?.type || 'exit ' + code
    const message =
      err?.message ||
      err?.msg ||
      (typeof err === 'string' && err) ||
      stderr.trim().split('\n')[0] ||
      '命令失败'
    throw Error(kind + ' · ' + concise(message))
  }
  if (!payload) throw Error('lark-cli 未返回有效 JSON')
  return payload
}

export function runLark(args, timeout, signal) {
  return new Promise((resolve, reject) => {
    const child = spawn('lark-cli', args, { shell: false, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = '',
      err = '',
      settled = false
    const timer = setTimeout(() => stop('lark-cli 超时（' + timeout / 1000 + ' 秒）'), timeout)
    const abort = () => stop('请求已取消')
    const clean = () => {
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
    }
    function stop(reason) {
      if (settled) return
      clean()
      child.kill('SIGKILL')
      reject(Error(reason))
    }
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8')
      stream.on('data', (chunk) => {
        if (settled) return
        if (stream === child.stdout) out += chunk
        else err += chunk
        if (out.length + err.length > 5_000_000) stop('飞书返回内容过大')
      })
    }
    child.once('error', (error) => {
      clean()
      reject(error.code === 'ENOENT' ? Error('ENOENT · Orca 的 PATH 中找不到 lark-cli') : error)
    })
    child.once('close', (code) => {
      if (settled) return
      clean()
      try {
        resolve(decode(out, err, code))
      } catch (error) {
        reject(error)
      }
    })
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) abort()
  })
}

export function runOrca(args, { stdin, timeout = 12000, signal, bin = defaultOrcaBin } = {}) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env }
    delete env.ORCA_SESSION_ID
    delete env.ORCA_BOT_ID
    delete env.ORCA_RUN_ID
    delete env.ORCA_TERMINAL_HANDLE
    const child = spawn(bin, args, {
      shell: false,
      env,
      stdio: [stdin != null ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    })
    let out = '',
      err = '',
      settled = false
    const timer = setTimeout(() => stop('orca 命令超时'), timeout)
    const abort = () => stop('请求已取消')
    const clean = () => {
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
    }
    function stop(reason) {
      if (settled) return
      clean()
      child.kill('SIGKILL')
      reject(Error(reason))
    }
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8')
      stream.on('data', (chunk) => {
        if (settled) return
        if (stream === child.stdout) out += chunk
        else err += chunk
        if (out.length + err.length > 2_000_000) stop('orca 返回过大')
      })
    }
    child.once('error', (error) => {
      clean()
      reject(error)
    })
    child.once('close', (code) => {
      if (settled) return
      clean()
      try {
        const parsed = JSON.parse(out.trim() || '{}')
        if (code !== 0 || parsed?.ok === false) {
          reject(
            Error(concise(parsed?.error?.message || parsed?.error || err || 'orca exit ' + code)),
          )
          return
        }
        resolve(parsed)
      } catch {
        if (code === 0) resolve({ ok: true, raw: out.trim() })
        else reject(Error(concise(err || out || 'orca exit ' + code)))
      }
    })
    if (stdin != null && child.stdin) {
      child.stdin.on('error', () => {}) // A rejected CLI command can close its input early.
      child.stdin.write(stdin, 'utf8')
      child.stdin.end()
    }
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) abort()
  })
}

export function copyToClipboard(text) {
  return new Promise((resolve) => {
    const child = spawn('/usr/bin/pbcopy', [], {
      env: { ...process.env, LC_ALL: 'en_US.UTF-8' },
      shell: false,
      stdio: ['pipe', 'ignore', 'ignore'],
    })
    child.once('error', () => resolve(false))
    child.once('close', (code) => resolve(code === 0))
    child.stdin.on('error', () => resolve(false))
    child.stdin.write(String(text ?? ''), 'utf8')
    child.stdin.end()
  })
}

function validKey(key) {
  return (
    typeof key === 'string' &&
    !!key.trim() &&
    !Object.hasOwn(Object.prototype, key) &&
    !/^\s*-|[\x00-\x1f\x7f]/.test(key) &&
    key !== 'prototype'
  )
}

export function buildDispatchPrompt({ itemId, title, contextText, selectedChoice, note }) {
  const lines = [`来自「会议议程」面板的主人直接指令（条目 ID：${itemId}）`, `事项：${title}`]
  if (selectedChoice) lines.push(`主人已选方案：${selectedChoice}`)
  if (note && note.trim()) lines.push(`主人批注：${note.trim()}`)
  if (contextText && contextText.trim()) lines.push('', '当前背景上下文：', contextText.trim())
  lines.push(
    '',
    '处理说明：',
    `- 若主人批注要求“重写/修改/调整分类/调整DDL/合并”，请按批注直接更新 ${source} 对应条目（保留稳定 id、校验 JSON 后原子替换）并回复改后摘要。`,
    '- 否则请直接基于上述背景与已选方案推进执行，并在本会话回复执行结果或需要主人确认的下一步。',
  )
  return lines.join('\n')
}

export function buildGroupClipText({ title, selectedChoice, note, contextText }) {
  const parts = [`关于「${title}」`]
  if (selectedChoice) parts.push(`倾向/决定：${selectedChoice}`)
  if (note && note.trim()) parts.push(`说明：${note.trim()}`)
  else if (contextText && contextText.trim())
    parts.push(`背景：${contextText.trim().slice(0, 120)}`)
  return parts.join('\n')
}

/** @param {any} run @param {any} load @param {any} options */
export function createService(run = runLark, load = readAgenda, options = {}) {
  const statePath = options.statePath ?? defaultStatePath
  const readState = options.readState ?? (() => readUserState(statePath))
  const saveState = options.saveState ?? ((state) => writeUserState(state, statePath))
  const orcaRunner = options.runOrca ?? runOrca
  const clipboardFn = options.copyToClipboard ?? copyToClipboard
  const enableOrcaLive = options.enableOrcaLive ?? run === runLark

  let documentCache
  let targetsCache

  async function revision(url, force, signal) {
    if (!force && documentCache?.url === url && Date.now() < documentCache.expires)
      return documentCache.value
    const payload = await run(
      ['docs', '+fetch', '--doc', url, '--doc-format', 'markdown', '--scope', 'full'],
      20000,
      signal,
    )
    const data = payload.data ?? payload
    const doc = data.document ?? data
    const value = doc.revision_id ?? doc.revision ?? doc.revisionId ?? data.revision_id
    if (!/^\d+$/.test(String(value))) throw Error('制度文档未返回版本号')
    documentCache = { url, value: String(value), expires: Date.now() + 300000 }
    return String(value)
  }

  async function loadTargets(signal) {
    if (!enableOrcaLive) return FALLBACK_BOTS
    if (targetsCache && Date.now() < targetsCache.expires) return targetsCache.value
    try {
      const [botsRes, chatsRes] = await Promise.allSettled([
        orcaRunner(['bot', 'list', '--json'], { timeout: 5000, signal }),
        orcaRunner(['bot', 'chats', '--bot', '总管家', '--json'], { timeout: 5000, signal }),
      ])
      const list = []
      const preferredOrder = ['任务管家', '总管家', '技术主管', '产品参谋', '信息检索', '知识管家']
      const bots = botsRes.status === 'fulfilled' ? (botsRes.value?.result?.bots ?? []) : []
      if (bots.length) {
        const sortedBots = [...bots].sort((a, b) => {
          const ia = preferredOrder.indexOf(a.name)
          const ib = preferredOrder.indexOf(b.name)
          return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
        })
        for (const b of sortedBots) {
          list.push({
            id: `bot:${b.name}`,
            type: 'bot',
            name: b.name,
            label: `${b.name}（直接发去执行）`,
            specialty: b.specialty || '',
          })
        }
      } else {
        list.push(...FALLBACK_BOTS)
      }

      const chats = chatsRes.status === 'fulfilled' ? (chatsRes.value?.result?.chats ?? []) : []
      const seenTitles = new Set()
      for (const c of chats) {
        if (!c?.id || !c.id.startsWith('bot-group-member-') || c.closed) continue
        const rawTitle = String(c.title || '').trim()
        // Only surface concise human-named group rooms in dropdown
        if (!rawTitle || rawTitle.length > 26 || /^https?:\/\//.test(rawTitle)) continue
        if (seenTitles.has(rawTitle)) continue
        seenTitles.add(rawTitle)
        list.push({
          id: `group:${c.id}`,
          type: 'group',
          name: rawTitle,
          chatId: c.id,
          label: `${rawTitle}（切到该群并带好文案）`,
        })
      }

      targetsCache = { value: list, expires: Date.now() + 60000 }
      return list
    } catch {
      return FALLBACK_BOTS
    }
  }

  async function loadLiveProgress(userState, signal) {
    const result = {}
    if (!enableOrcaLive || !userState?.items) return result
    const byBot = new Map()
    for (const [itemId, entry] of Object.entries(userState.items)) {
      if (entry?.stage !== 'in_progress' || entry.dispatched?.targetType !== 'bot') continue
      const botName = entry.dispatched.targetName
      if (!byBot.has(botName)) byBot.set(botName, [])
      byBot.get(botName).push({ itemId, dispatched: entry.dispatched })
    }
    if (!byBot.size) return result

    await Promise.allSettled(
      [...byBot.entries()].map(async ([botName, entries]) => {
        const res = await orcaRunner(['bot', 'chats', '--bot', botName, '--json'], {
          timeout: 5000,
          signal,
        })
        const chats = res?.result?.chats ?? []
        for (const { itemId, dispatched } of entries) {
          const prefix = `[议程:${itemId}]`
          const matched = chats.find(
            (c) =>
              (dispatched.chatId && c.id === dispatched.chatId) ||
              (c.title && c.title.startsWith(prefix)) ||
              (dispatched.subject && c.title === dispatched.subject),
          )
          if (matched) {
            result[itemId] = {
              state:
                matched.lastTurn?.state === 'open'
                  ? 'open'
                  : matched.lastTurn?.state === 'settled'
                    ? 'settled'
                    : 'unknown',
              lastSaid: matched.lastSaid ? String(matched.lastSaid).trim().slice(0, 220) : '',
              lastAt: matched.lastTurn?.at || matched.lastActivityAt || dispatched.sentAt,
              chatId: matched.id,
              botName,
              title: matched.title,
            }
          }
        }
      }),
    )
    return result
  }

  /** @param {{anchor?:string,days?:number,force?:boolean,signal?:AbortSignal,now?:number}} [input] */
  async function fetchAgenda({
    anchor = undefined,
    days = 7,
    force = false,
    signal,
    now = Date.now(),
  } = {}) {
    const data = await load()
    const { today, dates, start, end } = range(now, days, anchor)
    const rawUserState = await readState()
    const allActiveTasks = activeTasks(data.tasks)
    const userState = reconcileUserState(rawUserState, allActiveTasks)

    const [cal, doc, targets, liveProgress] = await Promise.allSettled([
      run(
        ['calendar', '+agenda', '--start', start, '--end', end, '--format', 'json'],
        15000,
        signal,
      ).then((payload) => calendarEvents(payload, dates)),
      revision(data.policy.url, force, signal),
      loadTargets(signal),
      loadLiveProgress(userState, signal),
    ])

    const originalDates = Object.entries(userState.calendarEdits)
      .filter(([, edit]) => dates.includes(edit.date))
      .map(([k]) => k.split('/')[0])
      .filter((d) => /^\d{4}-\d\d-\d\d$/.test(d))
    const expandedDates = [...new Set([...dates, ...originalDates])]
    const local = expand(data, expandedDates).filter((e) => !e.cancelled && !e.completed)
    const remote = cal.status === 'fulfilled' ? cal.value : null
    const warnings = []
    if (remote?.skipped) warnings.push(remote.skipped + ' 项时间无法解析')
    if (remote?.partial) warnings.push('日历结果未返回全部分页')
    if (remote && remote.events.length > 180) warnings.push('飞书日程仅显示前 180 项，请缩短范围')
    const calendar = remote
      ? { ok: true, count: remote.count, warning: warnings.join('，') }
      : { ok: false, error: concise(cal.reason) }
    const document =
      doc.status === 'fulfilled'
        ? { ok: true, revision: doc.value, changed: doc.value !== String(data.policy.revision) }
        : { ok: false, error: concise(doc.reason) }

    const groupedDays = group(local, remote?.events.slice(0, 180) ?? [], expandedDates)
    const editedDays = applyCalendarEdits(groupedDays, userState.calendarEdits)
      .filter((day) => dates.includes(day.date))
      .map((day) => ({
        ...day,
        tasks: allActiveTasks.filter((t) => t.date === day.date),
      }))

    return {
      today,
      days: editedDays,
      tasks: allActiveTasks.filter((task) => task.date === today),
      allTasks: allActiveTasks,
      tasksAsOf: data.tasksAsOf ?? '',
      rules: data.recurringRules,
      policy: data.policy,
      remoteEvents: remote?.events.slice(0, 180) ?? [],
      calendar,
      document,
      userState,
      targets: targets.status === 'fulfilled' ? targets.value : FALLBACK_BOTS,
      liveProgress: liveProgress.status === 'fulfilled' ? liveProgress.value : {},
    }
  }

  fetchAgenda.dispatch = async function dispatch(input, signal) {
    const {
      itemId,
      title,
      contextText = '',
      selectedChoice = '',
      note = '',
      targetType,
      targetName,
      chatId,
      itemHash,
    } = input || {}
    if (
      !validKey(itemId) ||
      typeof title !== 'string' ||
      !title.trim() ||
      !['task', 'meeting'].includes(input?.itemKind) ||
      !['bot', 'group'].includes(targetType) ||
      !validKey(targetName) ||
      (targetType === 'group' && !validKey(chatId)) ||
      ![note, selectedChoice, contextText, itemHash ?? ''].every((v) => typeof v === 'string')
    )
      throw Error('请检查事项内容和接收目标')

    const current = await readState()
    const prev = current.items[itemId] || null

    if (targetType === 'group') {
      const clipText = buildGroupClipText({ title, selectedChoice, note, contextText })
      const clipboardCopied = await clipboardFn(clipText)
      let opened = false
      if (chatId && enableOrcaLive) {
        try {
          const result = await orcaRunner(
            ['bot', 'chats', 'open', chatId, '--bot', '总管家', '--focus', '--json'],
            { timeout: 6000, signal },
          )
          opened = result?.result?.focused !== false
        } catch {
          opened = false
        }
      }
      current.items[itemId] = {
        ...(prev || {}),
        stage: prev?.stage || 'open',
        selectedChoice: selectedChoice || prev?.selectedChoice,
        updatedAt: Date.now(),
      }
      const saved = await saveState(current)
      return { ok: true, mode: 'opened_group', clipText, clipboardCopied, opened, userState: saved }
    }

    // Direct delivery to Orca Bot (new dedicated chat or continue existing bound chat)
    const subject = `[议程:${itemId}] ${String(title).slice(0, 28)}`
    const body = buildDispatchPrompt({ itemId, title, contextText, selectedChoice, note })
    const existingChatId =
      prev?.dispatched?.targetType === 'bot' &&
      prev?.dispatched?.targetName === targetName &&
      prev?.dispatched?.chatId
        ? prev.dispatched.chatId
        : undefined

    const sendArgs = [
      'orchestration',
      'send',
      '--full',
      '--to',
      `bot:${targetName}`,
      '--chat',
      existingChatId || 'new',
      '--type',
      'handoff',
      '--subject',
      subject,
      '--body-file',
      '-',
      '--json',
    ]
    // A plugin worker has no orchestration mailbox. Only use the terminal we create
    // for this request, never the active pane or a handle supplied by the frame.
    if (signal?.aborted) throw Error('派发已取消')
    const created = await orcaRunner(
      [
        'terminal',
        'create',
        '--worktree',
        'path:' + join(homedir(), 'orca/projects/Home'),
        '--title',
        '议程派发',
        '--json',
      ],
      { timeout: 8000 },
    )
    const sender = created?.result?.terminal?.handle
    if (!/^term_[a-z0-9_-]+$/i.test(sender || ''))
      throw Error('无法创建派发终端，请检查 Home 工作区')
    let sendRes
    try {
      if (signal?.aborted) throw Error('派发已取消')
      sendRes = await orcaRunner([...sendArgs, '--from', sender], {
        stdin: body,
        timeout: 15000,
        signal,
      })
    } finally {
      await orcaRunner(['terminal', 'close', '--terminal', sender, '--json'], {
        timeout: 5000,
      }).catch(() => console.warn('请手动关闭议程派发终端'))
    }
    const receipt = sendRes?.result
    const messageId = receipt?.message?.id || receipt?.messageId || sendRes?.messageId
    const handle = receipt?.message?.to_handle
    const resolvedChatId = (
      receipt?.chatId ||
      receipt?.sessionId ||
      handle ||
      existingChatId ||
      ''
    ).replace(/^orca_session_id:/, '')
    if (!sendRes?.ok || !messageId || !resolvedChatId)
      throw Error('未取得完整回执，请先查看助手会话，避免重复发送')

    // Resolve fresh task hash for automatic rewrite detection
    let snapshotHash = itemHash || ''
    if (!snapshotHash) {
      try {
        const agenda = await load()
        const found = activeTasks(agenda.tasks).find((t) => t.id === itemId)
        if (found) snapshotHash = hashTaskSnapshot(found)
      } catch {
        /* ignore */
      }
    }

    current.items[itemId] = {
      ...(prev || {}),
      stage: 'in_progress',
      selectedChoice: selectedChoice || prev?.selectedChoice,
      dispatched: {
        targetType: 'bot',
        targetName,
        chatId: resolvedChatId || undefined,
        messageId: messageId || undefined,
        subject,
        prompt: note || selectedChoice || title,
        sentAt: Date.now(),
        itemHashAtSend: snapshotHash || undefined,
      },
      updatedAt: Date.now(),
    }
    const saved = await saveState(current)
    return {
      ok: true,
      mode: 'dispatched',
      messageId,
      chatId: resolvedChatId,
      userState: saved,
    }
  }

  fetchAgenda.setItemState = async function setItemState(input) {
    const { itemId, stage, selectedChoice, watchDdl, watchNote, restore } = input || {}
    if (!validKey(itemId)) throw Error('请刷新后重新选择事项')
    const stages = ['open', 'observing', 'in_progress', 'done', 'dismissed']
    if (
      (stage !== undefined && !stages.includes(stage)) ||
      (restore != null &&
        (!isRecord(restore) || (restore.stage !== undefined && !stages.includes(restore.stage)))) ||
      ![selectedChoice, watchDdl, watchNote].every((v) => v === undefined || typeof v === 'string')
    )
      throw Error('请检查事项状态和跟进时间')
    const current = await readState()
    const previous = current.items[itemId] ? { ...current.items[itemId] } : null
    if (restore !== undefined) {
      if (restore === null) delete current.items[itemId]
      else current.items[itemId] = restore
    } else {
      const next = { ...(previous || {}), updatedAt: Date.now() }
      if (stage !== undefined) next.stage = stage
      if (selectedChoice !== undefined) next.selectedChoice = selectedChoice
      if (watchDdl !== undefined) next.watchDdl = watchDdl
      if (watchNote !== undefined) next.watchNote = watchNote
      if (stage === 'open' || stage === 'done' || stage === 'dismissed') {
        delete next.dispatched
      }
      current.items[itemId] = next
    }
    const saved = await saveState(current)
    return { ok: true, previous, userState: saved }
  }

  fetchAgenda.updateMeetingTime = async function updateMeetingTime(input) {
    const { editKey, date, start, end, minutes, timeStatus, cancelled } = input || {}
    if (!validKey(editKey)) throw Error('请刷新后重新选择会议')
    const current = await readState()
    if (start !== undefined || end !== undefined || minutes !== undefined) {
      const timing = span({ date, start, end })
      if (minutes !== undefined && minutes !== timing.minutes) throw Error('请检查会议时长')
    }
    if (
      (timeStatus !== undefined &&
        !['fixed', 'window', 'draft', 'tentative', 'allDay'].includes(timeStatus)) ||
      (cancelled !== undefined && typeof cancelled !== 'boolean')
    )
      throw Error('请检查会议状态')
    const previous = current.calendarEdits[editKey] ? { ...current.calendarEdits[editKey] } : null
    current.calendarEdits[editKey] = {
      ...(previous || {}),
      ...(date !== undefined ? { date } : {}),
      ...(start !== undefined ? { start } : {}),
      ...(end !== undefined ? { end } : {}),
      ...(minutes !== undefined ? { minutes } : {}),
      ...(timeStatus !== undefined ? { timeStatus } : {}),
      ...(cancelled !== undefined ? { cancelled } : {}),
      updatedAt: Date.now(),
    }
    const saved = await saveState(current)
    return { ok: true, previous, userState: saved }
  }

  fetchAgenda.clearMeetingEdit = async function clearMeetingEdit(input) {
    const { editKey } = input || {}
    if (!validKey(editKey)) throw Error('请刷新后重新选择会议')
    const current = await readState()
    delete current.calendarEdits[editKey]
    const saved = await saveState(current)
    return { ok: true, userState: saved }
  }

  fetchAgenda.openChat = async function openChat(input, signal) {
    const { chatId, botName = '总管家' } = input || {}
    if (!validKey(chatId) || !validKey(botName)) throw Error('请选择有效的助手会话')
    const result = await orcaRunner(
      ['bot', 'chats', 'open', chatId, '--bot', botName, '--focus', '--json'],
      {
        timeout: 6000,
        signal,
      },
    )
    if (result?.result?.focused === false) throw Error('会话未聚焦，请重新打开')
    return { ok: true }
  }

  fetchAgenda.localSnapshot =
    /** @param {{days?:number,anchor?:string,now?:number}} [input] */ async function localSnapshot({
      anchor = undefined,
      days = 7,
      now = Date.now(),
    } = {}) {
      const data = await load()
      const { today, dates } = range(now, days, anchor)
      const rawUserState = await readState()
      const allActiveTasks = activeTasks(data.tasks)
      const userState = reconcileUserState(rawUserState, allActiveTasks)
      const originalDates = Object.entries(userState.calendarEdits)
        .filter(([, edit]) => dates.includes(edit.date))
        .map(([k]) => k.split('/')[0])
        .filter((d) => /^\d{4}-\d\d-\d\d$/.test(d))
      const expandedDates = [...new Set([...dates, ...originalDates])]
      const local = expand(data, expandedDates).filter((e) => !e.cancelled && !e.completed)
      const groupedDays = group(local, [], expandedDates)
      const editedDays = applyCalendarEdits(groupedDays, userState.calendarEdits)
        .filter((day) => dates.includes(day.date))
        .map((day) => ({
          ...day,
          tasks: allActiveTasks.filter((t) => t.date === day.date),
        }))
      return {
        today,
        days: editedDays,
        linkedDates: Object.fromEntries(
          data.oneOffMeetings
            .filter(
              (m) =>
                !m.cancelled &&
                !m.completed &&
                allActiveTasks.some((t) => t.linkedMeetingId === m.id),
            )
            .map((m) => [m.id, m.date]),
        ),
        tasks: allActiveTasks.filter((task) => task.date === today),
        allTasks: allActiveTasks,
        tasksAsOf: data.tasksAsOf ?? '',
        rules: data.recurringRules,
        policy: data.policy,
        calendar: { ok: true, count: 0, warning: '' },
        document: { ok: true, revision: String(data.policy.revision), changed: false },
        userState,
        targets: targetsCache?.value ?? FALLBACK_BOTS,
        liveProgress: {},
      }
    }

  return fetchAgenda
}

export function registerHandlers(panels, service) {
  const handle = registerJsonHandlers(panels)
  handle('agenda.local', (input) =>
    service.localSnapshot({
      anchor: input?.anchor,
      days: input?.days === 14 ? 14 : 7,
    }),
  )
  for (const name of ['agenda.get', 'agenda.refresh']) {
    handle(name, (input, context) =>
      service({
        anchor: input?.anchor,
        days: input?.days === 14 ? 14 : 7,
        force: name === 'agenda.refresh',
        signal: context?.signal,
      }),
    )
  }
  handle('agenda.dispatch', (input, context) => service.dispatch(input, context?.signal))
  handle('agenda.setItemState', (input) => service.setItemState(input))
  handle('agenda.updateMeetingTime', (input) => service.updateMeetingTime(input))
  handle('agenda.clearMeetingEdit', (input) => service.clearMeetingEdit(input))
  handle('agenda.openChat', (input, context) => service.openChat(input, context?.signal))
}
