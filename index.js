/**
 * Host half of dsh-spend-tracker.
 *
 * Reads committed Session logs (live and stored), folds model usage into CNY
 * estimates, serves per-turn and dashboard statistics over exact same-origin
 * routes, and adds the signed-in DeepSeek account balance when available.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  CURRENCY,
  aggregateSessions,
  analyzeSession,
  buildSessionCost,
  pruneAnalysisCache,
  resolveOptions,
} from './lib/cost.js'

export const name = 'dsh-spend-tracker'
export const inject = ['sessionPersistence', 'sessions']

const ROUTE_BASE = '/plugins/dsh-spend-tracker'
const FALLBACK_DSH_VERSION = '0.3.0-rc.4'
const MAX_SESSION_ID_LENGTH = 256

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

function warn(ctx, message) {
  try {
    ctx.logger?.warn?.(`[dsh-spend-tracker] ${message}`)
  } catch {
    // Logging must never turn a statistics read into a failure.
  }
}

function detectDshVersion() {
  const installDir = process.env.DSH_INSTALL_DIR
  if (typeof installDir !== 'string' || installDir === '') return FALLBACK_DSH_VERSION
  try {
    const manifest = JSON.parse(readFileSync(join(installDir, 'package.json'), 'utf8'))
    return typeof manifest?.version === 'string' && manifest.version !== '' ? manifest.version : FALLBACK_DSH_VERSION
  } catch {
    return FALLBACK_DSH_VERSION
  }
}

function sendJson(res, status, value) {
  if (res.writableEnded) return
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  res.end(JSON.stringify(value))
}

/** Require our own header and same-origin Fetch Metadata; authentication remains the Host's job. */
function trustedRequest(req) {
  if (req.headers['x-dsh-spend-tracker'] !== '1') return false
  const site = req.headers['sec-fetch-site']
  if (site !== undefined && site !== 'same-origin' && site !== 'none') return false
  const origin = req.headers.origin
  if (origin !== undefined) {
    try {
      if (new URL(origin).host.toLowerCase() !== String(req.headers.host ?? '').toLowerCase()) return false
    } catch {
      return false
    }
  }
  return true
}

function requestLocale(req) {
  const value = String(req.headers['accept-language'] ?? '')
  return /^en\b/i.test(value.trim()) ? 'en-US' : 'zh-CN'
}

function parseOffset(value) {
  if (value === null || value === '') return null
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed < -840 || parsed > 840) return null
  return parsed
}

function isSafeSessionId(value) {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= MAX_SESSION_ID_LENGTH
    && !value.includes('/')
    && !value.includes('\\')
    && !value.includes('\0')
}

/**
 * Install the statistics routes.
 * @param ctx - Host plugin context.
 * @param config - optional pricing, timezone, holiday, and cache overrides.
 */
