import { buildCalendarEvents, buildLifecycleBuckets } from './lifecycle.mjs'
import { requestJson } from './transport.mjs'

function requestPanel(name, input, options) {
  return requestJson((...args) => window.orca.plugin.request(...args), name, input, options)
}

const beijingFmt = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

function beijingClock() {
  const stamp = beijingFmt.format(new Date()).replace(',', '')
  return { date: stamp.slice(0, 10), time: stamp.slice(-5) }
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

import {
  Calendar,
  timeGrid,
  dayGrid,
  interaction,
  Draggable,
  luxon,
  zh,
} from '../../vendor/calendar.mjs'
import { shift, group } from './agenda.mjs'
import { normalizeItem } from './lifecycle.mjs'
import { plannerCSS } from './theme.mjs'
export function mountPlanner(rail, toast) {
  const state = {
    agenda: null,
    busy: false,
    error: '',
    calView: 'timeGridDay', // 'timeGridDay' | 'timeGridWeek'
    calDate: '',
    selectedMeetingKey: null,
    taskScope: 'today', // 'today' | 'tomorrow' | 'all'
    expandedId: null,
    watchPickerId: null,
    draftNotes: {},
    draftChoices: {},
    selectedTargets: {},
    showPolicy: false,
    showArchive: false,
    toast: null, // { text, undo?: fn }
    dispatchingId: null,
  }

  function showToast(text, undo = null) {
    toast(text)
    const banner = document.getElementById('undo')
    banner.replaceChildren()
    if (undo) {
      const button = document.createElement('button')
      button.textContent = '撤销上次操作'
      button.onclick = () => {
        banner.replaceChildren()
        void undo()
      }
      banner.append(button)
      setTimeout(() => button.remove(), 8000)
    }
  }

  function findMeetingByKey(key) {
    if (!state.agenda || !key) return null
    for (const day of state.agenda.days) {
      for (const m of day.meetings) {
        const k = m.editKey || `${m.date}/${m.id}`
        if (k === key) return m
      }
    }
    return null
  }

  function getTargets() {
    return state.agenda?.targets?.length
      ? state.agenda.targets
      : [{ id: 'bot:任务管家', type: 'bot', name: '任务管家', label: '任务管家（直接发去执行）' }]
  }

  function getTargetFor(id) {
    const targets = getTargets()
    const chosenId = state.selectedTargets[id] || targets[0].id
    return targets.find((t) => t.id === chosenId) || targets[0]
  }

  async function openExternal(url) {
    if (!/^https:\/\//i.test(url) || !window.orca?.shell?.openExternal) return
    try {
      const res = await window.orca.shell.openExternal(url)
      if (!res.opened && res.reason !== 'cancelled') {
        showToast('暂时无法打开外链，请在 Orca 桌面端重试。')
      }
    } catch {
      showToast('外链未打开，请检查链接或权限。')
    }
  }

  async function dispatchUnified(itemId, itemKind, title, contextText, itemHash) {
    const target = getTargetFor(itemId)
    const selectedChoice = state.draftChoices[itemId] || ''
    const note = (state.draftNotes[itemId] || '').trim()
    if (!selectedChoice && !note && itemKind === 'task') {
      // Allow sending directly with just context ("拿背景去执行")
    }
    state.dispatchingId = itemId
    renderFlowSection()
    try {
      const res = await requestPanel('agenda.dispatch', {
        itemId,
        itemKind,
        title,
        contextText,
        selectedChoice: selectedChoice || undefined,
        note: note || undefined,
        targetType: target.type,
        targetName: target.name,
        chatId: target.chatId,
        itemHash,
      })
      state.agenda.userState = res.userState
      await fetchData(false)
      state.draftNotes[itemId] = ''
      state.expandedId = null
      if (res.mode === 'opened_group') {
        if (!res.clipboardCopied && res.clipText && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(res.clipText).catch(() => {})
        }
        if (!res.opened || !res.clipboardCopied) throw Error('请检查剪贴板和目标会话')
        showToast(`已复制带上下文的话术并为您切到「${target.name}」群，按 ⌘V 回车即发`)
      } else {
        showToast(`已直接发给「${target.name}」，面板将自动跟进进度`)
        await fetchData(false)
      }
    } catch (err) {
      showToast(`发送失败：${err?.message || err}`)
    } finally {
      state.dispatchingId = null
      renderFlowSection()
    }
  }

  async function setItemStage(itemId, payload, toastMsg) {
    try {
      const res = await requestPanel('agenda.setItemState', { itemId, ...payload })
      state.agenda.userState = res.userState
      await fetchData(false)
      state.watchPickerId = null
      if (payload.stage === 'done' || payload.stage === 'dismissed') state.expandedId = null
      showToast(toastMsg, async () => {
        await requestPanel('agenda.setItemState', { itemId, restore: res.previous })
        state.toast = null
        await fetchData(false)
      })
      renderAll()
    } catch (err) {
      showToast(`状态更新失败：${err?.message || err}`)
    }
  }

  function renderUnifiedEnterBox(itemId, itemKind, title, contextText, itemHash, options = {}) {
    const targets = getTargets()
    const target = getTargetFor(itemId)
    const noteVal = state.draftNotes[itemId] || ''
    const sending = state.dispatchingId === itemId
    const btnText = sending
      ? '发送中…'
      : target.type === 'group'
        ? '切到该群并带好文案 ↵'
        : '直接发去执行 ↵'

    return `
    <div class="enter-box" data-enter-wrap="${esc(itemId)}">
      ${options.detail ? `<div class="detail-text">${esc(options.detail)}</div>` : ''}
      <input
        class="enter-input"
        type="text"
        data-note-input="${esc(itemId)}"
        placeholder="输入批注直接回车执行；如需修正请写“重写：…”"
        value="${esc(noteVal)}"
      />
      <div class="enter-bar">
        <select class="target-sel" data-target-sel="${esc(itemId)}">
          ${targets.map((t) => `<option value="${esc(t.id)}" ${t.id === target.id ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}
        </select>
        <button
          class="btn-primary"
          data-send-item="${esc(itemId)}"
          data-item-kind="${esc(itemKind)}"
          data-item-title="${esc(title)}"
          data-item-hash="${esc(itemHash || '')}"
          ${sending ? 'disabled' : ''}
        >${btnText}</button>
      </div>
    </div>
  `
  }

  function renderInspectorOnly() {
    const wrap = document.getElementById('cal-inspector-wrap')
    if (!wrap) return
    const m = findMeetingByKey(state.selectedMeetingKey)
    if (!m) {
      wrap.innerHTML = ''
      return
    }
    const editKey = m.editKey || `${m.date}/${m.id}`
    const p = state.agenda.policy
    const links = []
    if (m.links?.includes('policy')) links.push({ label: '正式制度', url: p.url })
    if (m.links?.includes('plan')) links.push({ label: '周计划表', url: p.planUrl })
    if (m.links?.includes('draft')) links.push({ label: '讨论稿', url: p.draftUrl })
    if (m.url) links.push({ label: '飞书日历', url: m.url })

    const contextLines = [
      `会议：${m.title}（${m.date} ${m.timeText}）`,
      m.prepare?.length ? `准备：${m.prepare.join('；')}` : '',
      m.agenda?.length ? `议程：${m.agenda.join('；')}` : '',
      m.output ? `产出：${m.output}` : '',
      m.note ? `备注：${m.note}` : '',
    ]
      .filter(Boolean)
      .join('\n')

    wrap.innerHTML = `
    <div class="cal-inspector">
      <div class="cal-inspector-head">
        <div>
          <div class="cal-inspector-title">${esc(m.title)}</div>
          <div class="cal-inspector-meta">${esc(m.date)} · ${esc(m.timeText)} · ${esc(m.source)}</div>
        </div>
        <div class="quick-links">
          ${m.localEdited ? `<button class="btn-outline" data-reset-cal="${esc(editKey)}">重置时间</button>` : ''}
          <button class="mini-btn" data-close-inspector="1">收起</button>
        </div>
      </div>

      ${
        m.timeStatus === 'tentative'
          ? `
        <div class="choices-row">
          <button class="choice-chip recommended" data-quick-time="${esc(editKey)}|${esc(m.date)}|15:00|16:00|60">定在 15:00</button>
          <button class="choice-chip" data-quick-time="${esc(editKey)}|${esc(m.date)}|16:00|17:00|60">定在 16:00</button>
          <button class="choice-chip" data-quick-time="${esc(editKey)}|${esc(m.date)}|cancel">今天不开</button>
        </div>`
          : ''
      }

      <div class="cal-kv">
        ${m.prepare?.length ? `<div><b>我的准备：</b>${esc(m.prepare.join('；'))}</div>` : ''}
        ${m.agenda?.length ? `<div><b>关键议程：</b>${esc(m.agenda.join('；'))}</div>` : ''}
        ${m.output ? `<div><b>会后产出：</b>${esc(m.output)}</div>` : ''}
        ${m.note ? `<div><b>备注：</b>${esc(m.note)}</div>` : ''}
      </div>

      ${
        links.length
          ? `
        <div class="choices-row">
          ${links.map((l) => `<button class="btn-outline" data-ext-url="${esc(l.url)}">${esc(l.label)} ↗</button>`).join('')}
        </div>`
          : ''
      }

      ${renderUnifiedEnterBox(`meeting:${m.id}`, 'meeting', m.title, contextLines, '')}
    </div>
  `
    bindDynamicHandlers(wrap, { [`meeting:${m.id}`]: contextLines })
  }

  function renderTaskCard(item, contextMap) {
    const key = 't:' + item.id
    const planned = state.agenda.rows.some((x) => x.key === key)
    const isExpanded = state.expandedId === item.id
    const showWatchPicker = state.watchPickerId === item.id
    const ddlCls = !item.ddl.hasDdl ? 'ddl-none' : item.ddl.urgent ? 'ddl-urgent' : 'ddl-normal'
    const selectedChoice = state.draftChoices[item.id] ?? item.selectedChoice ?? ''

    const contextText = [
      `事项：${item.action}（原题：${item.title}）`,
      `责任：${item.ownerLabel} · ${item.ddl.label}`,
      item.detail ? `详情：${item.detail}` : '',
      item.source ? `来源：${item.source}` : '',
    ]
      .filter(Boolean)
      .join('\n')
    contextMap[item.id] = contextText

    // Live progress block for in_progress stage
    let progressHtml = ''
    if (item.stage === 'in_progress' && item.dispatched) {
      const prog = item.progress
      const dotCls =
        prog?.state === 'open' ? 'running' : prog?.state === 'settled' ? 'settled' : 'unknown'
      const statusText =
        prog?.state === 'open'
          ? `${item.dispatched.targetName} 正在处理中…`
          : prog?.state === 'settled'
            ? `${item.dispatched.targetName} 已回复`
            : `已发给 ${item.dispatched.targetName}（点击刷新同步回复）`
      const chatId = prog?.chatId || item.dispatched.chatId || ''
      progressHtml = `
      <div class="progress-box">
        <div class="prog-head">
          <span><span class="prog-dot ${dotCls}"></span><b>${esc(statusText)}</b></span>
          ${chatId ? `<button class="mini-btn primary-text" data-open-chat="${esc(chatId)}" data-open-bot="${esc(item.dispatched.targetName)}">查看对话 ↗</button>` : ''}
        </div>
        ${prog?.lastSaid ? `<div class="prog-reply">${esc(prog.lastSaid)}</div>` : `<div class="stage-sub">发出内容：${esc(item.dispatched.prompt)}</div>`}
      </div>`
    }

    // Choice chips (for decision items with choices)
    const choicesHtml =
      item.choices.length && item.stage === 'open'
        ? `
    <div class="choices-row">
      ${item.choices
        .map(
          (c) => `
        <button
          class="choice-chip ${selectedChoice === c.label ? 'selected' : ''} ${c.recommended ? 'recommended' : ''}"
          data-pick-choice="${esc(item.id)}|${esc(c.label)}"
          data-choice-time="${esc(c.meetingTime || '')}"
          data-choice-cancel="${c.meetingCancelled ? '1' : ''}"
          data-linked-meeting="${esc(item.linkedMeetingId || '')}"
          data-item-date="${esc(item.date)}"
        >${esc(c.label)}${c.recommended ? ' · 推荐' : ''}</button>`,
        )
        .join('')}
    </div>`
        : ''

    // Watch DDL picker ("已发出 · 盯结果")
    const watchPickerHtml = showWatchPicker
      ? `
    <div class="watch-picker">
      <div class="watch-picker-lbl">选一个观察 DDL（未到前安静挂在「需我跟进」，到期提醒）：</div>
      ${['今天下班前', '明天中午前', '本周五前', '无硬 DDL']
        .map(
          (d) =>
            `<button class="btn-outline" data-commit-watch="${esc(item.id)}|${esc(d)}">${esc(d)}</button>`,
        )
        .join('')}
      <button class="mini-btn" data-toggle-watch="${esc(item.id)}">取消</button>
    </div>`
      : ''

    // Quick row actions by stage
    let actionsHtml = ''
    if (item.stage === 'open') {
      actionsHtml = `
      <button class="mini-btn primary-text" data-toggle-expand="${esc(item.id)}">${isExpanded ? '收起' : '处理 ↵'}</button>
      <button class="mini-btn" data-toggle-watch="${esc(item.id)}">已发出·盯结果</button>
      <button class="mini-btn" data-mark-done="${esc(item.id)}">彻底完成</button>
      <button class="mini-btn del" data-mark-dismiss="${esc(item.id)}">删掉</button>
    `
    } else if (item.stage === 'in_progress') {
      actionsHtml = `
      <button class="mini-btn primary-text" data-toggle-expand="${esc(item.id)}">${isExpanded ? '收起' : '继续交代 ↵'}</button>
      <button class="mini-btn" data-toggle-watch="${esc(item.id)}">已发出·盯结果</button>
      <button class="mini-btn" data-mark-done="${esc(item.id)}">彻底完成</button>
      <button class="mini-btn del" data-mark-dismiss="${esc(item.id)}">删掉</button>
    `
    } else {
      // observing
      actionsHtml = `
      <button class="mini-btn primary-text" data-toggle-expand="${esc(item.id)}">${isExpanded ? '收起' : '催办/批注 ↵'}</button>
      <button class="mini-btn" data-mark-done="${esc(item.id)}">已收结果</button>
      <button class="mini-btn del" data-mark-dismiss="${esc(item.id)}">删掉</button>
    `
    }

    return `
    <div class="task-row ${isExpanded ? 'expanded' : ''} ${item.ddl.urgent ? 'has-urgent-ddl' : ''}">
      <div class="task-top">
        ${tick(key, item.title, false)}
        <div class="task-action" data-toggle-expand="${esc(item.id)}">${esc(item.action)}</div>
        <span class="ddl-chip ${ddlCls}">${esc(item.ddl.label)}</span>
      </div>
      <div class="task-meta">
        <div>
          <span class="owner-pill">${esc(item.ownerLabel)}</span>
          ${item.selectedChoice && item.stage !== 'open' ? `<span style="margin-left:4px">已选：${esc(item.selectedChoice)}</span>` : ''}
          ${item.watchNote ? `<span style="margin-left:4px">${esc(item.watchNote)}</span>` : ''}
          ${item.rewrittenAt ? `<span style="margin-left:4px;color:#16a34a">已按批注更新</span>` : ''}
        </div>
        <div class="quick-links">${actionsHtml}</div>
      </div>
      <div class="actions">${grip(key, item.title)}${planned ? '<small>已在今日清单</small>' : act('add', key, '＋ 加入今日')}${act('link', key, '关联群聊')}</div>
      ${choicesHtml}
      ${progressHtml}
      ${watchPickerHtml}
      ${isExpanded ? renderUnifiedEnterBox(item.id, 'task', item.action, contextText, item.itemHash, { detail: item.detail }) : ''}
    </div>
  `
  }

  function getScopedTasks() {
    const a = state.agenda
    if (!a) return []
    const all = a.allTasks || a.tasks || []
    const tomorrow = shift(a.today, 1)
    if (state.taskScope === 'all') return all
    if (state.taskScope === 'tomorrow' && tomorrow) return all.filter((t) => t.date === tomorrow)
    return all.filter((t) => t.date === a.today)
  }

  function renderFlowSection() {
    const flowEl = document.getElementById('flow-root')
    if (!flowEl || !state.agenda) return
    const a = state.agenda
    const all = a.allTasks || a.tasks || []
    const tomorrow = shift(a.today, 1)
    const todayTotal = all.filter((t) => t.date === a.today).length
    const tomorrowTotal = tomorrow ? all.filter((t) => t.date === tomorrow).length : 0

    const quietIds = new Set(
      a.tasksIndex.filter((x) => x.quiet && !x.added && !x.done).map((x) => x.key.slice(2)),
    )
    const quiet = getScopedTasks().filter(
      (t) => quietIds.has(t.id) && a.userState.items[t.id]?.stage !== 'dismissed',
    )
    const scoped = getScopedTasks().filter((t) => !quiet.includes(t))
    const buckets = buildLifecycleBuckets(scoped, a.userState, a.liveProgress)
    const contextMap = {}

    let html = `
    <div class="scope-bar">
      <div class="scope-pills">
        <button class="pill-btn ${state.taskScope === 'today' ? 'active' : ''}" data-scope="today">今天 (${todayTotal})</button>
        ${tomorrowTotal > 0 ? `<button class="pill-btn ${state.taskScope === 'tomorrow' ? 'active' : ''}" data-scope="tomorrow">明天 (${tomorrowTotal})</button>` : ''}
        ${all.length > todayTotal ? `<button class="pill-btn ${state.taskScope === 'all' ? 'active' : ''}" data-scope="all">全部 (${all.length})</button>` : ''}
      </div>
      <span class="scope-counts">待处理 ${buckets.openCount} · 推进中 ${buckets.inProgress.length} · 需跟进 ${buckets.observing.length}</span>
    </div>
  `

    // Stage 2 (shown at top when active): 推进中 · 自动跟进进度
    if (buckets.inProgress.length > 0) {
      html += `
      <div class="stage-card">
        <div class="stage-head">
          <span class="stage-title"><span class="stage-tag tag-prog">推进中</span>${buckets.inProgress.length} 项</span>
          <span class="stage-sub">自动同步助手进度 · 点一下直达对话</span>
        </div>
        ${buckets.inProgress.map((item) => renderTaskCard(item, contextMap)).join('')}
      </div>`
    }

    // Stage 1: 待决策 / 待亲自处理 (按类别结构化，显式标有无 DDL，不折叠)
    html += `
    <div class="stage-card">
      <div class="stage-head">
        <span class="stage-title"><span class="stage-tag tag-open">待决策 / 亲自处理</span>${buckets.openCount} 项</span>
        <span class="stage-sub">点选项或打一句直接回车发出</span>
      </div>
      ${
        buckets.openGroups.length
          ? buckets.openGroups
              .map(
                (g) => `
            <div class="cat-header"><span>${esc(g.label)}</span><span>${g.items.length}</span></div>
            ${g.items.map((item) => renderTaskCard(item, contextMap)).join('')}
          `,
              )
              .join('')
          : `<div class="empty-note">当前范围没有卡在您手上的待处理事项 ✓</div>`
      }
    </div>`

    // Stage 3: 需我跟进（观察期 · 全部不折叠！）
    html += `
    <div class="stage-card">
      <div class="stage-head">
        <span class="stage-title"><span class="stage-tag tag-obs">需我跟进（观察期）</span>${buckets.observing.length} 项</span>
        <span class="stage-sub">到期或需验收</span>
      </div>
      ${
        buckets.observing.length
          ? buckets.observing.map((item) => renderTaskCard(item, contextMap)).join('')
          : `<div class="empty-note">当前范围无观察跟进项</div>`
      }
    </div>`

    // Quiet archive drawer for done/dismissed items (reversible!)
    if (buckets.closed.length > 0) {
      html += `
      <div class="drawer-panel">
        <div class="stage-head">
          <span class="stage-sub">已彻底完成 / 已删掉（${buckets.closed.length} 项）</span>
          <button class="mini-btn" data-toggle-archive="1">${state.showArchive ? '收起' : '查看/恢复'}</button>
        </div>
        ${
          state.showArchive
            ? buckets.closed
                .map(
                  (item) => `
          <div class="task-meta">
            <span>${item.stage === 'done' ? '✓' : '×'} ${esc(item.action)}</span>
            <button class="mini-btn primary-text" data-restore-open="${esc(item.id)}">恢复</button>
          </div>
        `,
                )
                .join('')
            : ''
        }
      </div>`
    }

    if (quiet.length)
      html +=
        '<details id="quiet"><summary>等他人 / 协作 · ' +
        quiet.length +
        ' 项</summary>' +
        quiet
          .map((t) => normalizeItem(t, 0, a.userState, a.liveProgress))
          .map((t) => renderTaskCard(t, contextMap))
          .join('') +
        '</details>'
    const open = document.getElementById('quiet')?.open
    flowEl.innerHTML = html
    if (open && document.getElementById('quiet')) document.getElementById('quiet').open = true
    bindDynamicHandlers(flowEl, contextMap)
  }

  function renderPolicyDrawer() {
    const wrap = document.getElementById('policy-root')
    if (!wrap || !state.agenda) return
    if (!state.showPolicy) {
      wrap.innerHTML = ''
      return
    }
    const p = state.agenda.policy
    wrap.innerHTML = `
    <div class="drawer-panel">
      <div class="stage-head">
        <span class="stage-title">${esc(p.title)}（v${esc(p.revision)}）</span>
        <button class="mini-btn" data-toggle-policy="1">收起</button>
      </div>
      <div class="stage-sub">${esc(p.updated)} · ${esc(p.cadence)}</div>
      <div class="choices-row">
        <button class="btn-outline" data-ext-url="${esc(p.url)}">正式制度 ↗</button>
        <button class="btn-outline" data-ext-url="${esc(p.planUrl)}">周计划表 ↗</button>
        <button class="btn-outline" data-ext-url="${esc(p.draftUrl)}">讨论稿 ↗</button>
      </div>
      <div class="policy-list">
        <div class="policy-item">
          <b>周一口径差异（四条分别保留）：</b><br />
          ${p.mondayNotes.map((n) => `• ${esc(n)}`).join('<br />')}
        </div>
        <div class="policy-item">
          <b>双月安排：</b><br />
          ${p.bimonthly.map((n) => `• ${esc(n)}`).join('<br />')}
        </div>
      </div>
    </div>
  `
    bindDynamicHandlers(wrap, {})
  }

  function bindDynamicHandlers(container, contextMap) {
    container.querySelectorAll('[data-scope]').forEach((b) => {
      b.onclick = () => {
        state.taskScope = b.getAttribute('data-scope')
        renderFlowSection()
      }
    })

    container.querySelectorAll('[data-toggle-expand]').forEach((el) => {
      el.onclick = () => {
        const id = el.getAttribute('data-toggle-expand')
        state.expandedId = state.expandedId === id ? null : id
        renderFlowSection()
        if (state.expandedId === id) {
          const inp = container.querySelector(`[data-note-input="${CSS.escape(id)}"]`)
          if (inp) inp.focus()
        }
      }
    })

    container.querySelectorAll('[data-pick-choice]').forEach((btn) => {
      btn.onclick = async () => {
        const [id, label] = btn.getAttribute('data-pick-choice').split('|')
        const meetingTime = btn.getAttribute('data-choice-time')
        const isCancel = btn.getAttribute('data-choice-cancel') === '1'
        const linkedMeeting = btn.getAttribute('data-linked-meeting')
        const itemDate = btn.getAttribute('data-item-date') || state.agenda.today

        state.draftChoices[id] = label
        state.expandedId = id

        // If choice directly sets or cancels a linked tentative meeting time, sync calendar grid immediately!
        if (linkedMeeting && (meetingTime || isCancel)) {
          const editKey = `${itemDate}/${linkedMeeting}`
          if (isCancel) {
            await requestPanel('agenda.updateMeetingTime', { editKey, cancelled: true })
            await setItemStage(
              id,
              { stage: 'done', selectedChoice: label },
              `已选「${label}」，会议已从时间线移除`,
            )
            await fetchData(false)
            return
          }
          if (meetingTime) {
            const [h, m] = meetingTime.split(':').map(Number)
            const endHHMM = `${String(Math.min(23, h + 1)).padStart(2, '0')}:${String(m).padStart(2, '0')}`
            await requestPanel('agenda.updateMeetingTime', {
              editKey,
              date: itemDate,
              start: meetingTime,
              end: endHHMM,
              minutes: 60,
              timeStatus: 'fixed',
              cancelled: false,
            })
            await requestPanel('agenda.setItemState', { itemId: id, selectedChoice: label })
            showToast(`已定在 ${meetingTime}，同步落入上方时间网格（回车可通知助手）`)
            await fetchData(false)
            return
          }
        }

        await requestPanel('agenda.setItemState', { itemId: id, selectedChoice: label }).catch(
          () => {},
        )
        renderFlowSection()
        const inp = document.querySelector(`[data-note-input="${CSS.escape(id)}"]`)
        if (inp) inp.focus()
      }
    })

    container.querySelectorAll('[data-note-input]').forEach((inp) => {
      const id = inp.getAttribute('data-note-input')
      inp.oninput = () => {
        state.draftNotes[id] = inp.value
      }
      inp.onkeydown = (e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
          e.preventDefault()
          const sendBtn = container.querySelector(`[data-send-item="${CSS.escape(id)}"]`)
          if (sendBtn) sendBtn.click()
        }
      }
    })

    container.querySelectorAll('[data-target-sel]').forEach((sel) => {
      const id = sel.getAttribute('data-target-sel')
      sel.onchange = () => {
        state.selectedTargets[id] = sel.value
        const sendBtn = container.querySelector(`[data-send-item="${CSS.escape(id)}"]`)
        if (sendBtn) {
          const target = getTargetFor(id)
          sendBtn.textContent = target.type === 'group' ? '切到该群并带好文案 ↵' : '直接发去执行 ↵'
        }
      }
    })

    container.querySelectorAll('[data-send-item]').forEach((btn) => {
      btn.onclick = () => {
        const id = btn.getAttribute('data-send-item')
        const kind = btn.getAttribute('data-item-kind') || 'task'
        const title = btn.getAttribute('data-item-title') || id
        const itemHash = btn.getAttribute('data-item-hash') || ''
        void dispatchUnified(id, kind, title, contextMap[id] || '', itemHash)
      }
    })

    container.querySelectorAll('[data-toggle-watch]').forEach((btn) => {
      btn.onclick = () => {
        const id = btn.getAttribute('data-toggle-watch')
        state.watchPickerId = state.watchPickerId === id ? null : id
        renderFlowSection()
      }
    })

    container.querySelectorAll('[data-commit-watch]').forEach((btn) => {
      btn.onclick = () => {
        const [id, ddl] = btn.getAttribute('data-commit-watch').split('|')
        void setItemStage(
          id,
          { stage: 'observing', watchDdl: ddl, watchNote: '已发出 · 盯结果' },
          `已转入「需我跟进」（观察节点：${ddl}）`,
        )
      }
    })

    container.querySelectorAll('[data-mark-done]').forEach((btn) => {
      btn.onclick = () => {
        const id = btn.getAttribute('data-mark-done')
        void setItemStage(id, { stage: 'done' }, '已彻底完成，归档清零')
      }
    })

    container.querySelectorAll('[data-mark-dismiss]').forEach((btn) => {
      btn.onclick = () => {
        const id = btn.getAttribute('data-mark-dismiss')
        void setItemStage(id, { stage: 'dismissed' }, '已删掉该条（巡检不再复推）')
      }
    })

    container.querySelectorAll('[data-restore-open]').forEach((btn) => {
      btn.onclick = () => {
        const id = btn.getAttribute('data-restore-open')
        void setItemStage(id, { stage: 'open' }, '已恢复至待处理')
      }
    })

    container.querySelectorAll('[data-open-chat]').forEach((btn) => {
      btn.onclick = async () => {
        const chatId = btn.getAttribute('data-open-chat')
        const botName = btn.getAttribute('data-open-bot') || '总管家'
        try {
          await requestPanel('agenda.openChat', { chatId, botName })
        } catch (err) {
          showToast(`无法打开对话：${err?.message || err}`)
        }
      }
    })

    container.querySelectorAll('[data-ext-url]').forEach((btn) => {
      btn.onclick = () => void openExternal(btn.getAttribute('data-ext-url'))
    })

    container.querySelectorAll('[data-close-inspector]').forEach((btn) => {
      btn.onclick = () => {
        state.selectedMeetingKey = null
        renderInspectorOnly()
      }
    })

    container.querySelectorAll('[data-reset-cal]').forEach((btn) => {
      btn.onclick = async () => {
        const editKey = btn.getAttribute('data-reset-cal')
        await requestPanel('agenda.clearMeetingEdit', { editKey })
        showToast('已恢复该会议原始时间')
        await fetchData(false)
      }
    })

    container.querySelectorAll('[data-quick-time]').forEach((btn) => {
      btn.onclick = async () => {
        const parts = btn.getAttribute('data-quick-time').split('|')
        const [editKey, date, start, end, minutesStr] = parts
        if (start === 'cancel') {
          await requestPanel('agenda.updateMeetingTime', { editKey, cancelled: true })
          state.selectedMeetingKey = null
          showToast('已标记今日不开')
        } else {
          await requestPanel('agenda.updateMeetingTime', {
            editKey,
            date,
            start,
            end,
            minutes: Number(minutesStr) || 60,
            timeStatus: 'fixed',
            cancelled: false,
          })
          showToast(`已定在 ${start}–${end}，已落入时间刻度`)
        }
        await fetchData(false)
      }
    })

    container.querySelectorAll('[data-toggle-policy]').forEach((btn) => {
      btn.onclick = () => {
        state.showPolicy = !state.showPolicy
        renderPolicyDrawer()
      }
    })

    container.querySelectorAll('[data-toggle-archive]').forEach((btn) => {
      btn.onclick = () => {
        state.showArchive = !state.showArchive
        renderFlowSection()
      }
    })
  }

  const byId = (id) => document.getElementById(id)
  const surface = rail ? 'rail' : 'wide'
  let evening = false
  let tab = 'chat',
    restored = false,
    seq = 0,
    remoteSeq = 0,
    remote,
    lastSync = 0,
    calendar,
    anchor,
    dragging = false
  let lastEvents = '',
    pending = false
  const style = document.createElement('style')
  style.textContent = plannerCSS
  document.head.append(style)
  document.body.insertAdjacentHTML(
    'afterbegin',
    `
<section id="today"><div id="today-head"><b>今日交付清单</b><button id="ratio" title="查看已完成并撤销"></button><span class="space"></span><button id="evening" hidden></button><button id="expand">展开</button></div><div id="deliveries">正在读取…</div></section>
<div id="switch"><button data-tab="chat" class="active">${rail ? '群聊' : '群聊看板'}</button><button data-tab="agenda">${rail ? '日程' : '日程排期'}</button>
<span class="space"></span><small id="zone"></small>${rail ? '<button data-op="open">⤢ 宽屏</button>' : ''}</div>
<section id="schedule">
<div id="datebar"><button id="prev" aria-label="上一个时段">‹</button><button id="date-title" title="回到今天">今天</button><button id="next" aria-label="下一个时段">›</button><span class="space"></span><button id="day">日</button><button id="week">周</button><button id="rule">制度</button><button id="sync" aria-label="刷新议程">⟳</button></div>
<div id="grid-wrap"><div id="grid"></div></div><div id="week-axis" aria-hidden="true"></div>
<div id="cal-inspector-wrap"></div></section>
<section id="flow"><div id="warning"></div><div id="policy-root"></div><div id="flow-root"></div></section>
<div id="undo"></div>`,
  )
  const act = (op, key, label, disabled = false) =>
    `<button data-plan="${op}" data-id="${esc(key)}" ${disabled ? 'disabled' : ''}>${label}</button>`
  const tick = (key, title, done) =>
    `<input type="checkbox" data-plan="${done ? 'undo' : 'complete'}" data-id="${esc(key)}" aria-label="${done ? '撤销完成' : '打勾完成'} · ${esc(title)}" ${done ? 'checked' : ''}>`
  const grip = (key, title) =>
    `<span class="grip" data-drag="${esc(key)}" data-name="${esc(title)}" title="拖到日历排期">⠿ 排期</span>`
  function fitRows() {
    const list = byId('deliveries'),
      panel = byId('today')
    list.style.maxHeight = ''
    if (!panel.clientHeight || panel.classList.contains('large')) return
    const limit = list.clientHeight
    if (list.scrollHeight <= limit) return
    let height = 0
    for (const child of list.children) {
      const next = height + child.getBoundingClientRect().height
      if (next > limit) break
      height = next
    }
    if (height > 0) list.style.maxHeight = Math.ceil(height) + 'px'
  }
  byId('ratio').onclick = () => {
    if (evening) {
      evening = false
      renderRows()
    }
    const finished = byId('finished')
    if (!finished) {
      toast('还没有已完成项')
      return
    }
    finished.open = true
    finished.scrollIntoView({ block: 'start' })
  }
  window.addEventListener('resize', fitRows)
  function renderRows() {
    const all = state.agenda.rows,
      tonight = all.filter((r) => /今晚|今夜|今天晚上/.test(r.due + ' ' + r.title))
    if (!tonight.length) evening = false
    byId('evening').hidden = !tonight.length
    byId('evening').textContent = evening ? '看全部' : '今晚 ' + tonight.length
    const rows = evening ? tonight : all,
      completed = rows.filter((r) => r.done),
      active = rows.filter((r) => !r.done)
    byId('ratio').textContent = '已完成 ' + all.filter((r) => r.done).length + ' / ' + all.length
    const list = byId('deliveries'),
      scroll = list.scrollTop,
      open = byId('finished')?.open
    const row = (r, i) => `<div class="delivery ${r.done ? 'delivered' : ''}">
 ${tick(r.key, r.title, r.done)}
 <div class="deliver-title">${r.done ? esc(r.title) : `<span data-drag="${esc(r.key)}" data-name="${esc(r.title)}" title="拖到日历排期">${esc(r.title)}</span>`}
 <div class="subline">${r.due ? `<small>${esc(r.due)}</small>` : ''}
 ${r.topic ? `<button data-op="jump" data-key="${esc(r.topic.threadKey)}" title="${esc(r.topic.title)}">进群 ↗</button>` : ''}</div></div>
 <div class="arrows">${r.done || evening ? '' : act('up', r.key, '↑', !i) + act('down', r.key, '↓', i === active.length - 1)}
 ${r.key.startsWith('t:') ? act('link', r.key, '⋯') : act('remove', r.key, '×')}</div></div>`
    const markup =
      active.map(row).join('') +
      (active.length ? '' : '<div class="empty-note">今天暂无待交付事项</div>') +
      (completed.length
        ? `<details id="finished" ${open ? 'open' : ''}><summary>已完成 · ${completed.length} 项</summary>${completed.map(row).join('')}</details>`
        : '')
    list.innerHTML = markup
    fitRows()
    list.scrollTop = scroll
    list
      .querySelectorAll('button[data-plan]')
      .forEach(
        (b) =>
          (b.title = { link: '关联或解除群聊', up: '上移', down: '下移', remove: '移出今日清单' }[
            b.dataset.plan
          ]),
      )
  }
  function openLinks(key) {
    const a = state.agenda,
      row = a.tasksIndex.find((x) => x.key === key)
    if (!row) {
      toast('原待办暂不可用')
      return
    }
    const form = byId('form')
    form.innerHTML = `<form><strong>关联群聊或 Item</strong><p>${esc(row.title)}</p>
 <select aria-label="选择群聊或 Item"><option value="">不关联</option>${a.options.map((o) => `<option value="${esc(o.key)}" ${row.topic?.key === o.key ? 'selected' : ''}>${esc(o.title)}</option>`).join('')}</select>
 <footer>${row.added ? '<button type="button" id="remove-today">移出今日</button>' : ''}<button type="button" data-op="cancel">取消</button><button class="primary">保存</button></footer></form>`
    form.querySelector('form').onsubmit = (e) => {
      e.preventDefault()
      void mutate({ op: 'link', key, value: form.querySelector('select').value }, '关联已更新')
      form.replaceChildren()
    }
    if (byId('remove-today'))
      byId('remove-today').onclick = () => {
        void mutate({ op: 'remove', key })
        form.replaceChildren()
      }
  }
  async function mutate(action, text) {
    try {
      await requestPanel(
        'plan.edit',
        { ...action, day: state.agenda?.today || '' },
        { timeoutMs: 28000 },
      )
      if (action.op !== 'tab') await fetchData()
      if (text) toast(text)
      return true
    } catch (err) {
      toast('未保存 · ' + (err?.message || '请刷新后重试'))
      await fetchData()
      return false
    }
  }
  function showTab(value, persist = false) {
    tab = value
    document.body.classList.toggle('planning', value === 'agenda')
    document
      .querySelectorAll('[data-tab]')
      .forEach((b) => b.classList.toggle('active', b.dataset.tab === value))
    byId('zone').textContent =
      value === 'agenda'
        ? rail && state.calView === 'timeGridWeek'
          ? '左右滑动看整周'
          : '上海时间'
        : ''
    fitRows()
    if (persist) restored = true
    if (persist) void mutate({ op: 'tab', key: surface, value })
    if (value === 'agenda') {
      renderAll()
      calendar?.updateSize()
      void syncRemote()
    }
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab],[data-plan],[data-topic]')
    if (!b) return
    if (b.dataset.tab) {
      showTab(b.dataset.tab, true)
      return
    }
    if (b.dataset.topic) {
      void mutate({ op: 'add', key: b.dataset.topic }, '已加入今日清单')
      return
    }
    const op = b.dataset.plan,
      key = b.dataset.id
    if (op === 'link') {
      openLinks(key)
      return
    }
    if (b.type === 'checkbox') b.disabled = true
    void mutate(
      { op, key },
      op === 'complete' ? '已移入「已完成」' : op === 'add' ? '已加入今日清单' : '',
    )
  })
  byId('evening').onclick = () => {
    evening = !evening
    byId('deliveries').scrollTop = 0
    renderRows()
  }
  byId('expand').onclick = () => {
    const large = byId('today').classList.toggle('large')
    byId('expand').textContent = large ? '收起' : '展开'
    fitRows()
    calendar?.updateSize()
  }
  byId('rule').onclick = () => {
    state.showPolicy = !state.showPolicy
    renderPolicyDrawer()
    byId('flow').scrollTop = 0
  }
  byId('sync').onclick = () => void fetchData(true)
  function navigate(date) {
    state.calDate = date
    calendar.gotoDate(date)
    changeRange()
  }
  function changeRange() {
    const first = calendar.view.activeStart
    const day = beijingFmt.format(first).slice(0, 10)
    const last = state.calView === 'timeGridWeek' ? shift(day, 6) : day
    byId('date-title').textContent =
      day.slice(5).replace('-', '/') +
      (day === last
        ? ' ' + '日一二三四五六'[new Date(day).getUTCDay()]
        : '–' + last.slice(5).replace('-', '/'))
    byId('day').classList.toggle('active', day === last)
    byId('week').classList.toggle('active', day !== last)
    if (anchor !== day) {
      anchor = day
      lastSync = 0
      remote = null
      void fetchData(true)
    }
  }
  // Keep the time axis visible while panning within a narrow week.
  const wrap = byId('grid-wrap')
  function pinAxis() {
    const axis = byId('week-axis')
    if (!rail || !wrap.classList.contains('week-rail') || tab !== 'agenda') {
      axis.hidden = true
      return
    }
    const labels = Array.from(wrap.querySelectorAll('.fc-timegrid-slot-label'))
    const body = wrap.querySelector('.fc-timegrid-body')?.closest('.fc-scroller')
    if (!body || !labels.length) return
    const top = byId('schedule').getBoundingClientRect().top
    const box = body.getBoundingClientRect()
    axis.hidden = false
    axis.style.top = wrap.offsetTop + 'px'
    axis.style.height = wrap.clientHeight + 'px'
    const start = box.top - top - wrap.offsetTop
    const band = document.createElement('div')
    band.style.height = start + 'px'
    band.textContent = '全天'
    const lines = document.createElement('div')
    lines.style.height = box.height + 'px'
    for (const label of labels) {
      const line = document.createElement('span')
      line.textContent = label.textContent
      line.style.top = label.getBoundingClientRect().top - box.top + 'px'
      lines.append(line)
    }
    axis.replaceChildren(band, lines)
  }
  wrap.addEventListener('scroll', pinAxis, { capture: true, passive: true })
  byId('date-title').onclick = () => navigate(beijingClock().date)
  for (const [name, dir] of [
    ['prev', -1],
    ['next', 1],
  ])
    byId(name).onclick = () =>
      navigate(shift(state.calDate, dir * (state.calView === 'timeGridWeek' ? 7 : 1)))
  for (const [name, view] of [
    ['day', 'timeGridDay'],
    ['week', 'timeGridWeek'],
  ])
    byId(name).onclick = () => {
      state.calView = view
      const narrow = rail && view === 'timeGridWeek'
      byId('grid-wrap').classList.toggle('week-rail', narrow)
      byId('zone').textContent = narrow ? '左右滑动看整周' : '上海时间'
      calendar.changeView(view, state.calDate)
      calendar.updateSize()
      changeRange()
      requestAnimationFrame(pinAxis)
      if (narrow)
        requestAnimationFrame(() => {
          const column = byId('grid').querySelector('.fc-timegrid-col.fc-day-today')
          if (column) wrap.scrollLeft = column.getBoundingClientRect().left - 40
          pinAxis()
        })
    }
  function times(start, end) {
    const stamp = (d) => beijingFmt.format(d).replace(',', '')
    const a = stamp(start),
      b = stamp(end)
    const date = a.slice(0, 10)
    if (date !== b.slice(0, 10) && !(b.slice(-5) === '00:00' && shift(date, 1) === b.slice(0, 10)))
      throw Error('请在同一天内排期')
    return { date, start: a.slice(-5), end: date === b.slice(0, 10) ? b.slice(-5) : '24:00' }
  }
  function selectSlot(info) {
    if (info.allDay) {
      calendar.unselect()
      return
    }
    let when
    try {
      when = times(info.start, info.end)
    } catch (e) {
      toast(e.message)
      calendar.unselect()
      return
    }
    const pane = byId('form')
    pane.innerHTML = `<form><b>新建会议</b><p>${when.date}　${when.start} – ${when.end} · 上海</p><input aria-label="会议标题" required maxlength="120" placeholder="会议标题"><footer><button type="button" data-op="cancel">取消</button><button class="primary">创建会议</button></footer></form>`
    pane.querySelector('input').focus()
    pane.querySelector('form').onsubmit = async (e) => {
      e.preventDefault()
      const title = pane.querySelector('input').value.trim()
      if (!title) return
      const button = pane.querySelector('.primary')
      button.disabled = true
      if (await mutate({ op: 'create', title, ...when }, '会议已创建')) pane.replaceChildren()
      button.disabled = false
      calendar.unselect()
    }
  }
  async function move(info) {
    const e = info.event
    try {
      const change = e.allDay
        ? { date: e.startStr, timeStatus: 'allDay' }
        : {
            ...times(e.start, e.end || new Date(+e.start + 3600000)),
            minutes: Math.round(((+e.end || +e.start + 3600000) - e.start) / 60000),
            timeStatus: 'fixed',
          }
      await requestPanel('agenda.updateMeetingTime', { editKey: e.id, ...change, cancelled: false })
      await fetchData()
      toast('已更新本地时间')
    } catch {
      info.revert()
      toast('调整失败，请在同一天内排期')
    }
  }
  function renderCalendar() {
    if (!calendar) {
      state.calView = rail ? 'timeGridDay' : 'timeGridWeek'
      state.calDate = state.agenda.today
      calendar = new Calendar(byId('grid'), {
        plugins: [timeGrid, dayGrid, interaction, luxon],
        locale: zh,
        timeZone: 'Asia/Shanghai',
        initialDate: state.calDate,
        initialView: state.calView,
        firstDay: 1,
        headerToolbar: false,
        height: '100%',
        allDayText: '全天',
        nowIndicator: true,
        scrollTime: '08:00:00',
        scrollTimeReset: false,
        slotLabelFormat: { hour: '2-digit', minute: '2-digit', hour12: false },
        slotDuration: '00:30',
        snapDuration: '00:15',
        eventTimeFormat: { hour: '2-digit', minute: '2-digit', hour12: false },
        eventMinHeight: 20,
        dayHeaderContent: (arg) => {
          const stamp = beijingFmt.format(arg.date)
          return (
            '周' +
            '日一二三四五六'[new Date(stamp.slice(0, 10)).getUTCDay()] +
            ' ' +
            stamp.slice(5, 10).replace('-', '/')
          )
        },
        slotEventOverlap: false,
        editable: true,
        droppable: true,
        selectable: true,
        selectMirror: true,
        selectMinDistance: 3,
        selectAllow: (i) => !i.allDay,
        select: selectSlot,
        unselectCancel: '#form',
        eventClick: (info) => {
          state.selectedMeetingKey = info.event.id
          renderInspectorOnly()
        },
        eventDrop: move,
        eventResize: move,
        eventDidMount: (i) => {
          i.el.title = i.timeText + ' ' + i.event.title
        },
        eventContent: (i) => {
          const title = document.createElement('div')
          title.className = 'block-label'
          title.textContent = i.event.title || i.timeText
          const time = document.createElement('div')
          time.className = 'block-time'
          time.textContent = i.timeText
          return { domNodes: i.event.title && i.timeText ? [title, time] : [title] }
        },
        drop: (info) => {
          if (info.allDay) {
            toast('请拖入小时网格')
            return
          }
          const start = info.date
          const end = new Date(
            Math.min(
              +start + 3600000,
              Date.parse(shift(info.dateStr.slice(0, 10), 1) + 'T00:00:00+08:00'),
            ),
          )
          void mutate(
            { op: 'drop', key: info.draggedEl.dataset.drag, ...times(start, end) },
            '已排期，原截止信息保留',
          )
        },
      })
      calendar.render()
      changeRange()
    }
    const now = beijingClock()
    const events = buildCalendarEvents(state.agenda.days, now.date, now.time).map((e) =>
      e.allDay ? { ...e, start: e.start.slice(0, 10), end: shift(e.start.slice(0, 10), 1) } : e,
    )
    const fingerprint = JSON.stringify(events)
    if (lastEvents !== fingerprint) {
      lastEvents = fingerprint
      calendar.batchRendering(() => {
        calendar.getEventSources().forEach((s) => s.remove())
        calendar.addEventSource(events)
      })
      if (rail) requestAnimationFrame(pinAxis)
    }
  }
  function renderAll() {
    if (!state.agenda) return
    if (dragging) {
      pending = true
      return
    }
    renderRows()
    if (tab !== 'agenda') return
    renderCalendar()
    requestAnimationFrame(pinAxis)
    if (!document.activeElement?.matches('#flow input:focus,#flow select:focus'))
      renderFlowSection()
    if (
      !document.activeElement?.matches(
        '#cal-inspector-wrap input:focus,#cal-inspector-wrap select:focus',
      )
    )
      renderInspectorOnly()
    renderPolicyDrawer()
    byId('warning').textContent =
      state.error ||
      (remote?.calendar?.ok === false
        ? '飞书日历未连接，显示本地安排'
        : remote?.document?.changed
          ? '制度有更新'
          : remote?.document?.ok === false
            ? '制度暂不可用'
            : remote?.calendar?.warning || '')
  }
  async function syncRemote(force = false) {
    if (tab !== 'agenda' || !state.agenda || (!force && Date.now() - lastSync < 60000)) return
    const token = ++remoteSeq
    lastSync = Date.now()
    try {
      const data = await requestPanel('agenda.remote', { anchor, force }, { timeoutMs: 28000 })
      if (token !== remoteSeq) return
      remote = data
      await fetchData()
    } catch {
      if (token === remoteSeq) byId('warning').textContent = '远程日历暂不可用，已保留本地安排'
    }
  }
  async function fetchData(force = false) {
    const token = ++seq
    try {
      const a = await requestPanel(
        'plan.view',
        { anchor: anchor || beijingClock().date },
        { timeoutMs: 28000 },
      )
      if (token !== seq) return
      state.error = ''
      if (remote) {
        Object.assign(a, remote)
        const dates = a.days.map((d) => d.date)
        const events = a.days.flatMap((d) => d.meetings)
        const live = remote.remoteEvents.flatMap((m) => {
          const editKey = m.date + '/' + m.id,
            edit = a.userState.calendarEdits[editKey]
          if (edit?.cancelled) return []
          return [edit ? { ...m, ...edit, editKey, localEdited: true } : m]
        })
        a.days = group(events, live, dates)
      }
      state.agenda = a
      if (!restored) {
        restored = true
        showTab(a.tabs[surface] || 'chat')
      } else if (
        calendar &&
        state.calDate &&
        state.calDate === state.lastDay &&
        a.today !== state.lastDay
      )
        navigate(a.today)
      state.lastDay = a.today
      renderAll()
      if (tab === 'agenda') void syncRemote(force)
    } catch (e) {
      if (token !== seq) return
      state.error = '议程读取失败，稍后重试'
      if (!state.agenda) byId('deliveries').textContent = state.error
      byId('warning').textContent = state.error
      if (force) toast(state.error)
    }
  }
  new MutationObserver(() => {
    if (!byId('form').firstChild) calendar?.unselect()
  }).observe(byId('form'), { childList: true })
  const observer = new ResizeObserver(() => {
    calendar?.updateSize()
    pinAxis()
  })
  observer.observe(byId('grid-wrap'))
  const sortable = new Draggable(document.body, {
    itemSelector: '[data-drag]',
    minDistance: 5,
    eventData: (el) => ({ title: el.dataset.name, duration: '01:00', create: false }),
  })
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (e.target.closest('[data-drag],#grid')) dragging = true
    },
    true,
  )
  function release() {
    dragging = false
    if (pending) {
      pending = false
      requestAnimationFrame(renderAll)
    }
  }
  window.addEventListener('pointerup', release)
  window.addEventListener('pointercancel', release)
  const tabSub = orca.plugin.on('plan.tab', (p) => {
    if (p.key === surface && p.value !== tab) showTab(p.value)
  })
  const sub = orca.plugin.on('plan.changed', () => void fetchData())
  void fetchData()
  return {
    refresh: fetchData,
    dispose() {
      window.removeEventListener('resize', fitRows)
      observer.disconnect()
      tabSub.dispose()
      sub.dispose()
      calendar?.destroy()
      sortable.destroy()
    },
  }
}
