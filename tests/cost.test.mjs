import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  aggregateSessions,
  analyzeSession,
  buildSessionCost,
  costOfUsage,
  isPeakTime,
  normalizeModel,
  resolveOptions,
  tokenBuckets,
} from '../lib/cost.js'

const options = resolveOptions()
const flash = 'deepseek-flash'
const pro = 'deepseek-v4-pro'
const iso = (value) => Date.parse(value)
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`)

function rootSession() {
  return analyzeSession({ id: 'root', createdAt: 0, cwd: '/home/test' }, [
    { type: 'session/title', time: iso('2026-12-18T01:59:00Z'), data: { title: '测试会话' } },
    { type: 'request/context', time: iso('2026-12-18T01:59:00Z'), data: { provider: 'deepseek-account', model: flash } },
    { type: 'turn/start', time: iso('2026-12-18T02:00:00Z'), data: { turn: 1 } },
    { type: 'assistant/message', time: iso('2026-12-18T02:01:00Z'), data: { turn: 1, step: 1, usage: { outputTokens: 1_000_000 } } },
    { type: 'turn/end', time: iso('2026-12-18T02:10:00Z'), data: { turn: 1 } },
    { type: 'turn/start', time: iso('2026-12-18T05:00:00Z'), data: { turn: 2 } },
    { type: 'assistant/message', time: iso('2026-12-18T05:01:00Z'), data: { turn: 2, step: 1, usage: { outputTokens: 1_000_000 } } },
    { type: 'turn/end', time: iso('2026-12-18T05:10:00Z'), data: { turn: 2 } },
  ], options)
}

function childSession() {
  return analyzeSession({ id: 'child', createdAt: 0, parentSession: 'root', origin: 'subagent', delegationDepth: 1, cwd: '/home/test' }, [
    { type: 'request/context', time: iso('2026-12-18T02:02:00Z'), data: { provider: 'deepseek-account', model: flash } },
    { type: 'turn/start', time: iso('2026-12-18T02:02:00Z'), data: { turn: 1 } },
    { type: 'assistant/message', time: iso('2026-12-18T02:03:00Z'), data: { turn: 1, step: 1, usage: { outputTokens: 1_000_000 } } },
    { type: 'turn/end', time: iso('2026-12-18T02:04:00Z'), data: { turn: 1 } },
    { type: 'turn/start', time: iso('2026-12-18T05:02:00Z'), data: { turn: 2 } },
    { type: 'assistant/message', time: iso('2026-12-18T05:03:00Z'), data: { turn: 2, step: 1, usage: { outputTokens: 1_000_000 } } },
    { type: 'turn/end', time: iso('2026-12-18T05:04:00Z'), data: { turn: 2 } },
  ], options)
}

function sideSession() {
  return analyzeSession({ id: 'side', createdAt: 0, cwd: '/home/other' }, [
    { type: 'session/title', time: iso('2026-12-17T02:00:00Z'), data: { title: 'Another session' } },
    { type: 'request/context', time: iso('2026-12-17T02:00:00Z'), data: { model: pro } },
    { type: 'turn/start', time: iso('2026-12-17T02:00:00Z'), data: { turn: 1 } },
    { type: 'assistant/message', time: iso('2026-12-17T02:01:00Z'), data: { turn: 1, step: 1, usage: { outputTokens: 1_000_000 } } },
    { type: 'turn/end', time: iso('2026-12-17T02:02:00Z'), data: { turn: 1 } },
    { type: 'request/context', time: iso('2026-12-15T02:00:00Z'), data: { model: 'unpriced-model' } },
    { type: 'turn/start', time: iso('2026-12-15T02:00:00Z'), data: { turn: 2 } },
    { type: 'assistant/message', time: iso('2026-12-15T02:01:00Z'), data: { turn: 2, step: 1, usage: { outputTokens: 1000 } } },
    { type: 'turn/end', time: iso('2026-12-15T02:02:00Z'), data: { turn: 2 } },
  ], options)
}

test('resolves official prices, aliases, peak hours, and holidays', () => {
  assert.equal(normalizeModel('deepseek-v4-flash', options), flash)
  assert.equal(normalizeModel('DEEPSEEK-FLASH', options), flash)
  const usage = { inputTokens: 1_000_000, cacheReadTokens: 1_000_000, cacheWriteTokens: 0, outputTokens: 1_000_000 }
  close(costOfUsage(flash, usage, iso('2026-12-18T02:00:00Z'), options), 10.04)
  close(costOfUsage(flash, usage, iso('2026-12-19T02:00:00Z'), options), 5.02)
  close(costOfUsage(flash, usage, iso('2026-10-01T02:00:00Z'), options), 5.02)
  close(costOfUsage(pro, usage, iso('2026-12-18T02:00:00Z'), options), 36.3)
  close(costOfUsage('deepseek-v4-flash', usage, iso('2026-12-18T02:00:00Z'), options), 10.04)
  close(costOfUsage(flash, { cacheWriteTokens: 1_000_000 }, iso('2026-12-18T02:00:00Z'), options), 2)
  assert.equal(costOfUsage('unpriced-model', usage, iso('2026-12-18T02:00:00Z'), options), null)
  assert.equal(tokenBuckets(usage).totalTokens, 3_000_000)
  assert.equal(tokenBuckets({ inputTokens: 1, outputTokens: 2, cacheReadTokens: 3, cacheWriteTokens: 4 }).totalTokens, 10)
})

test('peak boundaries follow Beijing weekdays', () => {
  assert.equal(isPeakTime(iso('2026-12-18T01:00:00Z'), options), true)
  assert.equal(isPeakTime(iso('2026-12-18T04:00:00Z'), options), false)
  assert.equal(isPeakTime(iso('2026-12-18T06:00:00Z'), options), true)
  assert.equal(isPeakTime(iso('2026-12-18T10:00:00Z'), options), false)
  assert.equal(isPeakTime(iso('2026-12-19T02:00:00Z'), options), false)
  assert.equal(isPeakTime(iso('2026-10-01T02:00:00Z'), options), false)
  assert.equal(isPeakTime(iso('2025-01-29T02:00:00Z'), options), false)
  assert.equal(isPeakTime(iso('2027-02-08T02:00:00Z'), options), false)
  assert.equal(isPeakTime(iso('2027-06-09T02:00:00Z'), options), false)
  assert.equal(isPeakTime(iso('2027-02-15T02:00:00Z'), options), true)
  assert.equal(isPeakTime(iso('2026-12-18T02:01:00Z'), options), true)
})

test('folds header model, attempt stream usage, and unpriced calls', () => {
  const session = analyzeSession({ id: 'attempts', createdAt: 0 }, [
    { type: 'request/header', time: iso('2026-12-18T02:00:00Z'), data: { header: { config: { provider: 'deepseek-account', model: pro } } } },
    { type: 'turn/start', time: iso('2026-12-18T02:00:00Z'), data: { turn: 1 } },
    { type: 'step/start', time: iso('2026-12-18T02:00:00Z'), data: { turn: 1, step: 1 } },
    { type: 'assistant/attempt', time: iso('2026-12-18T02:01:00Z'), data: { turn: 1, step: 1, stream: [{ type: 'chunk', time: iso('2026-12-18T02:00:30Z'), chunk: { type: 'text', text: 'x' } }, { type: 'chunk', time: iso('2026-12-18T02:01:00Z'), chunk: { type: 'usage', usage: { outputTokens: 1_000_000 } } }] } },
    { type: 'assistant/message', time: iso('2026-12-18T02:02:00Z'), data: { turn: 1, step: 2, usage: { inputTokens: 1_000_000 } } },
    { type: 'turn/end', time: iso('2026-12-18T02:03:00Z'), data: { turn: 1 } },
    { type: 'request/context', time: iso('2026-12-18T02:04:00Z'), data: { model: 'unpriced-model' } },
    { type: 'turn/start', time: iso('2026-12-18T02:04:00Z'), data: { turn: 2 } },
    { type: 'assistant/message', time: iso('2026-12-18T02:05:00Z'), data: { turn: 2, step: 1, usage: { outputTokens: 100 } } },
    { type: 'turn/end', time: iso('2026-12-18T02:06:00Z'), data: { turn: 2 } },
  ], options)
  assert.equal(session.calls, 3)
  assert.equal(session.unpricedCalls, 1)
  close(session.records[0].cost, 27)
  close(session.records[1].cost, 9)
  assert.equal(session.records[2].priced, false)
  close(session.totalCost, 36)
  assert.equal(session.turns.length, 2)
})

test('prices each attempt at its request start and reads compact chunk usage', () => {
  const session = analyzeSession({ id: 'attempt-time', createdAt: 0 }, [
    { type: 'request/context', time: iso('2026-12-18T02:00:00Z'), data: { provider: 'deepseek-account', model: flash } },
    { type: 'turn/start', time: iso('2026-12-18T02:00:00Z'), data: { turn: 1 } },
    { type: 'step/start', time: iso('2026-12-18T02:00:00Z'), data: { turn: 1, step: 1 } },
    { type: 'assistant/attempt', time: iso('2026-12-18T04:01:00Z'), data: { turn: 1, step: 1, stream: [{ type: 'chunk', time: iso('2026-12-18T02:00:30Z'), chunk: { type: 'usage', usage: { outputTokens: 1_000_000 } } }] } },
    { type: 'llm/retry-started', time: iso('2026-12-18T04:02:00Z'), data: { turn: 1, step: 1, retry: 1 } },
    { type: 'assistant/message', time: iso('2026-12-18T04:03:00Z'), data: { turn: 1, step: 1, usage: { outputTokens: 1_000_000 } } },
    { type: 'turn/end', time: iso('2026-12-18T04:04:00Z'), data: { turn: 1 } },
  ], options)
  assert.equal(session.calls, 2)
  assert.equal(session.records[0].time, iso('2026-12-18T02:00:00Z'))
  close(session.records[0].cost, 8)
  assert.equal(session.records[1].time, iso('2026-12-18T04:02:00Z'))
  close(session.records[1].cost, 4)
  close(session.totalCost, 12)
  close(session.turns[0].ownCost, 12)
})

test('includes compaction summary usage, including standalone compactions', () => {
  const session = analyzeSession({ id: 'compact', createdAt: 0 }, [
    { type: 'request/context', time: iso('2026-12-18T02:00:00Z'), data: { provider: 'deepseek-account', model: flash } },
    { type: 'turn/start', time: iso('2026-12-18T02:00:00Z'), data: { turn: 1 } },
    { type: 'step/start', time: iso('2026-12-18T02:00:00Z'), data: { turn: 1, step: 1 } },
    { type: 'compaction/start', time: iso('2026-12-18T02:00:00Z'), data: { compactionId: 'c1', turn: 1 } },
    { type: 'compaction/summary', time: iso('2026-12-18T02:05:00Z'), data: { compactionId: 'c1', provider: 'deepseek-account', model: flash, usage: { outputTokens: 1_000_000 } } },
    { type: 'assistant/message', time: iso('2026-12-18T02:06:00Z'), data: { turn: 1, step: 1, usage: { outputTokens: 1_000_000 } } },
    { type: 'turn/end', time: iso('2026-12-18T02:10:00Z'), data: { turn: 1 } },
    { type: 'compaction/start', time: iso('2026-12-18T05:00:00Z'), data: { compactionId: 'c2', turn: null } },
    { type: 'compaction/summary', time: iso('2026-12-18T05:05:00Z'), data: { compactionId: 'c2', provider: 'deepseek-account', model: flash, usage: { outputTokens: 1_000_000 } } },
  ], options)
  assert.equal(session.calls, 3)
  assert.equal(session.unpricedCalls, 0)
  close(session.records[0].cost, 8)
  close(session.records[1].cost, 8)
  close(session.records[2].cost, 4)
  close(session.totalCost, 20)
  assert.equal(session.turns.length, 1)
  assert.equal(session.turns[0].ownCalls, 2)
  close(session.turns[0].ownCost, 16)
})

test('builds per-turn and cumulative costs with subagent attribution', () => {
  const root = rootSession()
  const child = childSession()
  const cost = buildSessionCost([root, child], 'root')
  assert.equal(cost.turns.length, 2)
  close(cost.turns[0].cost, 16)
  close(cost.turns[0].cumulativeCost, 16)
  close(cost.turns[1].cost, 8)
  close(cost.turns[1].cumulativeCost, 24)
  close(cost.totalCost, 24)
  assert.equal(cost.calls, 4)
  assert.equal(cost.totalTokens, 4_000_000)
  const childCost = buildSessionCost([root, child], 'child')
  assert.equal(childCost.turns.length, 2)
  close(childCost.totalCost, 12)
  assert.equal(buildSessionCost([root, child], 'missing'), null)
})

test('aggregates today, 7-day, 30-day, models, sessions, and series', () => {
  const sessions = [rootSession(), childSession(), sideSession()]
  const stats = aggregateSessions(sessions, options, iso('2026-12-18T12:00:00Z'))
  assert.equal(stats.currency, 'CNY')
  assert.equal(stats.estimated, true)
  assert.equal(stats.daily.length, 30)
  assert.equal(stats.hourly.length, 24)
  assert.equal(stats.daily.at(-1).date, '2026-12-18')
  close(stats.periods.today.cost, 24)
  assert.equal(stats.periods.today.calls, 4)
  assert.equal(stats.periods.today.sessions, 1)
  assert.equal(stats.periods.today.unpricedCalls, 0)
  close(stats.periods.week.cost, 51)
  assert.equal(stats.periods.week.calls, 6)
  assert.equal(stats.periods.week.sessions, 2)
  assert.equal(stats.periods.week.unpricedCalls, 1)
  close(stats.periods.month.cost, 51)
  assert.equal(stats.periods.month.calls, 6)
  assert.equal(stats.periods.month.models.length, 3)
  const flashStat = stats.periods.month.models.find((model) => model.model === flash)
  const proStat = stats.periods.month.models.find((model) => model.model === pro)
  const unknownStat = stats.periods.month.models.find((model) => model.model === 'unpriced-model')
  close(flashStat.cost, 24)
  close(proStat.cost, 27)
  assert.equal(proStat.label, 'DeepSeek V4 Pro')
  assert.equal(unknownStat.cost, 0)
  assert.equal(unknownStat.unpricedCalls, 1)
  assert.equal(stats.periods.month.topSessions[0].sessionId, 'side')
  assert.equal(stats.periods.month.topSessions[0].title, 'Another session')
  assert.equal(stats.periods.month.topSessions[1].sessionId, 'root')
  assert.equal(stats.periods.month.topSessions[1].title, '测试会话')
  assert.equal(stats.periods.month.topSessions[1].cwd, '/home/test')
  close(stats.hourly[10].cost, 16)
  close(stats.hourly[13].cost, 8)
  close(stats.daily.at(-1).cost, 24)
  close(stats.daily.at(-2).cost, 27)
  close(stats.daily.at(-4).cost, 0)
})

test('rejects invalid configuration loudly', () => {
  assert.throws(() => resolveOptions({ prices: { [flash]: { cacheHit: { peak: -1, offPeak: 0 }, cacheMiss: { peak: 1, offPeak: 0 }, output: { peak: 1, offPeak: 0 } } } }), /non-negative/)
  assert.throws(() => resolveOptions({ holidays: ['not-a-date'] }), /holiday/)
  assert.throws(() => resolveOptions({ utcOffsetMinutes: 9999 }), /utcOffsetMinutes/)
  assert.throws(() => resolveOptions({ scanCacheMs: -1 }), /scanCacheMs/)
  assert.doesNotThrow(() => resolveOptions({ prices: { custom: { cacheHit: { peak: 1, offPeak: 0.5 }, cacheMiss: { peak: 2, offPeak: 1 }, output: { peak: 4, offPeak: 2 } } }, holidays: [] }))
})

test('follows chained model aliases', () => {
  const chained = resolveOptions({ modelAliases: { 'alias-a': 'alias-b', 'alias-b': flash } })
  assert.equal(normalizeModel('alias-a', chained), flash)
  close(costOfUsage('alias-a', { outputTokens: 1_000_000 }, iso('2026-12-18T02:00:00Z'), chained), 8)
})

test('day buckets follow the configured UTC offset', () => {
  const sessions = [rootSession()]
  const shanghai = aggregateSessions(sessions, options, iso('2026-12-18T12:00:00Z'))
  const pacific = aggregateSessions(sessions, { ...options, utcOffsetMinutes: -480 }, iso('2026-12-18T12:00:00Z'))
  assert.equal(shanghai.daily.at(-1).date, '2026-12-18')
  close(shanghai.daily.at(-1).cost, 12)
  assert.equal(pacific.daily.at(-1).date, '2026-12-18')
  close(pacific.daily.at(-1).cost, 0)
  close(pacific.periods.week.cost, 12)
})
