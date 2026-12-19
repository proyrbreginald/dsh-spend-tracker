/**
 * Pure cost estimation, session folding, and dashboard aggregation.
 *
 * This module has no Harness imports so Node tests can run it directly.
 * Folding follows the durable Session vocabulary: `request/context` and
 * `request/header` select the model route; `assistant/message` and
 * `assistant/attempt` carry the billed token usage; `turn/start` and
 * `turn/end` mark the user-visible turns.
 */

export const CURRENCY = 'CNY'
export const PRICING_UPDATED_AT = '2026-12-19'
export const PRICING_SOURCE_URL = 'https://api-docs.deepseek.com/zh-cn/quick_start/pricing/'
export const BEIJING_OFFSET_MINUTES = 480
export const DEFAULT_UTC_OFFSET_MINUTES = 480

/** Official CNY prices per one million tokens. Off-peak rates are half the peak rates. */
export const DEFAULT_PRICES = Object.freeze({
  'deepseek-flash': Object.freeze({
    cacheHit: Object.freeze({ peak: 0.04, offPeak: 0.02 }),
    cacheMiss: Object.freeze({ peak: 2, offPeak: 1 }),
    output: Object.freeze({ peak: 8, offPeak: 4 }),
  }),
  'deepseek-v4-pro': Object.freeze({
    cacheHit: Object.freeze({ peak: 0.3, offPeak: 0.15 }),
    cacheMiss: Object.freeze({ peak: 9, offPeak: 4.5 }),
    output: Object.freeze({ peak: 27, offPeak: 13.5 }),
  }),
})

const DEFAULT_ALIASES = Object.freeze({
  'deepseek-v4-flash': 'deepseek-flash',
  'deepseek-v4-flash-vision-exp': 'deepseek-flash',
})

/** Chinese public holidays for 2025-2027, when weekday peak hours do not apply. */
export const DEFAULT_HOLIDAYS = Object.freeze([
  // 2025
  '2025-01-01',
  '2025-01-28', '2025-01-29', '2025-01-30', '2025-01-31', '2025-02-01', '2025-02-02', '2025-02-03', '2025-02-04',
  '2025-04-04', '2025-04-05', '2025-04-06',
  '2025-05-01', '2025-05-02', '2025-05-03', '2025-05-04', '2025-05-05',
  '2025-05-31', '2025-06-01', '2025-06-02',
  '2025-10-01', '2025-10-02', '2025-10-03', '2025-10-04', '2025-10-05', '2025-10-06', '2025-10-07', '2025-10-08',
  // 2026
  '2026-01-01', '2026-01-02', '2026-01-03',
  '2026-02-15', '2026-02-16', '2026-02-17', '2026-02-18', '2026-02-19', '2026-02-20',
  '2026-02-21', '2026-02-22', '2026-02-23',
  '2026-04-04', '2026-04-05', '2026-04-06',
  '2026-05-01', '2026-05-02', '2026-05-03', '2026-05-04', '2026-05-05',
  '2026-06-19', '2026-06-20', '2026-06-21',
  '2026-09-25', '2026-09-26', '2026-09-27',
  '2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04', '2026-10-05', '2026-10-06', '2026-10-07',
  // 2027
  '2027-01-01', '2027-01-02', '2027-01-03',
  '2027-02-05', '2027-02-06', '2027-02-07', '2027-02-08', '2027-02-09', '2027-02-10', '2027-02-11', '2027-02-12', '2027-02-13',
  '2027-04-03', '2027-04-04', '2027-04-05',
  '2027-05-01', '2027-05-02', '2027-05-03', '2027-05-04', '2027-05-05',
  '2027-06-09', '2027-09-15',
  '2027-10-01', '2027-10-02', '2027-10-03', '2027-10-04', '2027-10-05', '2027-10-06', '2027-10-07',
])

const MODEL_LABELS = Object.freeze({
  'deepseek-flash': 'DeepSeek Flash',
  'deepseek-v4-pro': 'DeepSeek V4 Pro',
})

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/
const MAX_CACHE_ENTRIES = 2000

function finiteNonNegative(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new TypeError(`${name} must be a finite non-negative number`)
  }
  return value
}

