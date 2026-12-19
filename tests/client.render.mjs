/**
 * Client registration and static-render checks against a DSH source checkout.
 * Run with: DSH_CHECKOUT=/path/to/dsh-checkout node tests/client.render.mjs
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const checkout = process.env.DSH_CHECKOUT
if (!checkout) {
  console.log('SKIP client render: set DSH_CHECKOUT to a DSH source checkout')
  process.exit(0)
}

const requireFromCheckout = createRequire(join(checkout, 'package.json'))
const React = requireFromCheckout('react')
const { renderToStaticMarkup } = requireFromCheckout('react-dom/server')

let definition
globalThis.window = {
  __ModuleLoader__: { load(value) { definition = value } },
  addEventListener() {},
  removeEventListener() {},
}
globalThis.fetch = async () => { throw new Error('offline render test') }

await import('../client.js')
assert.ok(definition, 'client module registers with the module loader')
assert.equal(definition.id, 'dsh-spend-tracker')
const mod = definition.factory((name) => {
  if (name === 'react') return React
  throw new Error(`unexpected client module: ${name}`)
})

const registrations = []
const dictionaries = {}
const tFor = (language) => (namespace) => {
  const dict = dictionaries[namespace]?.[language]
  return (key, params = {}) => {
    const raw = dict?.[key]
    assert.equal(typeof raw, 'string', `missing ${language} dictionary key ${key}`)
    return raw.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? `{${name}}`))
  }
}
const ctx = {
  effect(callback) { return callback() },
  locale: {
    register(namespace, value) { dictionaries[namespace] = value; return () => {} },
    bind(namespace) { return tFor('zh')(namespace) },
  },
  slots: {
    inject(_name, callback) { return callback() },
    register(options, component) { registrations.push({ options, component }); return () => {} },
  },
  get() { return undefined },
}

mod.apply(ctx)
const registered = dictionaries.spendTracker
assert.ok(registered?.zh && registered?.en, 'both dictionaries are registered')
assert.deepEqual(Object.keys(registered.zh).sort(), Object.keys(registered.en).sort(), 'zh and en expose the same keys')
const clientSource = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
const cssSource = clientSource.match(/const STYLES = `([\s\S]*?)`/)?.[1] ?? ''
const cssClasses = new Set([...cssSource.matchAll(/\.(dsh-spend-[A-Za-z0-9_-]+)/g)].map((match) => match[1]))
for (const required of [
  'dsh-spend-page', 'dsh-spend-turn', 'dsh-spend-balance', 'dsh-spend-range', 'dsh-spend-panel',
  'dsh-spend-bar', 'dsh-spend-barButton', 'dsh-spend-chartSummary', 'dsh-spend-modelRow', 'dsh-spend-sessionRow', 'dsh-spend-spinner',
  'dsh-spend-estimateTag', 'dsh-spend-tag', 'dsh-spend-balanceRetry', 'dsh-spend-titleRow', 'dsh-spend-rangeHint',
]) assert.ok(cssClasses.has(required), `stylesheet defines ${required}`)

const bySlot = (name) => registrations.filter((item) => item.options.name === name)
const main = bySlot('main')[0]
const sidebar = bySlot('sidebar.panellist')[0]
const turn = bySlot('conversation.chat.turnTail')[0]
assert.ok(main, 'main page is registered')
assert.ok(sidebar, 'sidebar entry is registered')
assert.ok(turn, 'turn tail row is registered')
assert.equal(main.options.key, 'spend')
assert.equal(sidebar.options.id, 'spend')
assert.equal(turn.options.id, 'spend-turn')
assert.equal(main.options.locale, 'spendTracker')
assert.equal(sidebar.options.label(), '费用')

const iconHtml = renderToStaticMarkup(React.createElement(sidebar.component, { size: 20 }))
assert.match(iconHtml, /viewBox="0 0 24 24"/)
assert.match(iconHtml, /width="20"/)

function makePeriod(cost, calls, sessions, title) {
  return {
    from: '2026-12-13', to: '2026-12-19', cost, calls, unpricedCalls: 0, tokens: 3_000_000,
    promptTokens: 2_000_000, cacheReadTokens: 1_000_000, sessions, cacheHitRate: 0.5,
    models: [{ model: 'deepseek-flash', label: 'DeepSeek Flash', cost, calls, tokens: 3_000_000, unpricedCalls: 0 }],
    topSessions: [{ sessionId: 'session-1', title, cwd: '/workspace/project-alpha', cost, calls, tokens: 3_000_000, unpricedCalls: 0 }],
  }
}
const sample = {
  generatedAt: Date.now(), currency: 'CNY', estimated: true, pricingUpdatedAt: '2026-12-19', timezoneOffsetMinutes: 480,
  periods: {
    today: makePeriod(16, 2, 1, '测试会话'),
    week: makePeriod(24, 4, 1, '测试会话'),
    month: makePeriod(51, 6, 2, '测试会话'),
  },
  daily: Array.from({ length: 30 }, (_, index) => {
    const date = new Date(Date.UTC(2026, 11, 19 - (29 - index)))
    const key = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
    return { date: key, cost: index === 29 ? 24 : 0, calls: index === 29 ? 4 : 0, tokens: index === 29 ? 3_000_000 : 0, unpricedCalls: 0 }
  }),
  hourly: Array.from({ length: 24 }, (_, hour) => ({ hour, cost: hour === 10 ? 16 : 0, calls: hour === 10 ? 2 : 0, tokens: hour === 10 ? 2_000_000 : 0, unpricedCalls: 0 })),
  scannedSessions: 3, skippedSessions: 0, listFailed: false,
  balance: {
    status: 'ready',
    normalWallets: [{ currency: 'CNY', balance: '10.50' }],
    bonusWallets: [{ currency: 'CNY', balance: '2.25' }],
    fetchedAt: Date.now(), cached: false, stale: false,
  },
}

function renderPage(language, snapshot) {
  const t = tFor(language)('spendTracker')
  return renderToStaticMarkup(React.createElement(main.component, {
    useStats: (selector) => selector(snapshot),
    refresh: async () => {},
    openSession: () => {},
    t,
  }))
}

const zhPage = renderPage('zh', { phase: 'ready', data: sample, error: null, refreshing: false, fetchedAt: Date.now() })
assert.match(zhPage, /账户余额/)
assert.match(zhPage, /估算/)
assert.match(zhPage, /价格更新于 2026-12-19/)
assert.match(zhPage, /¥12\.75/)
assert.match(zhPage, /¥16\.0/)
assert.match(zhPage, /¥24\.0/)
assert.match(zhPage, /¥51\.0/)
assert.match(zhPage, /今日/)
assert.match(zhPage, /近 7 天/)
assert.match(zhPage, /近 30 天/)
assert.match(zhPage, /费用趋势/)
assert.match(zhPage, /模型分布/)
assert.match(zhPage, /花费最高的会话/)
assert.match(zhPage, /测试会话/)
assert.match(zhPage, /最高 ¥24\.0/)
assert.match(zhPage, /悬停或点按柱子查看明细/)
assert.match(zhPage, /dsh-spend-barButton/)
assert.match(zhPage, /正数低于 ¥0\.05 显示为/)
assert.match(zhPage, /aria-pressed="true"/)
assert.match(zhPage, /aria-label="/)
assert.doesNotMatch(zhPage, /\{calls\}|\{cost\}|\{total\}/)

const enPage = renderPage('en', { phase: 'ready', data: sample, error: null, refreshing: false, fetchedAt: Date.now() })
assert.match(enPage, /Account balance/)
assert.match(enPage, /Last 7 days/)
assert.match(enPage, /Spending trend/)
assert.match(enPage, /By model/)
assert.match(enPage, /Top sessions by spend/)
assert.match(enPage, /Hover or tap a bar for details/)
assert.match(enPage, /Updated/)

const signedOut = renderPage('zh', {
  phase: 'ready', error: null, refreshing: false, fetchedAt: Date.now(),
  data: { ...sample, balance: { status: 'signed-out', normalWallets: [], bonusWallets: [], fetchedAt: null } },
})
assert.match(signedOut, /未登录 DeepSeek 账号/)
assert.match(signedOut, /在设置中登录/)

const failedBalance = renderPage('zh', {
  phase: 'ready', error: null, refreshing: false, fetchedAt: Date.now(),
  data: { ...sample, balance: { status: 'failed', normalWallets: [], bonusWallets: [], fetchedAt: null } },
})
assert.match(failedBalance, /余额读取失败/)
assert.match(failedBalance, /dsh-spend-balanceRetry/)

const staleBalance = renderPage('zh', {
  phase: 'ready', error: null, refreshing: false, fetchedAt: Date.now(),
  data: { ...sample, balance: { ...sample.balance, stale: true } },
})
assert.match(staleBalance, /余额可能已过期/)

const unpriced = renderPage('zh', {
  phase: 'ready', error: null, refreshing: false, fetchedAt: Date.now(),
  data: {
    ...sample,
    periods: {
      ...sample.periods,
      week: {
        ...sample.periods.week,
        cost: 0, calls: 2, unpricedCalls: 2,
        models: [{ model: 'unpriced', label: 'Unpriced', cost: 0, calls: 2, tokens: 1000, unpricedCalls: 2 }],
      },
    },
  },
})
assert.match(unpriced, /2 次未定价/)
assert.match(unpriced, /—/)
assert.match(unpriced, /未定价/)

const stale = renderPage('zh', { phase: 'ready', data: sample, error: 'offline', refreshing: false, fetchedAt: Date.now() })
assert.match(stale, /刷新失败/)
assert.match(stale, /¥24\.0/)

const loading = renderPage('zh', { phase: 'loading', data: null, error: null, refreshing: true, fetchedAt: 0 })
assert.match(loading, /正在读取会话用量/)
const failed = renderPage('zh', { phase: 'error', data: null, error: 'offline', refreshing: false, fetchedAt: 0 })
assert.match(failed, /无法读取费用数据/)
assert.match(failed, /重试/)

function renderTurn(language, state) {
  const t = tFor(language)('spendTracker')
  return renderToStaticMarkup(React.createElement(turn.component, {
    turn: { turn: 1, end: { time: Date.now() } },
    sessionId: 'session-1',
    useCost: (selector) => selector(state),
    t,
  }))
}

const turnReady = renderTurn('zh', {
  phase: 'ready', loading: false, error: null, fetchedAt: Date.now(),
  data: { sessionId: 'session-1', turns: [{ turn: 1, cost: 16.04, cumulativeCost: 24.04, calls: 4, tokens: 3_000_000, unpricedCalls: 0 }] },
})
assert.match(turnReady, /本轮/)
assert.match(turnReady, /截至本轮累计/)
assert.match(turnReady, /≈¥16\.0/)
assert.match(turnReady, /≈¥24\.0/)
assert.match(turnReady, /aria-label="估算本轮费用 ¥16\.0，估算截至本轮累计 ¥24\.0"/)
const turnEn = renderTurn('en', {
  phase: 'ready', loading: false, error: null, fetchedAt: Date.now(),
  data: { sessionId: 'session-1', turns: [{ turn: 1, cost: 16.04, cumulativeCost: 24.04, calls: 4, tokens: 3_000_000, unpricedCalls: 0 }] },
})
assert.match(turnEn, /This turn/)
assert.match(turnEn, /Total through this turn/)
const turnLoading = renderTurn('zh', { phase: 'loading', loading: true, error: null, fetchedAt: 0, data: null })
assert.match(turnLoading, /费用计算中/)
const turnError = renderTurn('zh', { phase: 'error', loading: false, error: 'offline', fetchedAt: 0, data: null })
assert.match(turnError, /费用暂不可用/)
assert.match(turnError, /重试/)
const turnTiny = renderTurn('zh', {
  phase: 'ready', loading: false, error: null, fetchedAt: Date.now(),
  data: { sessionId: 'session-1', turns: [{ turn: 1, cost: 0.02, cumulativeCost: 0.02, calls: 1, tokens: 100, unpricedCalls: 0 }] },
})
assert.match(turnTiny, /&lt;¥0\.1/)
const turnSingle = renderTurn('zh', {
  phase: 'ready', loading: false, error: null, fetchedAt: Date.now(),
  data: { sessionId: 'session-1', turns: [{ turn: 1, cost: 0.16, cumulativeCost: 0.16, calls: 1, tokens: 100, unpricedCalls: 0 }] },
})
assert.doesNotMatch(turnSingle, />截至本轮累计</)
assert.match(turnSingle, /≈¥0\.2/)
assert.ok(cssSource.includes('@container'), 'uses container queries for narrow layouts')
assert.ok(cssSource.includes('--dsw-alias-'), 'uses host theme tokens')

console.log('client render: ok')
