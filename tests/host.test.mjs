import assert from 'node:assert/strict'
import { test } from 'node:test'
import { apply } from '../index.js'
import { costOfUsage, resolveOptions } from '../lib/cost.js'

const options = resolveOptions()
const NOW = Date.now()
const TURN_START = NOW - 60_000
const LIVE_USAGE = NOW - 30_000
const CHILD_USAGE = NOW - 40_000
const TURN_END = NOW - 10_000

function liveEvents() {
  return [
    { type: 'session/title', time: TURN_START, data: { title: 'Live session' } },
    { type: 'request/context', time: TURN_START, data: { provider: 'deepseek-account', model: 'deepseek-flash' } },
    { type: 'turn/start', time: TURN_START, data: { turn: 1 } },
    { type: 'assistant/message', time: LIVE_USAGE, data: { turn: 1, step: 1, usage: { outputTokens: 1_000_000 } } },
    { type: 'turn/end', time: TURN_END, data: { turn: 1 } },
  ]
}

function childEvents() {
  return [
    { type: 'request/context', time: TURN_START, data: { provider: 'deepseek-account', model: 'deepseek-flash' } },
    { type: 'turn/start', time: TURN_START + 5_000, data: { turn: 1 } },
    { type: 'assistant/message', time: CHILD_USAGE, data: { turn: 1, step: 1, usage: { outputTokens: 1_000_000 } } },
    { type: 'turn/end', time: TURN_END - 5_000, data: { turn: 1 } },
  ]
}