function priceEntry(model, entry) {
  if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
    throw new TypeError(`prices.${model} must be an object`)
  }
  const result = {}
  for (const field of ['cacheHit', 'cacheMiss', 'output']) {
    const pair = entry[field]
    if (pair === null || typeof pair !== 'object' || Array.isArray(pair)) {
      throw new TypeError(`prices.${model}.${field} must be an object`)
    }
    result[field] = {
      peak: finiteNonNegative(pair.peak, `prices.${model}.${field}.peak`),
      offPeak: finiteNonNegative(pair.offPeak, `prices.${model}.${field}.offPeak`),
    }
  }
  return result
}

function readIntegerOption(value, fallback, min, max, name) {
  if (value === undefined) return fallback
  if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value) || value < min || value > max) {
    throw new TypeError(`${name} must be an integer between ${min} and ${max}`)
  }
  return value
}

/**
 * Validate and merge the plugin row configuration into resolved options.
 * @param config - optional plugin config (`prices`, `modelAliases`, `holidays`, `utcOffsetMinutes`, cache settings).
 * @returns resolved options consumed by every pure helper.
 */
export function resolveOptions(config = {}) {
  if (config === null || typeof config !== 'object' || Array.isArray(config)) {
    throw new TypeError('cost config must be an object')
  }
  const prices = {}
  for (const [model, entry] of Object.entries(DEFAULT_PRICES)) prices[model] = priceEntry(model, entry)
  if (config.prices !== undefined) {
    if (config.prices === null || typeof config.prices !== 'object' || Array.isArray(config.prices)) {
      throw new TypeError('prices must be an object keyed by model id')
    }
    for (const [model, entry] of Object.entries(config.prices)) {
      const key = model.trim().toLowerCase()
      if (key === '') throw new TypeError('prices cannot contain an empty model id')
      prices[key] = priceEntry(key, entry)
    }
  }
  const aliases = { ...DEFAULT_ALIASES }
  if (config.modelAliases !== undefined) {
    if (config.modelAliases === null || typeof config.modelAliases !== 'object' || Array.isArray(config.modelAliases)) {
      throw new TypeError('modelAliases must be an object')
    }
    for (const [alias, target] of Object.entries(config.modelAliases)) {
      if (typeof target !== 'string' || alias.trim() === '' || target.trim() === '') {
        throw new TypeError('modelAliases keys and values must be non-empty strings')
      }
      aliases[alias.trim().toLowerCase()] = target.trim().toLowerCase()
    }
  }
  let holidays
  if (config.holidays === undefined) {
    holidays = new Set(DEFAULT_HOLIDAYS)
  } else {
    if (!Array.isArray(config.holidays)) throw new TypeError('holidays must be an array of YYYY-MM-DD dates')
    holidays = new Set()
    for (const value of config.holidays) {
      if (typeof value !== 'string' || !DATE_KEY.test(value)) throw new TypeError(`invalid holiday date: ${String(value)}`)
      holidays.add(value)
    }
  }
  const utcOffsetMinutes = config.utcOffsetMinutes === undefined
    ? DEFAULT_UTC_OFFSET_MINUTES
    : readIntegerOption(config.utcOffsetMinutes, DEFAULT_UTC_OFFSET_MINUTES, -840, 840, 'utcOffsetMinutes')
  return {
    prices,
    aliases,
    holidays,
    utcOffsetMinutes,
    balanceCacheMs: readIntegerOption(config.balanceCacheMs, 60_000, 1_000, 3_600_000, 'balanceCacheMs'),
    scanCacheMs: readIntegerOption(config.scanCacheMs, 1_000, 0, 600_000, 'scanCacheMs'),
    balanceTimeoutMs: readIntegerOption(config.balanceTimeoutMs, 8_000, 100, 30_000, 'balanceTimeoutMs'),
  }
}

/**
 * Normalize a model id through the configured aliases.
 * @param model - model id from a request route or caller.
 * @param options - resolved options.
 * @returns canonical model id, or the lowercased input when no alias exists.
 */
function resolveAlias(model, aliases) {
  let key = typeof model === 'string' ? model.trim().toLowerCase() : ''
  if (key === '') return 'unknown'
  const seen = new Set()
  while (aliases[key] !== undefined && aliases[key] !== key && !seen.has(key)) {
    seen.add(key)
    key = aliases[key]
  }
  return key
}
export function normalizeModel(model, options) {
  return resolveAlias(model, options.aliases)
}

