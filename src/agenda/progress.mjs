// Only split at report boundaries. Times mentioned inside an update (e.g.
// “下午 14:00 开始”) and version strings belong to that update.
const stamp =
  /(?:^|[\n。；;！？]|[ \t]+(?=\d{1,2}:\d{2}\s*巡检|\d{1,2}\/\d{1,2}\s*早会))\s*((?:(?:\d{4}[-/])?\d{1,2}[-/]\d{1,2}\s+)?(?:[01]?\d|2[0-3]):[0-5]\d(?:[–—~-](?:[01]?\d|2[0-3]):[0-5]\d)?|(?:\d{4}[-/])?\d{1,2}[-/]\d{1,2}(?=\s*(?:早会|晨会|周会|会议|巡检|复盘|更新)))(?:\s*(巡检|早会|晨会|周会|会议|复盘|更新)\s*[：:]?|[ \t：:]+)/gu
function unchanged(text) {
  const change =
    /已(?:经)?(?:完成|交付|落盘|确认|定稿|通过|上线|提交|修复|发布|更新|解决|拍板|收到|发出)|(?:测试|校验|核验|复测|验收|审核|核对|检查|复核|验证)(?:已)?(?:完成|通过|失败|未通过|未过)|新增|补充建议|决定|改为|结论[：:]|确认采用|最终确定/
  return (
    !change.test(text) &&
    /仍(?:未|无|待|没)|尚未|暂无|没有新|无(?:新进展|变化|更新|完成证据)|未(?:拍板|确认|更新|完成)|运行失败|维持原状/.test(
      text,
    )
  )
}
export function parseProgress(notes) {
  const raw = String(notes ?? '').trim()
  const matches = [...raw.matchAll(stamp)]
  const background = raw.slice(0, matches[0]?.index ?? raw.length).trim()
  const entries = matches.flatMap((m, i) => {
    const text = raw.slice(m.index + m[0].length, matches[i + 1]?.index ?? raw.length).trim()
    return text ? [{ time: m[1], kind: m[2] || '', text, idle: unchanged(text), count: 1 }] : []
  })
  // Backfilled reports can follow a later one. Sort within each day, treating
  // a backward jump over twelve hours as midnight. Date-only reports anchor a new block.
  let prior = -1,
    block = 0
  const ranks = new Map()
  for (const entry of entries) {
    const hhmm = entry.time.match(/(\d{1,2}):(\d{2})/)
    const minutes = hhmm ? Number(hhmm[1]) * 60 + Number(hhmm[2]) : -1
    if (minutes < 0 || prior - minutes > 720 || /[-/]\d{1,2}\s/.test(entry.time)) block++
    ranks.set(entry, block * 1440 + minutes)
    prior = minutes
  }
  entries.sort((a, b) => ranks.get(a) - ranks.get(b))
  const latest = [...entries].reverse().find((e) => !e.idle) || entries.at(-1)
  const history = []
  let run
  for (const item of entries) {
    if (item === latest) {
      run = null
      continue
    }
    if (
      item.idle &&
      run &&
      item.kind === run.kind &&
      Math.floor(ranks.get(item) / 1440) === run.block
    ) {
      run.end = item.time
      run.count++
    } else {
      history.push({ ...item, end: item.time, block: Math.floor(ranks.get(item) / 1440) })
      run = item.idle ? history.at(-1) : null
    }
  }
  return { background, latest, history: history.reverse(), total: Math.max(0, entries.length - 1) }
}

export function origin(task) {
  const source = task?.source || ''
  if (!task) return ['群聊', '群聊 · 手动加入或到期待办']
  if (/手工|手动|^主人/.test(source)) return ['手工', source]
  if (/巡检/.test(source)) return ['巡检', source]
  if (/纪要|会议|早会|周会/.test(source) || task.linkedMeetingId)
    return ['会议', source || '会议纪要']
  if (/群聊|群消息|群/.test(source)) return ['群聊', source]
  return ['议程', source || '议程导入 · 未标明来源']
}