const liveCost = costOfUsage('deepseek-flash', { outputTokens: 1_000_000 }, LIVE_USAGE, options)
const childCost = costOfUsage('deepseek-flash', { outputTokens: 1_000_000 }, CHILD_USAGE, options)
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`)

function makeRes() {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    writableEnded: false,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value },
    writeHead(status, headers) {
      this.statusCode = status
      for (const [name, value] of Object.entries(headers || {})) this.headers[name.toLowerCase()] = value
    },
    end(chunk) {
      this.body = chunk === undefined ? '' : String(chunk)
      this.writableEnded = true
    },
  }
}

function createHarness(input = {}) {
  const live = input.live || []
  const stored = input.stored || []
  const failingStoredIds = new Set(input.failingStoredIds || [])
  const liveListError = input.liveListError === true
  const account = input.account
  const routes = new Map()
  const warnings = []
  const counts = { storedList: 0, open: 0, close: 0, liveRead: 0, accountState: 0, balance: 0 }
  const webServer = {
    register(route) {
      routes.set(route.path, route)
      return () => { routes.delete(route.path) }
    },
  }
  const ctx = {
    logger: { warn: (...args) => warnings.push(args.join(' ')) },
    sessions: {
      list: () => {
        if (liveListError) throw new Error('live list failed')
        return live.map((entry) => ({
        id: entry.id,
        header: entry.header,
        seq: entry.events.length,
        readEvents: async () => {
          counts.liveRead += 1
          return entry.events.slice()
        },
        }))
      },
    },
    sessionPersistence: {
      list: async () => {
        counts.storedList += 1
        return stored.map((entry) => entry.snapshot)
      },
      open: async (id) => {
        counts.open += 1
        if (failingStoredIds.has(id)) throw new Error('open failed')
        const entry = stored.find((candidate) => candidate.snapshot.header.id === id)
        if (entry === undefined) throw new Error('missing stored session')
        return {
          read: async () => ({ events: entry.events }),
          close: async () => { counts.close += 1 },
        }
      },
    },
    get(name) {
      return name === 'deepseekAccount' ? account : undefined
    },
    effect(fn) {
      const disposer = fn()
      return disposer
    },
    on() { return () => {} },
    inject(deps, callback) {
      if (deps.includes('webServer')) callback({ effect: (fn) => fn(), webServer })
    },
  }
  apply(ctx, input.config || {})
  async function run(path, request = {}) {
    const url = new URL(path, 'http://localhost')
    const route = routes.get(url.pathname)
    assert.ok(route, `route ${url.pathname} should be registered`)
    const res = makeRes()
    const headers = {
      host: '127.0.0.1:3080',
      'x-dsh-spend-tracker': '1',
      'sec-fetch-site': 'same-origin',
      'accept-language': 'zh-CN',
      ...(request.headers || {}),
    }
    await route.handler(
      { method: request.method || 'GET', url: path, headers },
      res,
      request.peer === undefined ? { principal: { kind: 'owner' } } : request.peer,
    )
    let json = null
    try { json = res.body === '' ? null : JSON.parse(res.body) } catch { json = null }
    return { res, json }
  }
  return { ctx, routes, warnings, counts, run }
}

function makeAccount() {
  const calls = { state: 0, balance: 0, metadata: null }
  return {
    calls,
    async getState() {
      calls.state += 1
      return { status: 'credential-stored' }
    },
    async getBalance(metadata) {
      calls.balance += 1
      calls.metadata = metadata
      return {
        status: 'ready',
        value: [{ currency: 'CNY', balance: '10.50' }],
        bonusWallets: [{ currency: 'CNY', balance: '2.25' }],
      }
    },
  }
}

function storedChild() {
  return {
    snapshot: {
      header: { id: 'child', createdAt: 0, parentSession: 'live', origin: 'subagent', delegationDepth: 1, cwd: '/home/test' },
      revision: 'rev-1',
    },
    events: childEvents(),
  }
}

test('registers authenticated routes and returns full statistics with balance', async () => {
  const account = makeAccount()
  const world = createHarness({
    live: [{ id: 'live', header: { id: 'live', createdAt: 0, cwd: '/home/test' }, events: liveEvents() }],
    stored: [storedChild()],
    account,
  })
  assert.deepEqual([...world.routes.keys()].sort(), ['/plugins/dsh-spend-tracker/session', '/plugins/dsh-spend-tracker/stats'])
  assert.equal(world.routes.get('/plugins/dsh-spend-tracker/stats').auth, 'required')
  const { res, json } = await world.run('/plugins/dsh-spend-tracker/stats?force=1')
  assert.equal(res.statusCode, 200)
  assert.equal(json.ok, true)
  assert.equal(json.currency, 'CNY')
  assert.equal(json.estimated, true)
  close(json.periods.today.cost, liveCost + childCost)
  assert.equal(json.periods.today.calls, 2)
  assert.equal(json.periods.today.sessions, 1)
  assert.equal(json.periods.today.topSessions[0].sessionId, 'live')
  assert.equal(json.periods.today.topSessions[0].title, 'Live session')
  assert.equal(json.daily.length, 30)
  assert.equal(json.hourly.length, 24)
  assert.equal(json.balance.status, 'ready')
  assert.deepEqual(json.balance.normalWallets, [{ currency: 'CNY', balance: '10.50' }])
  assert.deepEqual(json.balance.bonusWallets, [{ currency: 'CNY', balance: '2.25' }])
  assert.equal(json.balance.cached, false)
  assert.equal(account.calls.balance, 1)
  assert.equal(account.calls.metadata.version, '0.3.0-rc.4')
  assert.equal(account.calls.metadata.locale, 'zh-CN')
  assert.equal(account.calls.metadata.timezoneOffsetSeconds, -new Date().getTimezoneOffset() * 60)
  assert.equal(world.counts.open, 1)
  assert.equal(world.counts.close, 1)
  assert.equal(world.routes.get('/plugins/dsh-spend-tracker/stats').auth, 'required')
})

test('applies the browser day offset from the stats query', async () => {
  const account = makeAccount()
  const world = createHarness({
    live: [{ id: 'live', header: { id: 'live', createdAt: 0 }, events: liveEvents() }],
    account,
  })
  const { res, json } = await world.run('/plugins/dsh-spend-tracker/stats?offset=-300')
  assert.equal(res.statusCode, 200)
  assert.equal(json.timezoneOffsetMinutes, -300)
  assert.equal(account.calls.metadata.timezoneOffsetSeconds, -300 * 60)
})

test('degrades to stored sessions when the live session list fails', async () => {
  const world = createHarness({
    stored: [storedChild()],
    liveListError: true,
  })
  const { res, json } = await world.run('/plugins/dsh-spend-tracker/stats')
  assert.equal(res.statusCode, 200)
  assert.equal(json.listFailed, true)
  close(json.periods.today.cost, childCost)
  assert.ok(world.warnings.some((line) => line.includes('live session listing failed')))
})

test('serves per-turn costs with subagent attribution and rejects unknown sessions', async () => {
  const world = createHarness({
    live: [{ id: 'live', header: { id: 'live', createdAt: 0, cwd: '/home/test' }, events: liveEvents() }],
    stored: [storedChild()],
  })
  const { res, json } = await world.run('/plugins/dsh-spend-tracker/session?sessionId=live')
  assert.equal(res.statusCode, 200)
  assert.equal(json.ok, true)
  assert.equal(json.sessionId, 'live')
  assert.equal(json.turns.length, 1)
  assert.equal(json.turns[0].turn, 1)
  close(json.turns[0].cost, liveCost + childCost)
  close(json.turns[0].cumulativeCost, liveCost + childCost)
  close(json.totalCost, liveCost + childCost)
  assert.equal(json.turns[0].calls, 2)
  const child = await world.run('/plugins/dsh-spend-tracker/session?sessionId=child')
  assert.equal(child.res.statusCode, 200)
  close(child.json.turns[0].cost, childCost)
  assert.equal(child.json.turns[0].calls, 1)
  assert.equal((await world.run('/plugins/dsh-spend-tracker/session?sessionId=missing')).res.statusCode, 404)
  assert.equal((await world.run('/plugins/dsh-spend-tracker/session?sessionId=a%2Fb')).res.statusCode, 400)
  assert.equal((await world.run('/plugins/dsh-spend-tracker/session')).res.statusCode, 400)
})

test('enforces owner, same-origin header, and GET method', async () => {
  const world = createHarness({
    live: [{ id: 'live', header: { id: 'live', createdAt: 0 }, events: liveEvents() }],
  })
  const missingHeader = await world.run('/plugins/dsh-spend-tracker/stats', { headers: { 'x-dsh-spend-tracker': undefined } })
  assert.equal(missingHeader.res.statusCode, 403)
  assert.equal(missingHeader.json.code, 'forbidden')
  const wrongPeer = await world.run('/plugins/dsh-spend-tracker/stats', { peer: { principal: { kind: 'guest' } } })
  assert.equal(wrongPeer.res.statusCode, 403)
  const crossSite = await world.run('/plugins/dsh-spend-tracker/stats', { headers: { 'sec-fetch-site': 'cross-site' } })
  assert.equal(crossSite.res.statusCode, 403)
  const badOrigin = await world.run('/plugins/dsh-spend-tracker/stats', { headers: { origin: 'https://evil.example' } })
  assert.equal(badOrigin.res.statusCode, 403)
  const wrongMethod = await world.run('/plugins/dsh-spend-tracker/stats', { method: 'POST' })
  assert.equal(wrongMethod.res.statusCode, 405)
  assert.equal(wrongMethod.res.headers.allow, 'GET')
  const good = await world.run('/plugins/dsh-spend-tracker/stats')
  assert.equal(good.res.statusCode, 200)
})

test('caches balance and stored-session reads until forced or changed', async () => {
  const events = liveEvents()
  const account = makeAccount()
  const stored = [storedChild()]
  const world = createHarness({
    live: [{ id: 'live', header: { id: 'live', createdAt: 0 }, events }],
    stored,
    account,
    config: { scanCacheMs: 0 },
  })
  const first = await world.run('/plugins/dsh-spend-tracker/stats')
  assert.equal(first.res.statusCode, 200)
  assert.equal(account.calls.balance, 1)
  const second = await world.run('/plugins/dsh-spend-tracker/stats')
  assert.equal(second.res.statusCode, 200)
  assert.equal(account.calls.balance, 1)
  assert.equal(second.json.balance.cached, true)
  assert.equal(world.counts.open, 1)
  assert.equal(world.counts.liveRead, 1)
  const forced = await world.run('/plugins/dsh-spend-tracker/stats?force=1')
  assert.equal(forced.res.statusCode, 200)
  assert.equal(account.calls.balance, 2)
  assert.equal(world.counts.open, 1)
  assert.equal(world.counts.liveRead, 1)
  events.push({
    type: 'assistant/message', time: NOW - 5_000,
    data: { turn: 1, step: 2, usage: { outputTokens: 1_000_000 } },
  })
  const afterAppend = await world.run('/plugins/dsh-spend-tracker/stats?force=1')
  assert.equal(afterAppend.res.statusCode, 200)
  assert.equal(world.counts.open, 1)
  assert.equal(world.counts.liveRead, 2)
  assert.equal(afterAppend.json.periods.today.calls, 3)
  stored[0].snapshot.revision = 'rev-2'
  stored[0].events = childEvents().concat([{
    type: 'assistant/message', time: NOW - 25_000,
    data: { turn: 1, step: 2, usage: { outputTokens: 1_000_000 } },
  }])
  const afterStored = await world.run('/plugins/dsh-spend-tracker/stats?force=1')
  assert.equal(afterStored.res.statusCode, 200)
  assert.equal(world.counts.open, 2)
  assert.equal(afterStored.json.periods.today.calls, 4)
})

test('reports signed-out, unavailable, and failed balance states', async () => {
  const signedOut = createHarness({
    live: [{ id: 'live', header: { id: 'live', createdAt: 0 }, events: liveEvents() }],
    account: {
      async getState() { return { status: 'signed-out' } },
      async getBalance() { throw new Error('should not be called') },
    },
  })
  const signedOutResult = await signedOut.run('/plugins/dsh-spend-tracker/stats')
  assert.equal(signedOutResult.res.statusCode, 200)
  assert.equal(signedOutResult.json.balance.status, 'signed-out')

  const unavailable = createHarness({
    live: [{ id: 'live', header: { id: 'live', createdAt: 0 }, events: liveEvents() }],
  })
  const unavailableResult = await unavailable.run('/plugins/dsh-spend-tracker/stats')
  assert.equal(unavailableResult.res.statusCode, 200)
  assert.equal(unavailableResult.json.balance.status, 'unavailable')

  const failed = createHarness({
    live: [{ id: 'live', header: { id: 'live', createdAt: 0 }, events: liveEvents() }],
    account: {
      async getState() { return { status: 'credential-stored' } },
      async getBalance() { return { status: 'failed' } },
    },
  })
  const failedResult = await failed.run('/plugins/dsh-spend-tracker/stats')
  assert.equal(failedResult.res.statusCode, 200)
  assert.equal(failedResult.json.balance.status, 'failed')
})

test('skips unreadable stored sessions and reports incomplete statistics', async () => {
  const world = createHarness({
    live: [{ id: 'live', header: { id: 'live', createdAt: 0 }, events: liveEvents() }],
    stored: [storedChild(), { snapshot: { header: { id: 'broken', createdAt: 0 }, revision: 'b1' }, events: [] }],
    failingStoredIds: ['broken'],
  })
  const { res, json } = await world.run('/plugins/dsh-spend-tracker/stats')
  assert.equal(res.statusCode, 200)
  assert.equal(json.skippedSessions, 1)
  close(json.periods.today.cost, liveCost + childCost)
  assert.ok(world.warnings.some((line) => line.includes('skipped stored session broken')))
})