/**
 * @param model - canonical or alias model id.
 * @returns the display label used by the dashboard.
 */
export function displayModel(model) {
  return MODEL_LABELS[model] ?? model
}

/**
 * Resolve the price entry for a model, trying the canonical id first.
 * @param model - model id.
 * @param options - resolved options.
 * @returns the price entry, or null when the model is unpriced.
 */
export function priceFor(model, options) {
  const raw = typeof model === 'string' ? model.trim().toLowerCase() : ''
  if (raw === '') return null
  const canonical = resolveAlias(raw, options.aliases)
  return options.prices[canonical] ?? options.prices[raw] ?? null
}

/**
 * Split provider usage into disjoint billing buckets.
 * Reasoning tokens are already part of output tokens and are not added again.
 * @param usage - TokenUsage-like object from an assistant settlement.
 * @returns token buckets and their total.
 */
export function tokenBuckets(usage) {
  const count = (value) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0)
  const uncachedInputTokens = count(usage?.inputTokens)
  const cacheReadTokens = count(usage?.cacheReadTokens)
  const cacheWriteTokens = count(usage?.cacheWriteTokens)
  const outputTokens = count(usage?.outputTokens)
  return {
    uncachedInputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    outputTokens,
    totalTokens: uncachedInputTokens + cacheReadTokens + cacheWriteTokens + outputTokens,
  }
}

function localDateParts(ms, offsetMinutes) {
  return new Date(ms + offsetMinutes * 60_000)
}

/**
 * Format a local calendar date at the configured offset.
 * @param ms - Unix epoch milliseconds.
 * @param offsetMinutes - minutes east of UTC.
 * @returns YYYY-MM-DD.
 */
export function localDateKey(ms, offsetMinutes) {
  const date = localDateParts(ms, offsetMinutes)
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `${date.getUTCFullYear()}-${month}-${day}`
}

/**
 * @param ms - Unix epoch milliseconds.
 * @param offsetMinutes - minutes east of UTC.
 * @returns local hour 0-23.
 */
export function localHour(ms, offsetMinutes) {
  return localDateParts(ms, offsetMinutes).getUTCHours()
}

function shiftDateKey(key, deltaDays) {
  const [year, month, day] = key.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day + deltaDays))
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
}

/**
 * DeepSeek peak hours are Beijing weekdays 09:00-12:00 and 14:00-18:00, excluding Chinese public holidays.
 * @param ms - Unix epoch milliseconds of the request settlement.
 * @param options - resolved options, including the holiday set.
 * @returns whether peak pricing applies.
 */
export function isPeakTime(ms, options) {
  const date = localDateParts(ms, BEIJING_OFFSET_MINUTES)
  const key = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
  if (options.holidays.has(key)) return false
  const weekday = date.getUTCDay()
  if (weekday === 0 || weekday === 6) return false
  const minutes = date.getUTCHours() * 60 + date.getUTCMinutes()
  return (minutes >= 540 && minutes < 720) || (minutes >= 840 && minutes < 1080)
}

/**
 * Price one model settlement in CNY.
 * @param model - model id.
 * @param usage - TokenUsage-like object.
 * @param timeMs - request start time used to choose peak or off-peak pricing.
 * @param options - resolved options.
 * @returns cost in CNY, or null when the model has no configured price.
 */
export function costOfUsage(model, usage, timeMs, options) {
  const price = priceFor(model, options)
  if (price === null) return null
  const peak = isPeakTime(timeMs, options)
  const rate = (field) => (peak ? price[field].peak : price[field].offPeak)
  const buckets = tokenBuckets(usage)
  const cost = ((buckets.uncachedInputTokens + buckets.cacheWriteTokens) * rate('cacheMiss')
    + buckets.cacheReadTokens * rate('cacheHit')
    + buckets.outputTokens * rate('output')) / 1_000_000
  return Number.isFinite(cost) ? cost : null
}

function usageOf(event) {
  if (!event || typeof event !== 'object') return null
  if (event.type !== 'assistant/message' && event.type !== 'assistant/attempt') return null
  const data = event.data
  if (!data || typeof data !== 'object') return null
  if (event.type === 'assistant/message' && data.usage) return data.usage
  const stream = Array.isArray(data.stream) ? data.stream : []
  for (let index = stream.length - 1; index >= 0; index -= 1) {
    const item = stream[index]
    if (!item || typeof item !== 'object') continue
    if (item.type === 'chunk' && item.chunk && typeof item.chunk === 'object') {
      if (item.chunk.type === 'usage' && item.chunk.usage) return item.chunk.usage
      if (item.chunk.usage && typeof item.chunk.usage === 'object') return item.chunk.usage
      continue
    }
    if (item.type === 'usage' && item.usage) return item.usage
    if (item.usage && typeof item.usage === 'object') return item.usage
  }
  return null
}

