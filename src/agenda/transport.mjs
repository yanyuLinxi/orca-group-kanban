// Orca validates structured values, not their JSON.stringify representation.
// Keep ordinary replies backwards compatible. Large snapshots travel in pieces
// of the same immutable JSON string so a concurrent update cannot skip a task.
const CHUNK = 128 * 1024 // UTF-16 units, at most 384 KiB of UTF-8

export function registerJsonHandlers(panels) {
  const pending = new Map()
  let nextId = Date.now()

  function page({ id, index }) {
    const json = pending.get(id)
    if (!json || !Number.isInteger(index) || index < 0 || index * CHUNK >= json.length) {
      throw Error('议程快照已失效，请刷新')
    }
    const chunk = json.slice(index * CHUNK, (index + 1) * CHUNK)
    const pages = Math.ceil(json.length / CHUNK)
    if (index + 1 === pages) pending.delete(id)
    return { snapshotId: id, pages, chunk }
  }
  panels.handle('agenda.page', page)

  return (name, handler) =>
    panels.handle(name, async (input, context) => {
      const value = await handler(input, context)
      const depths = new WeakMap()
      let objects = 0,
        fields = 0,
        maxDepth = 0
      const json = JSON.stringify(value ?? null, function (_, v) {
        fields++
        if (v && typeof v === 'object') {
          objects++
          const depth = (depths.get(this) ?? 0) + 1
          depths.set(v, depth)
          maxDepth = Math.max(maxDepth, depth)
        }
        return v
      })
      // Allow headroom below Orca's 1 MiB, 10,000 objects and depth 100 limits.
      if (
        objects < 9000 &&
        maxDepth < 95 &&
        new TextEncoder().encode(json).length + fields * 12 < 1000000
      ) {
        return JSON.parse(json)
      }
      // Bound memory even if a panel closes halfway through a read.
      if (pending.size >= 4) pending.delete(pending.keys().next().value)
      const id = ++nextId
      pending.set(id, json)
      return page({ id, index: 0 })
    })
}

// The host validates the structured input before invoking the worker. Omit
// absent object properties, but never coerce invalid array entries to null:
// null is a meaningful command (for example, restore a previously absent item).
export function requestInput(input) {
  if (input === null || ['string', 'boolean'].includes(typeof input) || Number.isFinite(input))
    return input
  if (Array.isArray(input)) return Array.from(input, requestInput)
  if (input && typeof input === 'object' && Object.getPrototypeOf(input) === Object.prototype)
    return Object.fromEntries(
      Object.entries(input)
        .filter(([, value]) => value !== undefined)
        .map(([key, value]) => [key, requestInput(value)]),
    )
  throw Error('请检查提交内容，刷新后重试')
}

export function actionError(error) {
  const text = String(error?.message ?? error)
  if (/invalid input|invalid_params/i.test(text)) return '提交内容无效，请刷新后重试'
  if (/terminal|派发终端/i.test(text)) return '无法派发，请确认 Home 工作区已打开'
  if (/timeout|超时|回执/i.test(text)) return '未确认结果，请先检查目标状态，避免重复提交'
  if (/bot.*not found|unknown bot|no bot named|chat.*closed|找不到助手/i.test(text))
    return '接收目标不可用，请刷新后重新选择'
  if (/^[\u4e00-\u9fff][\u4e00-\u9fff，。、或 ]{1,70}$/.test(text)) return text
  return '操作未确认，请检查目标和连接状态后再试'
}

export async function requestJson(request, name, input, options) {
  const reply = await request(name, requestInput(input), options)
  if (!reply?.snapshotId) return reply
  const { snapshotId: id, pages, chunk } = reply
  const parts = [chunk]
  for (let index = 1; index < pages; index++) {
    const part = await request('agenda.page', { id, index }, options)
    if (part.snapshotId !== id || part.pages !== pages) throw Error('议程快照已变化，请刷新')
    parts.push(part.chunk)
  }
  return JSON.parse(parts.join(''))
}