export function apply(ctx, config = {}) {
  const options = resolveOptions(config ?? {})
  const dshVersion = detectDshVersion()
  const analyses = new Map()
  let scanInFlight = null
  let lastScan = null
  let balanceCache = null
  let balanceQuerySequence = 0

  const readAllSessions = async () => {
    let stored = []
    let listFailed = false
    let liveList = []
    try {
      liveList = ctx.sessions.list()
    } catch (error) {
      listFailed = true
      warn(ctx, `live session listing failed: ${errorMessage(error)}`)
    }
    const live = new Map((Array.isArray(liveList) ? liveList : []).map(session => [session.id, session]))
    try {
      stored = await ctx.sessionPersistence.list()
    } catch (error) {
      listFailed = true
      warn(ctx, `session listing failed: ${errorMessage(error)}`)
    }
    const seen = new Set(live.keys())
    const folded = []
    let skipped = 0
    const persistenceIdentity = String(ctx.sessionPersistence.identity ?? '')
    for (const snapshot of Array.isArray(stored) ? stored : []) {
      const id = snapshot?.header?.id
      if (typeof id !== 'string' || id === '') continue
      seen.add(id)
      if (live.has(id)) continue
      const key = `stored:${persistenceIdentity}:${String(snapshot.revision)}`
      const cached = analyses.get(id)
      if (cached !== undefined && cached.key === key) {
        folded.push(cached.analysis)
        continue
      }
      try {
        const handle = await ctx.sessionPersistence.open(id, 'read')
        try {
          const read = await handle.read()
          const analysis = analyzeSession(snapshot.header, read.events, options)
          analyses.set(id, { key, analysis })
          folded.push(analysis)
        } finally {
          await handle.close()
        }
      } catch (error) {
        skipped += 1
        warn(ctx, `skipped stored session ${id}: ${errorMessage(error)}`)
      }
    }
    for (const session of live.values()) {
      const beforeSeq = typeof session.seq === 'number' ? session.seq : null
      if (beforeSeq !== null) {
        const cached = analyses.get(session.id)
        if (cached !== undefined && cached.key === `live:${beforeSeq}`) {
          folded.push(cached.analysis)
          continue
        }
      }
      try {
        const events = await session.readEvents()
        const lastSeq = events.length > 0 ? events[events.length - 1]?.seq : -1
        const key = beforeSeq !== null && events.length === beforeSeq
          ? `live:${beforeSeq}`
          : `live:${events.length}:${String(lastSeq)}`
        const cached = analyses.get(session.id)
        if (cached !== undefined && cached.key === key) {
          folded.push(cached.analysis)
          continue
        }
        const analysis = analyzeSession(session.header, events, options)
        analyses.set(session.id, { key, analysis })
        folded.push(analysis)
      } catch (error) {
        skipped += 1
        warn(ctx, `skipped live session ${session.id}: ${errorMessage(error)}`)
      }
    }
    pruneAnalysisCache(analyses, seen)
    return { analyses: folded, skipped, listFailed }
  }

  const scan = async (force) => {
    const now = Date.now()
    if (!force && lastScan !== null && now - lastScan.at <= options.scanCacheMs) return lastScan.value
    if (scanInFlight !== null) {
      if (!force) return scanInFlight
      // A forced read (manual refresh or a freshly completed turn) must not join a scan that began before the change.
      await scanInFlight
    }
    const request = readAllSessions().then((value) => {
      lastScan = { at: Date.now(), value }
      return value
    }).finally(() => {
      scanInFlight = null
    })
    scanInFlight = request
    return request
  }

  const getBalance = async (force, locale, timezoneOffsetSeconds) => {
    const now = Date.now()
    if (!force && balanceCache !== null && now - balanceCache.at <= options.balanceCacheMs) {
      return { ...balanceCache.value, cached: true, stale: false }
    }
    const account = ctx.get('deepseekAccount')
    if (account === undefined || typeof account.getBalance !== 'function') {
      return { status: 'unavailable', normalWallets: [], bonusWallets: [], fetchedAt: null, cached: false, stale: false }
    }
    const query = (async () => {
      try {
        const state = await account.getState()
        if (state?.status !== 'credential-stored') {
          return { status: 'signed-out', normalWallets: [], bonusWallets: [], fetchedAt: Date.now() }
        }
        const result = await account.getBalance({
          version: dshVersion,
          locale,
          timezoneOffsetSeconds,
        })
        if (result === null) {
          return { status: 'signed-out', normalWallets: [], bonusWallets: [], fetchedAt: Date.now() }
        }
        if (result?.status !== 'ready') {
          return { status: 'failed', normalWallets: [], bonusWallets: [], fetchedAt: Date.now() }
        }
        return {
          status: 'ready',
          normalWallets: Array.isArray(result.value) ? result.value : [],
          bonusWallets: Array.isArray(result.bonusWallets) ? result.bonusWallets : [],
          fetchedAt: Date.now(),
        }
      } catch (error) {
        warn(ctx, `balance read failed: ${errorMessage(error)}`)
        return { status: 'failed', normalWallets: [], bonusWallets: [], fetchedAt: Date.now() }
      }
    })()
    const querySequence = ++balanceQuerySequence
    void query.then((value) => {
      if (querySequence === balanceQuerySequence) balanceCache = { at: Date.now(), value }
    })
    let timer
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => { resolve(null) }, options.balanceTimeoutMs)
      timer.unref?.()
    })
    const value = await Promise.race([query, timeout])
    clearTimeout(timer)
    if (value === null) {
      if (balanceCache !== null) return { ...balanceCache.value, cached: true, stale: true }
      return { status: 'failed', normalWallets: [], bonusWallets: [], fetchedAt: null, cached: false, stale: false }
    }
    return { ...value, cached: false, stale: false }
  }

  const handleRequest = async (req, res, peer) => {
    try {
      if (peer?.principal?.kind !== 'owner') {
        sendJson(res, 403, { ok: false, code: 'forbidden' })
        return
      }
      if (!trustedRequest(req)) {
        sendJson(res, 403, { ok: false, code: 'forbidden' })
        return
      }
      if ((req.method ?? '').toUpperCase() !== 'GET') {
        res.setHeader('allow', 'GET')
        sendJson(res, 405, { ok: false, code: 'method' })
        return
      }
      const url = new URL(req.url ?? '/', 'http://localhost')
      if (url.pathname === `${ROUTE_BASE}/stats`) {
        const force = url.searchParams.get('force') === '1'
        const forceBalance = url.searchParams.get('forceBalance') === '1' || force
        const offset = parseOffset(url.searchParams.get('offset'))
        const timezoneOffsetSeconds = offset === null ? -new Date().getTimezoneOffset() * 60 : offset * 60
        const [scanned, balance] = await Promise.all([
          scan(force),
          getBalance(forceBalance, requestLocale(req), timezoneOffsetSeconds),
        ])
        const requestOptions = offset === null ? options : { ...options, utcOffsetMinutes: offset }
        const stats = aggregateSessions(scanned.analyses, requestOptions, Date.now())
        sendJson(res, 200, {
          ok: true,
          ...stats,
          scannedSessions: scanned.analyses.length,
          skippedSessions: scanned.skipped,
          listFailed: scanned.listFailed,
          balance,
        })
        return
      }
      if (url.pathname === `${ROUTE_BASE}/session`) {
        const sessionId = url.searchParams.get('sessionId') ?? ''
        if (!isSafeSessionId(sessionId)) {
          sendJson(res, 400, { ok: false, code: 'bad-request' })
          return
        }
        const scanned = await scan(true)
        const cost = buildSessionCost(scanned.analyses, sessionId)
        if (cost === null) {
          sendJson(res, 404, { ok: false, code: 'not-found' })
          return
        }
        sendJson(res, 200, {
          ok: true,
          generatedAt: Date.now(),
          currency: CURRENCY,
          estimated: true,
          ...cost,
        })
        return
      }
      sendJson(res, 404, { ok: false, code: 'not-found' })
    } catch (error) {
      warn(ctx, `request failed: ${errorMessage(error)}`)
      if (!res.writableEnded) sendJson(res, 500, { ok: false, code: 'internal' })
    }
  }

  ctx.effect(() => ctx.on('deepseek-account/signed-out', () => { balanceCache = null }), 'dsh-spend-tracker: balance cache')
  ctx.effect(() => ctx.on('credentials/record-updated', () => { balanceCache = null }), 'dsh-spend-tracker: credential cache')
  ctx.inject(['webServer'], (webCtx) => {
    for (const suffix of ['/stats', '/session']) {
      webCtx.effect(
        () => webCtx.webServer.register({
          kind: 'exact',
          path: `${ROUTE_BASE}${suffix}`,
          auth: 'required',
          handler: handleRequest,
        }),
        `dsh-spend-tracker: route ${suffix}`,
      )
    }
  })
}