function streamStartTime(stream) {
  if (!Array.isArray(stream)) return null
  let earliest = null
  for (const item of stream) {
    if (!item || typeof item !== 'object') continue
    const time = typeof item.time === 'number' && Number.isFinite(item.time)
      ? item.time
      : (typeof item.time0 === 'number' && Number.isFinite(item.time0) ? item.time0 : null)
    if (time !== null && (earliest === null || time < earliest)) earliest = time
  }
  return earliest
}

/**
 * Whether a session is a delegated subagent whose costs belong to its parent turn.
 * @param session - folded session or session header.
 * @returns true for subagent sessions.
 */
export function isSubagentSession(session) {
  const header = session?.header ?? session
  if (!header || typeof header !== 'object') return false
  return header.origin === 'subagent' || (typeof header.delegationDepth === 'number' && header.delegationDepth > 0)
}

/**
 * Fold one Session log into billed usage records, turn boundaries, and totals.
 * @param header - SessionHeader-like object.
 * @param events - committed Session events in sequence order.
 * @param options - resolved options.
 * @returns a JSON-safe analysis consumed by the aggregators.
 */
export function analyzeSession(header, events, options) {
  const safeHeader = {
    id: typeof header?.id === 'string' ? header.id : 'unknown',
    createdAt: typeof header?.createdAt === 'number' ? header.createdAt : 0,
  }
  for (const field of ['cwd', 'parentSession', 'origin', 'delegationDepth']) {
    if (header?.[field] !== undefined) safeHeader[field] = header[field]
  }
  const turnsByNumber = new Map()
  const ensureTurn = (number, time) => {
    if (typeof number !== 'number' || !Number.isFinite(number)) return null
    let row = turnsByNumber.get(number)
    if (row === undefined) {
      row = { turn: number, startTime: time, endTime: null, ownCost: 0, ownCalls: 0, ownTokens: 0, ownUnpriced: 0 }
      turnsByNumber.set(number, row)
    }
    return row
  }
  const records = []
  const stepStarts = new Map()
  const compactionStarts = new Map()
  let title = null
  let model = ''
  let provider = null
  let lastTime = safeHeader.createdAt
  const list = Array.isArray(events) ? events : []
  for (const event of list) {
    if (!event || typeof event !== 'object') continue
    const type = event.type
    const data = event.data && typeof event.data === 'object' ? event.data : {}
    const time = typeof event.time === 'number' && Number.isFinite(event.time) ? event.time : lastTime
    if (typeof event.time === 'number' && Number.isFinite(event.time)) lastTime = event.time
    if (type === 'request/header') {
      const config = data.header && typeof data.header === 'object' ? data.header.config : data.config
      if (config && typeof config === 'object') {
        if (typeof config.model === 'string' && config.model !== '') model = config.model
        if (typeof config.provider === 'string' && config.provider !== '') provider = config.provider
      }
    } else if (type === 'request/context') {
      if (typeof data.model === 'string' && data.model !== '') model = data.model
      if (typeof data.provider === 'string' && data.provider !== '') provider = data.provider
    } else if (type === 'session/title') {
      if (typeof data.title === 'string' && data.title.trim() !== '') title = data.title.trim()
    } else if (type === 'turn/start') {
      ensureTurn(data.turn, time)
    } else if (type === 'turn/end') {
      const row = ensureTurn(data.turn, time)
      if (row !== null && row.endTime === null) row.endTime = time
    } else if (type === 'step/start' || type === 'llm/retry-started') {
      if (typeof data.turn === 'number' && typeof data.step === 'number') {
        stepStarts.set(`${data.turn}:${data.step}`, time)
      }
    } else if (type === 'compaction/start') {
      if (typeof data.compactionId === 'string') {
        compactionStarts.set(data.compactionId, { time, turn: typeof data.turn === 'number' ? data.turn : null })
      }
    } else if (type === 'assistant/message' || type === 'assistant/attempt') {
      const usage = usageOf(event)
      if (usage === null) continue
      const rawModel = model === '' ? 'unknown' : model
      const normalizedModel = normalizeModel(rawModel, options)
      const turnNumber = typeof data.turn === 'number' ? data.turn : null
      const stepNumber = typeof data.step === 'number' ? data.step : null
      const stepStart = turnNumber !== null && stepNumber !== null ? stepStarts.get(`${turnNumber}:${stepNumber}`) : undefined
      const requestTime = typeof stepStart === 'number' ? stepStart : (streamStartTime(data.stream) ?? time)
      const cost = costOfUsage(rawModel, usage, requestTime, options)
      const buckets = tokenBuckets(usage)
      records.push({
        time: requestTime,
        model: normalizedModel,
        provider,
        turn: turnNumber,
        step: stepNumber,
        buckets,
        cost,
        priced: cost !== null,
      })
      const row = turnNumber === null ? null : ensureTurn(turnNumber, requestTime)
      if (row !== null) {
        row.ownCalls += 1
        row.ownTokens += buckets.totalTokens
        if (cost === null) row.ownUnpriced += 1
        else row.ownCost += cost
      }
    } else if (type === 'compaction/summary') {
      const usage = data.usage && typeof data.usage === 'object' ? data.usage : null
      if (usage === null) continue
      const info = typeof data.compactionId === 'string' ? compactionStarts.get(data.compactionId) : undefined
      const requestTime = info === undefined ? time : info.time
      const rawModel = typeof data.model === 'string' && data.model !== '' ? data.model : (model === '' ? 'unknown' : model)
      const rawProvider = typeof data.provider === 'string' && data.provider !== '' ? data.provider : provider
      const cost = costOfUsage(rawModel, usage, requestTime, options)
      const buckets = tokenBuckets(usage)
      const turnNumber = info !== undefined && typeof info.turn === 'number' ? info.turn : null
      records.push({
        time: requestTime,
        model: normalizeModel(rawModel, options),
        provider: rawProvider,
        turn: turnNumber,
        step: null,
        buckets,
        cost,
        priced: cost !== null,
      })
      const row = turnNumber === null ? null : ensureTurn(turnNumber, requestTime)
      if (row !== null) {
        row.ownCalls += 1
        row.ownTokens += buckets.totalTokens
        if (cost === null) row.ownUnpriced += 1
        else row.ownCost += cost
      }
    }
  }
  const turns = [...turnsByNumber.values()].sort((left, right) => (left.startTime - right.startTime) || (left.turn - right.turn))
  let totalCost = 0
  let totalTokens = 0
  let unpricedCalls = 0
  for (const record of records) {
    totalTokens += record.buckets.totalTokens
    if (record.cost === null) unpricedCalls += 1
    else totalCost += record.cost
  }
  return {
    id: safeHeader.id,
    header: safeHeader,
    title,
    records,
    turns,
    totalCost,
    totalTokens,
    calls: records.length,
    unpricedCalls,
  }
}

function conversationRoot(session, byId) {
  let current = session
  const seen = new Set([session.id])
  while (isSubagentSession(current)) {
    const parentId = current.header?.parentSession
    if (typeof parentId !== 'string' || parentId === '' || !byId.has(parentId) || seen.has(parentId)) break
    seen.add(parentId)
    current = byId.get(parentId)
  }
  return current.id
}

function emptyPeriodSummary() {
  return { cost: 0, calls: 0, unpricedCalls: 0, tokens: 0, promptTokens: 0, cacheReadTokens: 0, sessions: 0, cacheHitRate: 0 }
}

function summarizePeriod(entries, keys, options, byId) {
  const keySet = new Set(keys)
  const summary = emptyPeriodSummary()
  const models = new Map()
  const sessions = new Map()
  const rootIds = new Set()
  for (const entry of entries) {
    if (!keySet.has(entry.dateKey)) continue
    const { record, rootId } = entry
    summary.calls += 1
    summary.tokens += record.buckets.totalTokens
    summary.promptTokens += record.buckets.uncachedInputTokens + record.buckets.cacheReadTokens + record.buckets.cacheWriteTokens
    summary.cacheReadTokens += record.buckets.cacheReadTokens
    if (record.cost === null) summary.unpricedCalls += 1
    else summary.cost += record.cost
    rootIds.add(rootId)
    let model = models.get(record.model)
    if (model === undefined) {
      model = { model: record.model, label: displayModel(record.model), cost: 0, calls: 0, tokens: 0, unpricedCalls: 0 }
      models.set(record.model, model)
    }
    model.calls += 1
    model.tokens += record.buckets.totalTokens
    if (record.cost === null) model.unpricedCalls += 1
    else model.cost += record.cost
    let session = sessions.get(rootId)
    if (session === undefined) {
      const root = byId.get(rootId)
      session = {
        sessionId: rootId,
        title: root?.title ?? null,
        cwd: root?.header?.cwd ?? null,
        cost: 0,
        calls: 0,
        tokens: 0,
        unpricedCalls: 0,
      }
      sessions.set(rootId, session)
    }
    session.calls += 1
    session.tokens += record.buckets.totalTokens
    if (record.cost === null) session.unpricedCalls += 1
    else session.cost += record.cost
  }
  summary.sessions = rootIds.size
  summary.cacheHitRate = summary.promptTokens > 0 ? summary.cacheReadTokens / summary.promptTokens : 0
  summary.models = [...models.values()].sort((left, right) => (right.cost - left.cost) || (right.calls - left.calls) || left.model.localeCompare(right.model))
  summary.topSessions = [...sessions.values()]
    .sort((left, right) => (right.cost - left.cost) || (right.calls - left.calls) || left.sessionId.localeCompare(right.sessionId))
    .slice(0, 5)
  return {
    from: keys[0],
    to: keys[keys.length - 1],
    ...summary,
  }
}

/**
 * Aggregate folded sessions into today, last-7-day, and last-30-day statistics
 * with daily and hourly series, model breakdowns, and top conversations.
 * Costs are assigned to the calendar day of each settled model call.
 * @param sessions - outputs of {@link analyzeSession}.
 * @param options - resolved options.
 * @param nowMs - current Unix epoch milliseconds.
 * @returns JSON-safe dashboard statistics.
 */
export function aggregateSessions(sessions, options, nowMs = Date.now()) {
  const byId = new Map()
  for (const session of sessions) byId.set(session.id, session)
  const offset = options.utcOffsetMinutes
  const entries = []
  for (const session of sessions) {
    const rootId = conversationRoot(session, byId)
    for (const record of session.records) {
      entries.push({ record, rootId, dateKey: localDateKey(record.time, offset) })
    }
  }
  const todayKey = localDateKey(nowMs, offset)
  const last7 = []
  const last30 = []
  for (let index = 29; index >= 0; index -= 1) {
    const key = shiftDateKey(todayKey, -index)
    last30.push(key)
    if (index < 7) last7.push(key)
  }
  const periodKeys = {
    today: [todayKey],
    week: last7,
    month: last30,
  }
  const periods = {
    today: summarizePeriod(entries, periodKeys.today, options, byId),
    week: summarizePeriod(entries, periodKeys.week, options, byId),
    month: summarizePeriod(entries, periodKeys.month, options, byId),
  }
  const dailyMap = new Map(last30.map((date) => [date, { date, cost: 0, calls: 0, tokens: 0, unpricedCalls: 0 }]))
  const hourly = Array.from({ length: 24 }, (_, hour) => ({ hour, cost: 0, calls: 0, tokens: 0, unpricedCalls: 0 }))
  for (const entry of entries) {
    const bucket = dailyMap.get(entry.dateKey)
    if (bucket !== undefined) {
      bucket.calls += 1
      bucket.tokens += entry.record.buckets.totalTokens
      if (entry.record.cost === null) bucket.unpricedCalls += 1
      else bucket.cost += entry.record.cost
    }
    if (entry.dateKey === todayKey) {
      const hour = localHour(entry.record.time, offset)
      const hourBucket = hourly[hour]
      hourBucket.calls += 1
      hourBucket.tokens += entry.record.buckets.totalTokens
      if (entry.record.cost === null) hourBucket.unpricedCalls += 1
      else hourBucket.cost += entry.record.cost
    }
  }
  return {
    generatedAt: nowMs,
    currency: CURRENCY,
    estimated: true,
    pricingUpdatedAt: PRICING_UPDATED_AT,
    pricingSourceUrl: PRICING_SOURCE_URL,
    timezoneOffsetMinutes: offset,
    periods,
    daily: [...dailyMap.values()],
    hourly,
  }
}

function findTurnRow(rows, time) {
  if (rows.length === 0) return null
  let containing = null
  for (const row of rows) {
    if (row.startTime <= time && (row.endTime === null || time <= row.endTime)) {
      if (containing === null || row.startTime > containing.startTime) containing = row
    }
  }
  if (containing !== null) return containing
  let previous = null
  for (const row of rows) {
    if (row.startTime <= time && (previous === null || row.startTime > previous.startTime)) previous = row
  }
  if (previous !== null) return previous
  return rows[0]
}

/**
 * Build the per-turn costs for one session, including costs incurred by its subagent descendants.
 * @param sessions - outputs of {@link analyzeSession} for all known sessions.
 * @param sessionId - target session id.
 * @param nowMs - current Unix epoch milliseconds (reserved for callers; unused in the fold).
 * @returns per-turn costs with cumulative totals, or null when the session is unknown.
 */
export function buildSessionCost(sessions, sessionId) {
  const byId = new Map()
  for (const session of sessions) byId.set(session.id, session)
  const target = byId.get(sessionId)
  if (target === undefined) return null
  const included = new Set([target.id])
  for (const session of sessions) {
    if (session.id === target.id || !isSubagentSession(session)) continue
    let current = session
    const seen = new Set([session.id])
    while (isSubagentSession(current)) {
      const parentId = current.header?.parentSession
      if (typeof parentId !== 'string' || parentId === '' || seen.has(parentId)) break
      seen.add(parentId)
      if (parentId === target.id) {
        included.add(session.id)
        break
      }
      const parent = byId.get(parentId)
      if (parent === undefined) break
      current = parent
    }
  }
  const rows = new Map()
  const ensureRow = (turn, startTime, endTime = null) => {
    let row = rows.get(turn)
    if (row === undefined) {
      row = { turn, startTime, endTime, cost: 0, calls: 0, tokens: 0, unpricedCalls: 0 }
      rows.set(turn, row)
    } else {
      if (startTime < row.startTime) row.startTime = startTime
      if (endTime !== null && (row.endTime === null || endTime > row.endTime)) row.endTime = endTime
    }
    return row
  }
  for (const turn of target.turns) ensureRow(turn.turn, turn.startTime, turn.endTime)
  const addToRow = (row, record) => {
    row.calls += 1
    row.tokens += record.buckets.totalTokens
    if (record.cost === null) row.unpricedCalls += 1
    else row.cost += record.cost
  }
  for (const record of target.records) {
    const turn = record.turn === null ? 0 : record.turn
    const row = ensureRow(turn, record.time, record.time)
    addToRow(row, record)
  }
  const sortedRows = [...rows.values()].sort((left, right) => (left.startTime - right.startTime) || (left.turn - right.turn))
  let totalCost = 0
  let calls = 0
  let tokens = 0
  let unpricedCalls = 0
  for (const session of sessions) {
    if (!included.has(session.id)) continue
    for (const record of session.records) {
      calls += 1
      tokens += record.buckets.totalTokens
      if (record.cost === null) unpricedCalls += 1
      else totalCost += record.cost
      if (session.id === target.id) continue
      const row = findTurnRow(sortedRows, record.time)
      if (row !== null) addToRow(row, record)
    }
  }
  let cumulative = 0
  const turns = sortedRows.map((row) => {
    cumulative += row.cost
    return {
      turn: row.turn,
      startTime: row.startTime,
      endTime: row.endTime,
      cost: row.cost,
      cumulativeCost: cumulative,
      calls: row.calls,
      tokens: row.tokens,
      unpricedCalls: row.unpricedCalls,
    }
  })
  return {
    sessionId: target.id,
    title: target.title,
    turns,
    totalCost,
    totalTokens: tokens,
    calls,
    unpricedCalls,
  }
}

/**
 * Remove folded sessions that are no longer present from a scanner cache.
 * @param cache - mutable Map keyed by session id.
 * @param seen - current session ids.
 */
export function pruneAnalysisCache(cache, seen) {
  for (const id of cache.keys()) {
    if (!seen.has(id)) cache.delete(id)
  }
  while (cache.size > MAX_CACHE_ENTRIES) {
    const first = cache.keys().next().value
    cache.delete(first)
  }
}
