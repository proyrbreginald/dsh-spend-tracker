/**
 * Client half of dsh-spend-tracker.
 *
 * Adds a left-sidebar spending page and a per-turn cost row below every
 * completed reply. React and the DSH slot/locale services are the only
 * browser dependencies; no Harness Client package is loaded as a module.
 */
window.__ModuleLoader__.load({
  id: 'dsh-spend-tracker',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useMemo, useState } = React

    const NS = 'spendTracker'
    const PANEL_ID = 'spend'
    const BASE = '/plugins/dsh-spend-tracker'
    const STYLE_ID = 'dsh-spend-tracker-style'
    const POLL_MS = 15_000

    const zh = {
      panel: '费用',
      title: '费用',
      estimateTag: '估算',
      subtitle: '按会话日志中的 token 用量与 DeepSeek 官方单价估算，非平台账单；余额来自当前 DeepSeek 账号。',
      pricingNote: '价格更新于 {date} · 人民币',
      refresh: '刷新',
      refreshing: '刷新中…',
      updatedAt: '更新于 {time}',
      retry: '重试',
      loading: '正在读取会话用量…',
      loadFailed: '无法读取费用数据',
      stale: '刷新失败，当前显示上次读取的数据。',
      partial: '有 {count} 个会话读取失败，统计可能不完整。',
      listFailed: '部分历史会话无法列出，统计可能不完整。',
      balance: {
        title: '账户余额',
        normal: '充值',
        bonus: '赠送',
        updatedAt: '余额更新于 {time}',
        empty: '暂无余额数据',
        signedOut: '未登录 DeepSeek 账号',
        signedOutHint: '在设置中登录 DeepSeek 账号后显示余额。',
        failed: '余额读取失败',
        failedHint: '稍后重试或点击刷新。',
        stale: '余额可能已过期，显示上次读取值。',
        unavailable: '账号服务不可用',
        unavailableHint: '当前配置未启用 DeepSeek 账号。',
        loading: '读取余额中…',
        loadingHint: '稍后会自动刷新。',
      },
      range: { today: '今日', week: '近 7 天', month: '近 30 天' },
      rangeHint: '点击切换下方统计范围',
      metric: {
        calls: '{count} 次调用',
        sessions: '{count} 个会话',
        tokens: '{value} tokens',
        cacheHit: '缓存命中 {value}',
        unpriced: '{count} 次未定价',
      },
      section: {
        trend: '费用趋势',
        trendToday: '按小时',
        trendRange: '按天',
        detail: '{calls} · {tokens} · {cache}',
        models: '模型分布',
        sessions: '花费最高的会话',
        modelsEmpty: '该时间段暂无模型调用',
        sessionsEmpty: '该时间段暂无会话',
        unpriced: '未定价',
        openSession: '打开会话 {title}',
      },
      chart: {
        empty: '该时间段暂无调用记录',
        barAria: '{label}：{cost}，{calls}，{tokens}',
        highest: '最高 {cost}',
        hint: '悬停或点按柱子查看明细',
      },
      turn: {
        thisTurn: '本轮',
        sessionTotal: '截至本轮累计',
        loading: '费用计算中…',
        error: '费用暂不可用',
        aria: '估算本轮费用 {cost}，估算截至本轮累计 {total}',
      },
      units: { calls: '次调用', sessions: '个会话' },
      untitled: '未命名会话',
      legend: '金额以人民币显示到 0.1 元；正数低于 ¥0.05 显示为 <¥0.1；未定价表示缺少该模型单价。',
      footer: '按 token 用量与官方单价估算，已计入峰谷时段；不包含平台优惠与未记录用量的调用。今日、近 7 天与近 30 天按本地自然日统计。',
    }

    const en = {
      panel: 'Spend',
      title: 'Spend',
      estimateTag: 'Estimate',
      subtitle: 'Estimated from session-log token usage and official DeepSeek prices; not a platform invoice. The balance comes from your signed-in DeepSeek account.',
      pricingNote: 'Prices updated {date} · CNY',
      refresh: 'Refresh',
      refreshing: 'Refreshing…',
      updatedAt: 'Updated {time}',
      retry: 'Retry',
      loading: 'Reading session usage…',
      loadFailed: 'Couldn’t read spending data',
      stale: 'Refresh failed; showing the last successful read.',
      partial: '{count} sessions could not be read, so totals may be incomplete.',
      listFailed: 'Some stored sessions could not be listed, so totals may be incomplete.',
      balance: {
        title: 'Account balance',
        normal: 'Paid',
        bonus: 'Granted',
        updatedAt: 'Balance updated {time}',
        empty: 'No balance data',
        signedOut: 'Not signed in to DeepSeek',
        signedOutHint: 'Sign in to your DeepSeek account in Settings to see the balance.',
        failed: 'Couldn’t read the balance',
        failedHint: 'Try again shortly or refresh.',
        stale: 'Balance may be stale; showing the last read.',
        unavailable: 'Account service unavailable',
        unavailableHint: 'The DeepSeek account is not enabled in this profile.',
        loading: 'Reading balance…',
        loadingHint: 'This will refresh automatically.',
      },
      range: { today: 'Today', week: 'Last 7 days', month: 'Last 30 days' },
      rangeHint: 'Select to change the statistics below',
      metric: {
        calls: '{count} calls',
        sessions: '{count} sessions',
        tokens: '{value} tokens',
        cacheHit: '{value} cache hit',
        unpriced: '{count} unpriced',
      },
      section: {
        trend: 'Spending trend',
        trendToday: 'Hourly',
        trendRange: 'Daily',
        detail: '{calls} · {tokens} · {cache}',
        models: 'By model',
        sessions: 'Top sessions by spend',
        modelsEmpty: 'No model calls in this period',
        sessionsEmpty: 'No sessions in this period',
        unpriced: 'Unpriced',
        openSession: 'Open session {title}',
      },
      chart: {
        empty: 'No calls in this period',
        barAria: '{label}: {cost}, {calls}, {tokens}',
        highest: 'Peak {cost}',
        hint: 'Hover or tap a bar for details',
      },
      turn: {
        thisTurn: 'This turn',
        sessionTotal: 'Total through this turn',
        loading: 'Calculating cost…',
        error: 'Cost unavailable',
        aria: 'Estimated this turn {cost}, estimated total through this turn {total}',
      },
      units: { calls: 'calls', sessions: 'sessions' },
      untitled: 'Untitled session',
      legend: 'Amounts are shown in CNY to 0.1; positive values below ¥0.05 appear as <¥0.1. Unpriced means no configured rate for that model.',
      footer: 'Estimated from token usage and official prices with peak and off-peak rates; platform discounts and calls without recorded usage are excluded. Today, 7-day, and 30-day ranges follow local calendar days.',
    }

    function flattenDictionary(dictionary, prefix = '', target = {}) {
      for (const [key, value] of Object.entries(dictionary)) {
        const path = prefix === '' ? key : `${prefix}.${key}`
        if (typeof value === 'string') target[path] = value
        else if (value !== null && typeof value === 'object') flattenDictionary(value, path, target)
      }
      return target
    }

    function createStore(initial) {
      let value = initial
      const listeners = new Set()
      return {
        getSnapshot: () => value,
        subscribe: (listener) => {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        set: (next) => {
          if (Object.is(next, value)) return
          value = next
          for (const listener of [...listeners]) listener()
        },
      }
    }

    const statsStore = createStore({ phase: 'idle', data: null, error: null, refreshing: false, fetchedAt: 0 })
    let statsSequence = 0

    async function api(path) {
      const response = await fetch(`${BASE}${path}`, {
        method: 'GET',
        credentials: 'same-origin',
        headers: { accept: 'application/json', 'x-dsh-spend-tracker': '1' },
      })
      let data = {}
      try { data = await response.json() } catch { data = {} }
      if (!response.ok || data?.ok !== true) {
        const error = new Error(typeof data?.code === 'string' ? data.code : `HTTP ${response.status}`)
        error.code = data?.code
        error.status = response.status
        throw error
      }
      return data
    }

    async function refreshStats(options = {}) {
      const force = options.force === true
      const sequence = ++statsSequence
      const previous = statsStore.getSnapshot()
      statsStore.set({
        ...previous,
        phase: previous.data === null ? 'loading' : 'ready',
        refreshing: true,
        error: null,
      })
      try {
        const params = new URLSearchParams()
        if (force) {
          params.set('force', '1')
          params.set('forceBalance', '1')
        }
        params.set('offset', String(-new Date().getTimezoneOffset()))
        const data = await api(`/stats?${params.toString()}`)
        if (sequence !== statsSequence) return
        statsStore.set({ phase: 'ready', data, error: null, refreshing: false, fetchedAt: Date.now() })
      } catch (failure) {
        if (sequence !== statsSequence) return
        const current = statsStore.getSnapshot()
        statsStore.set({
          ...current,
          phase: current.data === null ? 'error' : 'ready',
          refreshing: false,
          error: failure instanceof Error ? failure.message : String(failure),
          fetchedAt: current.fetchedAt,
        })
      }
    }

    const turnStores = new Map()
    const turnFetches = new Map()

    function turnStoreFor(sessionId) {
      let store = turnStores.get(sessionId)
      if (store === undefined) {
        store = createStore({ phase: 'idle', data: null, error: null, loading: false, fetchedAt: 0 })
        turnStores.set(sessionId, store)
      }
      return store
    }

    function ensureTurnCost(sessionId, minFetchedAt, force = false) {
      const store = turnStoreFor(sessionId)
      const current = store.getSnapshot()
      if (!force && current.fetchedAt > 0 && current.fetchedAt >= minFetchedAt) return Promise.resolve()
      const inFlight = turnFetches.get(sessionId)
      if (inFlight !== undefined) {
        if (force || inFlight.startedAt < minFetchedAt) {
          // The in-flight read started before this turn ended; re-read once it settles.
          return inFlight.promise.then(() => ensureTurnCost(sessionId, minFetchedAt, force))
        }
        return inFlight.promise
      }
      const startedAt = Date.now()
      store.set({
        ...current,
        phase: current.data === null ? 'loading' : current.phase,
        loading: true,
        error: null,
      })
      const request = api(`/session?sessionId=${encodeURIComponent(sessionId)}`).then((data) => {
        store.set({ phase: 'ready', data, error: null, loading: false, fetchedAt: Date.now() })
      }).catch((failure) => {
        store.set({
          ...store.getSnapshot(),
          phase: 'error',
          loading: false,
          error: failure instanceof Error ? failure.message : String(failure),
          fetchedAt: Date.now(),
        })
      }).finally(() => {
        const latest = turnFetches.get(sessionId)
        if (latest !== undefined && latest.promise === request) turnFetches.delete(sessionId)
      })
      turnFetches.set(sessionId, { promise: request, startedAt })
      return request
    }

    function formatCost(value) {
      if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return '¥0.0'
      if (value < 0.05) return '<¥0.1'
      return `¥${(Math.round(value * 10) / 10).toFixed(1)}`
    }

    function formatApproxCost(value) {
      const formatted = formatCost(value)
      return formatted.startsWith('<') ? formatted : `≈${formatted}`
    }

    function currencySymbol(currency) {
      return currency === 'USD' ? '$' : '¥'
    }

    function formatBalance(value, currency) {
      const symbol = currencySymbol(currency)
      const number = Number(value)
      if (!Number.isFinite(number)) return `${symbol}${String(value)}`
      try {
        return `${symbol}${new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(number)}`
      } catch {
        return `${symbol}${number.toFixed(2)}`
      }
    }

    function formatTokens(value) {
      if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return '0'
      try {
        return new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(value)
      } catch {
        return String(Math.round(value))
      }
    }

    function formatPercent(value) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return '0%'
      return `${(value * 100).toFixed(1).replace(/\.0$/, '')}%`
    }

    function formatTime(milliseconds) {
      if (typeof milliseconds !== 'number' || !Number.isFinite(milliseconds)) return ''
      try {
        return new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(milliseconds))
      } catch {
        return new Date(milliseconds).toLocaleTimeString()
      }
    }

    function parseDateKey(key) {
      const [year, month, day] = String(key).split('-').map(Number)
      return new Date(year, (month || 1) - 1, day || 1)
    }

    function formatDay(key) {
      try { return new Intl.DateTimeFormat(undefined, { month: 'numeric', day: 'numeric' }).format(parseDateKey(key)) } catch { return String(key) }
    }

    function formatWeekday(key) {
      try { return new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(parseDateKey(key)) } catch { return String(key) }
    }

    function workspaceName(cwd) {
      if (typeof cwd !== 'string' || cwd.trim() === '') return ''
      const parts = cwd.split(/[\\/]+/).filter(Boolean)
      return parts.length === 0 ? cwd : parts[parts.length - 1]
    }

    function walletTotals(wallets) {
      const totals = new Map()
      for (const wallet of Array.isArray(wallets) ? wallets : []) {
        if (wallet === null || typeof wallet !== 'object') continue
        const currency = wallet.currency === 'USD' ? 'USD' : (wallet.currency === 'CNY' ? 'CNY' : String(wallet.currency || 'CNY'))
        const value = Number(wallet.balance)
        if (!Number.isFinite(value)) continue
        totals.set(currency, (totals.get(currency) || 0) + value)
      }
      return totals
    }

    function SpendGlyph({ size = 20 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      },
      h('circle', { cx: 12, cy: 12, r: 8.5 }),
      h('path', { d: 'M8.2 8.4 12 12l3.8-3.6' }),
      h('path', { d: 'M12 12v4.6' }),
      h('path', { d: 'M8.8 12.4h6.4' }),
      h('path', { d: 'M8.8 14.6h6.4' }))
    }

    function SpendNavIcon({ size }) {
      return h(SpendGlyph, { size: size || 20 })
    }

    function TurnCost({ turn, sessionId, useCost, t }) {
      const state = useCost((snapshot) => snapshot)
      const minFetchedAt = typeof turn?.end?.time === 'number' ? turn.end.time : 0
      const turnNumber = turn?.turn
      useEffect(() => {
        void ensureTurnCost(sessionId, minFetchedAt)
      }, [sessionId, minFetchedAt])
      const data = state.data
      const row = data?.turns?.find((item) => item.turn === turnNumber)
      if (row !== undefined) {
        const cost = formatCost(row.cost)
        const total = formatCost(row.cumulativeCost)
        const shownCost = formatApproxCost(row.cost)
        const shownTotal = formatApproxCost(row.cumulativeCost)
        const showTotal = Math.abs(row.cumulativeCost - row.cost) > 1e-9
        const tokens = formatTokens(row.tokens)
        const unpriced = row.unpricedCalls > 0 ? ` · ${t('metric.unpriced', { count: row.unpricedCalls })}` : ''
        const aria = t('turn.aria', { cost, total })
        const children = [
          h(SpendGlyph, { key: 'icon', size: 15 }),
          h('span', { key: 'turn', className: 'dsh-spend-turn-part' },
            h('span', { className: 'dsh-spend-turn-label' }, t('turn.thisTurn')),
            h('strong', { className: 'dsh-spend-turn-value' }, shownCost)),
        ]
        if (showTotal) {
          children.push(
            h('span', { key: 'sep', className: 'dsh-spend-turn-sep', 'aria-hidden': true }, '·'),
            h('span', { key: 'total', className: 'dsh-spend-turn-part' },
              h('span', { className: 'dsh-spend-turn-label' }, t('turn.sessionTotal')),
              h('strong', { className: 'dsh-spend-turn-value' }, shownTotal)),
          )
        }
        children.push(h('span', { key: 'meta', className: 'dsh-spend-turn-meta' },
          `${t('metric.tokens', { value: tokens })}${unpriced}`))
        return h('div', {
          className: 'dsh-spend-turn',
          role: 'group',
          'aria-label': aria,
          title: `${aria}${unpriced} · ${t('metric.tokens', { value: tokens })}`,
        }, children)
      }
      if (state.loading || state.phase === 'loading') {
        return h('div', { className: 'dsh-spend-turn dsh-spend-turn-loading', role: 'status' },
          h(SpendGlyph, { size: 15 }),
          h('span', null, t('turn.loading')))
      }
      if (state.phase === 'error') {
        return h('div', { className: 'dsh-spend-turn dsh-spend-turn-error', role: 'status' },
          h(SpendGlyph, { size: 15 }),
          h('span', null, t('turn.error')),
          h('button', {
            type: 'button',
            className: 'dsh-spend-turn-retry',
            onClick: () => { void ensureTurnCost(sessionId, minFetchedAt, true) },
          }, t('retry')))
      }
      return null
    }

    function BalanceCard({ balance, onRetry, t }) {
      const status = balance?.status || 'unavailable'
      const normal = walletTotals(balance?.normalWallets)
      const bonus = walletTotals(balance?.bonusWallets)
      const currencies = [...new Set([...normal.keys(), ...bonus.keys()])]
      let content
      if (status === 'ready' && currencies.length > 0) {
        content = h('div', { className: 'dsh-spend-balanceLines' },
          currencies.map((currency) => h('div', { key: currency, className: 'dsh-spend-balanceLine' },
            h('div', { className: 'dsh-spend-balanceValue' }, formatBalance((normal.get(currency) || 0) + (bonus.get(currency) || 0), currency)),
            h('div', { className: 'dsh-spend-balanceBreakdown' },
              h('span', null, `${t('balance.normal')} ${formatBalance(normal.get(currency) || 0, currency)}`),
              h('span', { className: 'dsh-spend-dot', 'aria-hidden': true }, '·'),
              h('span', null, `${t('balance.bonus')} ${formatBalance(bonus.get(currency) || 0, currency)}`)))))
        if (balance.fetchedAt) {
          content = h(React.Fragment, null, content,
            h('div', { className: 'dsh-spend-balanceMeta' },
              t('balance.updatedAt', { time: formatTime(balance.fetchedAt) }),
              balance.stale ? ` · ${t('balance.stale')}` : ''))
        }
      } else if (status === 'ready') {
        content = h('div', { className: 'dsh-spend-balanceValue' }, t('balance.empty'))
      } else if (status === 'signed-out') {
        content = [h('div', { key: 'status', className: 'dsh-spend-balanceValue dsh-spend-balanceMuted' }, t('balance.signedOut')),
          h('div', { key: 'hint', className: 'dsh-spend-balanceMeta' }, t('balance.signedOutHint'))]
      } else if (status === 'loading') {
        content = [h('div', { key: 'status', className: 'dsh-spend-balanceValue dsh-spend-balanceMuted' }, t('balance.loading')),
          h('div', { key: 'hint', className: 'dsh-spend-balanceMeta' }, t('balance.loadingHint'))]
      } else if (status === 'unavailable') {
        content = [h('div', { key: 'status', className: 'dsh-spend-balanceValue dsh-spend-balanceMuted' }, t('balance.unavailable')),
          h('div', { key: 'hint', className: 'dsh-spend-balanceMeta' }, t('balance.unavailableHint'))]
      } else {
        content = [h('div', { key: 'status', className: 'dsh-spend-balanceValue dsh-spend-balanceMuted' }, t('balance.failed')),
          h('div', { key: 'hint', className: 'dsh-spend-balanceMeta' }, t('balance.failedHint')),
          typeof onRetry === 'function'
            ? h('button', {
              key: 'retry',
              type: 'button',
              className: 'dsh-spend-balanceRetry',
              onClick: onRetry,
            }, t('retry'))
            : null]
      }
      return h('section', { className: 'dsh-spend-card dsh-spend-balance', 'aria-label': t('balance.title') },
        h('div', { className: 'dsh-spend-cardLabel' }, t('balance.title')),
        content)
    }

    function RangeCard({ rangeKey, period, selected, onSelect, t }) {
      const unpricedCalls = typeof period.unpricedCalls === 'number' ? period.unpricedCalls : 0
      const unpriced = unpricedCalls > 0 ? ` · ${t('metric.unpriced', { count: unpricedCalls })}` : ''
      const value = period.cost === 0 && unpricedCalls > 0 ? '—' : formatCost(period.cost)
      return h('button', {
        type: 'button',
        className: `dsh-spend-card dsh-spend-range${selected ? ' dsh-spend-rangeSelected' : ''}`,
        'aria-pressed': selected,
        title: t('rangeHint'),
        onClick: () => onSelect(rangeKey),
      },
      h('span', { className: 'dsh-spend-cardLabelRow' },
        h('span', { className: 'dsh-spend-cardLabel' }, t(`range.${rangeKey}`)),
        h('span', { className: 'dsh-spend-tag' }, t('estimateTag'))),
      h('span', { className: 'dsh-spend-rangeValue' }, value),
      h('span', { className: 'dsh-spend-rangeMeta' },
        `${t('metric.calls', { count: period.calls })} · ${t('metric.sessions', { count: period.sessions })}${unpriced}`))
    }

    function chartPoints(data, selected) {
      if (selected === 'today') {
        return (Array.isArray(data.hourly) ? data.hourly : []).map((item) => ({
          key: `h-${item.hour}`,
          title: `${String(item.hour).padStart(2, '0')}:00`,
          short: item.hour % 3 === 0 ? String(item.hour).padStart(2, '0') : '',
          cost: item.cost,
          calls: item.calls,
          tokens: item.tokens,
          unpricedCalls: item.unpricedCalls,
        }))
      }
      const daily = Array.isArray(data.daily) ? data.daily : []
      const days = selected === 'week' ? daily.slice(-7) : daily
      return days.map((item, index) => ({
        key: item.date,
        title: selected === 'week' ? `${formatWeekday(item.date)} ${formatDay(item.date)}` : formatDay(item.date),
        short: selected === 'week'
          ? formatWeekday(item.date)
          : (index % 5 === 0 || index === days.length - 1 ? formatDay(item.date) : ''),
        cost: item.cost,
        calls: item.calls,
        tokens: item.tokens,
        unpricedCalls: item.unpricedCalls,
      }))
    }

    function TrendPanel({ data, selected, period, t }) {
      const points = useMemo(() => chartPoints(data, selected), [data, selected])
      const [activeIndex, setActiveIndex] = useState(null)
      useEffect(() => { setActiveIndex(null) }, [selected])
      const maxCost = points.reduce((max, point) => Math.max(max, point.cost || 0), 0)
      const detail = [
        t('metric.calls', { count: period.calls }),
        t('metric.tokens', { value: formatTokens(period.tokens) }),
        t('metric.cacheHit', { value: formatPercent(period.cacheHitRate) }),
        ...(period.unpricedCalls > 0 ? [t('metric.unpriced', { count: period.unpricedCalls })] : []),
      ].join(' · ')
      const bars = points.map((point, index) => {
        const height = maxCost > 0 && point.cost > 0 ? Math.max(6, (point.cost / maxCost) * 100) : 0
        const cost = formatCost(point.cost)
        const unpriced = point.unpricedCalls > 0 ? ` · ${t('metric.unpriced', { count: point.unpricedCalls })}` : ''
        const aria = `${t('chart.barAria', {
          label: point.title,
          cost,
          calls: t('metric.calls', { count: point.calls }),
          tokens: t('metric.tokens', { value: formatTokens(point.tokens) }),
        })}${unpriced}`
        return h('div', { key: point.key, className: 'dsh-spend-barCol' },
          h('div', { className: 'dsh-spend-barTrack' },
            h('button', {
              type: 'button',
              className: 'dsh-spend-barButton',
              'aria-label': aria,
              'aria-pressed': activeIndex === index,
              title: aria,
              onClick: () => setActiveIndex(activeIndex === index ? null : index),
              onMouseEnter: () => setActiveIndex(index),
              onFocus: () => setActiveIndex(index),
            }, h('span', {
              className: `dsh-spend-bar${activeIndex === index ? ' dsh-spend-barActive' : ''}`,
              style: { height: height > 0 ? `${height}%` : '2px' },
            }))),
          h('span', { className: 'dsh-spend-barLabel', 'aria-hidden': true }, point.short || ''))
      })
      const activePoint = activeIndex === null ? undefined : points[activeIndex]
      let readout = t('chart.hint')
      if (activePoint !== undefined) {
        const unpriced = activePoint.unpricedCalls > 0 ? ` · ${t('metric.unpriced', { count: activePoint.unpricedCalls })}` : ''
        readout = `${t('chart.barAria', {
          label: activePoint.title,
          cost: formatCost(activePoint.cost),
          calls: t('metric.calls', { count: activePoint.calls }),
          tokens: t('metric.tokens', { value: formatTokens(activePoint.tokens) }),
        })}${unpriced}`
      }
      const rangeLabel = t(`range.${selected}`)
      return h('section', { className: 'dsh-spend-panel dsh-spend-trend', 'aria-label': t('section.trend') },
        h('div', { className: 'dsh-spend-panelHead' },
          h('div', { className: 'dsh-spend-panelTitle' },
            h('h2', null, t('section.trend')),
            h('span', { className: 'dsh-spend-panelMode' }, `${rangeLabel} · ${selected === 'today' ? t('section.trendToday') : t('section.trendRange')}`)),
          h('span', { className: 'dsh-spend-panelDetail' }, detail)),
        period.calls === 0
          ? h('div', { className: 'dsh-spend-chartEmpty' }, t('chart.empty'))
          : [
            h('div', { key: 'summary', className: 'dsh-spend-chartSummary' },
              h('span', { className: 'dsh-spend-chartReadout' }, readout),
              maxCost > 0 ? h('span', { className: 'dsh-spend-chartPeak' }, t('chart.highest', { cost: formatCost(maxCost) })) : null),
            h('div', { key: 'chart', className: 'dsh-spend-chart', role: 'group', 'aria-label': t('section.trend') },
              h('div', { className: 'dsh-spend-bars' }, bars)),
          ])
    }

    function ModelsPanel({ period, rangeLabel, t }) {
      const totalCost = period.cost
      return h('section', { className: 'dsh-spend-panel dsh-spend-models', 'aria-label': t('section.models') },
        h('div', { className: 'dsh-spend-panelHead' },
          h('div', { className: 'dsh-spend-panelTitle' },
            h('h2', null, t('section.models')),
            h('span', { className: 'dsh-spend-panelMode' }, rangeLabel))),
        (Array.isArray(period.models) && period.models.length > 0)
          ? h('div', { className: 'dsh-spend-modelList' },
            period.models.map((model) => {
              const share = totalCost > 0 ? model.cost / totalCost : 0
              const width = totalCost > 0 ? Math.max(0, Math.min(100, share * 100)) : 0
              const meta = [
                t('metric.calls', { count: model.calls }),
                t('metric.tokens', { value: formatTokens(model.tokens) }),
                ...(model.unpricedCalls > 0 ? [t('metric.unpriced', { count: model.unpricedCalls })] : []),
              ].join(' · ')
              const value = model.cost === 0 && model.unpricedCalls > 0
                ? t('section.unpriced')
                : `${formatCost(model.cost)}${totalCost > 0 ? ` · ${formatPercent(share)}` : ''}`
              return h('div', { key: model.model, className: 'dsh-spend-modelRow' },
                h('div', { className: 'dsh-spend-modelHead' },
                  h('span', { className: 'dsh-spend-modelName' }, model.label),
                  h('span', { className: 'dsh-spend-modelValue' }, value)),
                h('div', { className: 'dsh-spend-modelTrack', 'aria-hidden': true },
                  h('div', { className: 'dsh-spend-modelFill', style: { width: `${width}%` } })),
                h('div', { className: 'dsh-spend-modelMeta' }, meta))
            }))
          : h('div', { className: 'dsh-spend-panelEmpty' }, t('section.modelsEmpty')))
    }

    function SessionsPanel({ period, rangeLabel, openSession, t }) {
      const sessions = Array.isArray(period.topSessions) ? period.topSessions : []
      return h('section', { className: 'dsh-spend-panel dsh-spend-sessions', 'aria-label': t('section.sessions') },
        h('div', { className: 'dsh-spend-panelHead' },
          h('div', { className: 'dsh-spend-panelTitle' },
            h('h2', null, t('section.sessions')),
            h('span', { className: 'dsh-spend-panelMode' }, rangeLabel))),
        sessions.length > 0
          ? h('div', { className: 'dsh-spend-sessionList' },
            sessions.map((session) => {
              const title = session.title || t('untitled')
              const workspace = workspaceName(session.cwd)
              const meta = [
                ...(workspace === '' ? [] : [workspace]),
                t('metric.calls', { count: session.calls }),
                t('metric.tokens', { value: formatTokens(session.tokens) }),
              ].join(' · ')
              const interactive = typeof openSession === 'function'
              const tag = interactive ? 'button' : 'div'
              const props = {
                key: session.sessionId,
                className: `dsh-spend-sessionRow${interactive ? ' dsh-spend-sessionButton' : ''}`,
                title,
              }
              if (interactive) {
                props.type = 'button'
                props['aria-label'] = `${t('section.openSession', { title })} · ${meta} · ${formatCost(session.cost)}`
                props.onClick = () => openSession(session.sessionId)
              }
              return h(tag, props,
                h('span', { className: 'dsh-spend-sessionMain' },
                  h('span', { className: 'dsh-spend-sessionTitle' }, title),
                  h('span', { className: 'dsh-spend-sessionMeta' }, meta)),
                h('span', { className: 'dsh-spend-sessionCost' }, formatCost(session.cost)))
            }))
          : h('div', { className: 'dsh-spend-panelEmpty' }, t('section.sessionsEmpty')))
    }

    function SpendPage({ useStats, refresh, openSession, t }) {
      const snapshot = useStats((state) => state)
      const [selected, setSelected] = useState('week')

      useEffect(() => {
        void refresh({ force: false })
        const timer = window.setInterval(() => {
          if (document.visibilityState !== 'hidden') void refresh({ force: false })
        }, POLL_MS)
        const onFocus = () => { void refresh({ force: false }) }
        window.addEventListener('focus', onFocus)
        return () => {
          window.clearInterval(timer)
          window.removeEventListener('focus', onFocus)
        }
      }, [refresh])

      const data = snapshot.data
      const header = h('div', { className: 'dsh-spend-heading' },
        h('div', { className: 'dsh-spend-headingText' },
          h('div', { className: 'dsh-spend-titleRow' },
            h('h1', { tabIndex: -1 }, t('title')),
            h('span', { className: 'dsh-spend-estimateTag' }, t('estimateTag'))),
          h('p', { className: 'dsh-spend-subtitle' }, t('subtitle')),
          data !== null && typeof data.pricingUpdatedAt === 'string'
            ? h('p', { className: 'dsh-spend-pricing' }, t('pricingNote', { date: data.pricingUpdatedAt }))
            : null),
        h('div', { className: 'dsh-spend-headerActions' },
          data !== null && typeof data.generatedAt === 'number'
            ? h('span', { className: 'dsh-spend-updated' }, t('updatedAt', { time: formatTime(data.generatedAt) }))
            : null,
          h('button', {
            type: 'button',
            className: 'dsh-spend-button',
            disabled: snapshot.refreshing,
            'aria-busy': snapshot.refreshing || undefined,
            onClick: () => { void refresh({ force: true }) },
          }, snapshot.refreshing ? t('refreshing') : t('refresh'))))

      if (data === null) {
        const failed = snapshot.phase === 'error'
        return h('div', { className: 'dsh-spend-page', 'data-dsh-spend-page': '' },
          h('div', { className: 'dsh-spend-scroll' },
            h('div', { className: 'dsh-spend-content' },
              header,
              h('div', { className: 'dsh-spend-state', role: failed ? 'alert' : 'status' },
                failed ? null : h('span', { className: 'dsh-spend-spinner', 'aria-hidden': true }),
                h('h2', { className: 'dsh-spend-stateTitle' }, failed ? t('loadFailed') : t('loading')),
                failed
                  ? h('button', {
                    type: 'button',
                    className: 'dsh-spend-button dsh-spend-buttonPrimary',
                    disabled: snapshot.refreshing,
                    onClick: () => { void refresh({ force: true }) },
                  }, t('retry'))
                  : null))))
      }

      const period = data.periods?.[selected] || data.periods?.week
      const warnings = []
      if (snapshot.error !== null) warnings.push(t('stale'))
      if (data.listFailed) warnings.push(t('listFailed'))
      if (typeof data.skippedSessions === 'number' && data.skippedSessions > 0) {
        warnings.push(t('partial', { count: data.skippedSessions }))
      }

      return h('div', { className: 'dsh-spend-page', 'data-dsh-spend-page': '' },
        h('div', { className: 'dsh-spend-scroll' },
          h('div', { className: 'dsh-spend-content' },
            header,
            warnings.length > 0
              ? h('div', { className: 'dsh-spend-notice', role: 'status' },
                h('span', { className: 'dsh-spend-noticeDot', 'aria-hidden': true }),
                h('span', null, warnings.join(' ')))
              : null,
            h('div', { className: 'dsh-spend-top' },
              h(BalanceCard, { balance: data.balance, onRetry: () => { void refresh({ force: true }) }, t }),
              ['today', 'week', 'month'].map((rangeKey) => h(RangeCard, {
                key: rangeKey,
                rangeKey,
                period: data.periods?.[rangeKey] || {},
                selected: selected === rangeKey,
                onSelect: setSelected,
                t,
              }))),
            h('p', { className: 'dsh-spend-rangeHint' }, t('rangeHint')),
            period === undefined
              ? null
              : [
                h(TrendPanel, { key: 'trend', data, selected, period, t }),
                h('div', { key: 'details', className: 'dsh-spend-grid' },
                  h(ModelsPanel, { period, rangeLabel: t(`range.${selected}`), t }),
                  h(SessionsPanel, { period, rangeLabel: t(`range.${selected}`), openSession, t })),
              ],
            h('div', { className: 'dsh-spend-notes' },
              h('p', { className: 'dsh-spend-legend' }, t('legend')),
              h('p', { className: 'dsh-spend-footer' }, t('footer'))))))
    }

    const STYLES = `
.dsh-spend-page {
  display: flex; width: 100%; height: 100%; min-width: 0; min-height: 0; overflow: hidden;
  color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base);
  font-size: 14px; line-height: 1.6; container-type: inline-size;
}
.dsh-spend-scroll { flex: 1; min-height: 0; overflow: auto; scrollbar-gutter: stable; }
.dsh-spend-content {
  box-sizing: border-box; max-width: calc(960px + 2 * clamp(20px, 4vw, 48px)); min-height: 100%;
  margin: 0 auto; padding: 0 clamp(20px, 4vw, 48px) 48px;
}
.dsh-spend-heading { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 20px; padding-top: 28px; }
[data-platform='darwin'] .dsh-spend-heading { padding-top: calc(28px + var(--dsh-frame-top-clearance, 0px)); }
.dsh-spend-headingText { min-width: 0; }
.dsh-spend-titleRow { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.dsh-spend-heading h1 { margin: 0; font-size: 20px; font-weight: 500; line-height: 28px; }
.dsh-spend-subtitle { max-width: 660px; margin: 6px 0 0; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 20px; }
.dsh-spend-pricing { margin: 4px 0 0; color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px; }
.dsh-spend-estimateTag, .dsh-spend-tag {
  display: inline-flex; align-items: center; flex: none; padding: 1px 7px; border: 0.5px solid color-mix(in srgb, var(--dsw-alias-state-business-primary) 35%, var(--dsw-alias-border-l1));
  border-radius: 999px; background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 8%, transparent);
  color: var(--dsw-alias-state-business-primary); font-size: 11px; line-height: 16px; white-space: nowrap;
}
.dsh-spend-headerActions { display: flex; flex: none; flex-wrap: wrap; align-items: center; gap: 10px; }
.dsh-spend-updated { color: var(--dsw-alias-label-tertiary); font-size: 12px; font-variant-numeric: tabular-nums; }
.dsh-spend-button {
  display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; height: 32px; padding: 0 12px;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; line-height: 20px; white-space: nowrap; cursor: pointer;
}
.dsh-spend-button:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 2px; }
.dsh-spend-button:disabled { cursor: default; opacity: 0.45; }
.dsh-spend-buttonPrimary { border-color: var(--dsw-alias-button-primary-fill); background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); }
.dsh-spend-notice {
  display: flex; align-items: center; gap: 8px; margin-bottom: 16px; padding: 8px 12px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 45%, var(--dsw-alias-border-l1));
  border-radius: 8px; background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 8%, transparent);
  color: var(--dsw-alias-label-primary); font-size: 12px; line-height: 18px;
}
.dsh-spend-noticeDot { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-state-warn-primary); }
.dsh-spend-top { display: grid; grid-template-columns: minmax(0, 1.25fr) repeat(3, minmax(0, 1fr)); gap: 12px; margin-bottom: 8px; }
.dsh-spend-card {
  display: flex; flex-direction: column; align-items: stretch; box-sizing: border-box; min-width: 0; min-height: 118px;
  padding: 16px; border: 0.5px solid var(--dsw-alias-border-l1); border-radius: var(--dsw-radius-md, 12px);
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); text-align: left;
}
.dsh-spend-balance { border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 24%, var(--dsw-alias-border-l1)); background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 4%, var(--dsw-alias-bg-layer-1)); }
.dsh-spend-cardLabel { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; }
.dsh-spend-cardLabelRow { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.dsh-spend-balanceValue { margin-top: 6px; font-size: 24px; font-weight: 500; line-height: 32px; letter-spacing: -0.01em; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.dsh-spend-balanceMuted { font-size: 16px; line-height: 24px; }
.dsh-spend-balanceBreakdown { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 4px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; font-variant-numeric: tabular-nums; }
.dsh-spend-balanceMeta { margin-top: auto; padding-top: 8px; color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px; }
.dsh-spend-balanceRetry { align-self: flex-start; margin-top: 6px; padding: 0; border: 0; background: transparent; color: var(--dsw-alias-state-business-primary); font: inherit; font-size: 12px; line-height: 18px; cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
.dsh-spend-balanceRetry:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 2px; border-radius: 2px; }
.dsh-spend-dot { color: var(--dsw-alias-label-tertiary); }
.dsh-spend-range { cursor: pointer; font: inherit; transition: border-color 120ms ease, background-color 120ms ease; }
.dsh-spend-range:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 2px; }
.dsh-spend-rangeSelected { border-color: var(--dsw-alias-state-business-primary); background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 7%, var(--dsw-alias-bg-layer-1)); }
.dsh-spend-rangeValue { margin-top: 6px; font-size: 22px; font-weight: 500; line-height: 30px; font-variant-numeric: tabular-nums; }
.dsh-spend-rangeMeta { margin-top: auto; padding-top: 6px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; font-variant-numeric: tabular-nums; }
.dsh-spend-rangeHint { margin: 0 0 16px; color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px; }
.dsh-spend-panel { box-sizing: border-box; min-width: 0; padding: 16px; border: 0.5px solid var(--dsw-alias-border-l1); border-radius: var(--dsw-radius-md, 12px); background: var(--dsw-alias-bg-layer-1); }
.dsh-spend-panelHead { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 8px 16px; margin-bottom: 14px; }
.dsh-spend-panelHead h2 { margin: 0; font-size: 14px; font-weight: 500; line-height: 20px; }
.dsh-spend-panelTitle { display: flex; align-items: baseline; gap: 8px; }
.dsh-spend-panelMode { color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px; }
.dsh-spend-panelDetail { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; font-variant-numeric: tabular-nums; }
.dsh-spend-trend { margin-bottom: 16px; }
.dsh-spend-chartSummary { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 16px; min-height: 20px; margin-bottom: 8px; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; font-variant-numeric: tabular-nums; }
.dsh-spend-chartReadout { min-width: 0; }
.dsh-spend-chartPeak { flex: none; color: var(--dsw-alias-label-tertiary); white-space: nowrap; }
.dsh-spend-chart { overflow-x: auto; }
.dsh-spend-bars { display: flex; align-items: stretch; gap: 4px; min-width: 0; height: 168px; padding: 8px 2px 0; }
.dsh-spend-barCol { display: flex; flex: 1 1 0; flex-direction: column; align-items: stretch; min-width: 10px; height: 100%; }
.dsh-spend-barTrack { display: flex; flex: 1; align-items: flex-end; justify-content: center; min-height: 0; }
.dsh-spend-barButton { display: flex; flex: 1; align-items: flex-end; justify-content: center; height: 100%; min-width: 0; padding: 0; border: 0; border-radius: 4px; background: transparent; cursor: pointer; }
.dsh-spend-barButton:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 1px; }
.dsh-spend-bar { display: block; width: 100%; max-width: 26px; min-height: 2px; border-radius: 4px 4px 2px 2px; background: var(--dsw-alias-state-business-primary); opacity: 0.8; }
.dsh-spend-barActive { opacity: 1; }
.dsh-spend-barLabel { height: 24px; overflow: hidden; padding-top: 6px; color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 14px; text-align: center; white-space: nowrap; font-variant-numeric: tabular-nums; }
.dsh-spend-chartEmpty, .dsh-spend-panelEmpty { display: flex; align-items: center; justify-content: center; min-height: 120px; color: var(--dsw-alias-label-tertiary); font-size: 12px; text-align: center; }
.dsh-spend-panelEmpty { min-height: 96px; }
.dsh-spend-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr); gap: 16px; margin-bottom: 16px; }
.dsh-spend-modelList, .dsh-spend-sessionList { display: flex; flex-direction: column; gap: 12px; }
.dsh-spend-modelRow { display: flex; flex-direction: column; }
.dsh-spend-modelHead { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
.dsh-spend-modelName { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; line-height: 18px; }
.dsh-spend-modelValue { flex: none; font-size: 12px; font-variant-numeric: tabular-nums; }
.dsh-spend-modelTrack { height: 4px; margin-top: 6px; overflow: hidden; border-radius: 2px; background: var(--dsw-alias-border-l1); }
.dsh-spend-modelFill { height: 100%; border-radius: 2px; background: var(--dsw-alias-state-business-primary); }
.dsh-spend-modelMeta { margin-top: 4px; color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px; font-variant-numeric: tabular-nums; }
.dsh-spend-sessionRow { display: flex; align-items: center; gap: 12px; width: 100%; box-sizing: border-box; padding: 0; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; }
.dsh-spend-sessionButton { padding: 6px 8px; margin: -6px -8px; width: calc(100% + 16px); border-radius: 8px; cursor: pointer; }
.dsh-spend-sessionButton:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 0; }
.dsh-spend-sessionMain { display: flex; flex: 1; flex-direction: column; min-width: 0; gap: 2px; }
.dsh-spend-sessionTitle { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; line-height: 18px; }
.dsh-spend-sessionMeta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px; font-variant-numeric: tabular-nums; }
.dsh-spend-sessionCost { flex: none; font-size: 13px; font-weight: 500; font-variant-numeric: tabular-nums; }
.dsh-spend-notes { display: flex; flex-direction: column; gap: 6px; }
.dsh-spend-legend { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; }
.dsh-spend-footer { margin: 0; color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 18px; }
.dsh-spend-state { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; min-height: 280px; padding: 24px; text-align: center; }
.dsh-spend-stateTitle { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 14px; font-weight: 400; }
.dsh-spend-spinner { width: 20px; height: 20px; box-sizing: border-box; border: 2px solid color-mix(in srgb, var(--dsw-alias-label-secondary) 28%, transparent); border-top-color: var(--dsw-alias-state-business-primary); border-radius: 50%; animation: dsh-spend-spin 0.8s linear infinite; }
@keyframes dsh-spend-spin { to { transform: rotate(360deg); } }
@media (hover: hover) {
  .dsh-spend-button:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
  .dsh-spend-buttonPrimary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover); }
  .dsh-spend-range:hover { background: var(--dsw-alias-interactive-bg-hover); }
  .dsh-spend-rangeSelected:hover { background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 10%, var(--dsw-alias-bg-layer-1)); }
  .dsh-spend-sessionButton:hover { background: var(--dsw-alias-interactive-bg-hover); }
  .dsh-spend-barButton:hover .dsh-spend-bar { opacity: 1; }
}
@media (prefers-reduced-motion: reduce) {
  .dsh-spend-spinner { animation: none; }
  .dsh-spend-range { transition: none; }
}
@container (max-width: 900px) {
  .dsh-spend-top { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .dsh-spend-balance { grid-column: 1 / -1; min-height: 0; }
  .dsh-spend-grid { grid-template-columns: minmax(0, 1fr); }
}
@container (max-width: 560px) {
  .dsh-spend-top { grid-template-columns: minmax(0, 1fr); }
  .dsh-spend-card { min-height: 0; }
  .dsh-spend-rangeMeta { margin-top: 0; }
  .dsh-spend-bars { gap: 2px; }
}

/* Per-turn cost row inside the Chat transcript. */
.dsh-spend-turn {
  display: inline-flex; flex-wrap: wrap; align-items: center; gap: 6px; max-width: 100%; box-sizing: border-box;
  margin: 4px 0 2px; padding: 4px 10px; border: 0.5px solid var(--dsw-alias-border-l1); border-radius: 999px;
  background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary);
  font-size: var(--dsh-content-font-size-secondary, 13px); line-height: 20px; font-variant-numeric: tabular-nums;
}
.dsh-spend-turn svg { flex: none; color: var(--dsw-alias-label-tertiary); }
.dsh-spend-turn-part { display: inline-flex; align-items: baseline; gap: 4px; white-space: nowrap; }
.dsh-spend-turn-label { color: var(--dsw-alias-label-secondary); }
.dsh-spend-turn-value { color: var(--dsw-alias-label-primary); font-weight: 500; }
.dsh-spend-turn-sep { color: var(--dsw-alias-label-tertiary); }
.dsh-spend-turn-meta { color: var(--dsw-alias-label-tertiary); font-size: 12px; white-space: nowrap; }
.dsh-spend-turn-loading, .dsh-spend-turn-error { color: var(--dsw-alias-label-tertiary); }
.dsh-spend-turn-retry { padding: 0; border: 0; background: transparent; color: var(--dsw-alias-state-business-primary); font: inherit; cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
.dsh-spend-turn-retry:focus-visible { outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 2px; border-radius: 2px; }
@media (max-width: 480px) {
  .dsh-spend-turn { border-radius: 10px; }
  .dsh-spend-turn-meta { flex-basis: 100%; padding-left: 21px; }
}
`

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh: flattenDictionary(zh), en: flattenDictionary(en) }), 'dsh-spend-tracker: dictionaries')
      const t = ctx.locale.bind(NS)
      ctx.effect(() => {
        if (typeof document === 'undefined') return () => {}
        const existing = document.getElementById(STYLE_ID)
        if (existing !== null) existing.remove()
        const style = document.createElement('style')
        style.id = STYLE_ID
        style.textContent = STYLES
        document.head.appendChild(style)
        return () => { style.remove() }
      }, 'dsh-spend-tracker: styles')

      const openSession = (sessionId) => {
        try {
          const workspace = ctx.get('uiWorkspace')
          if (workspace !== undefined && typeof workspace.openSession === 'function') workspace.openSession(sessionId)
        } catch (error) {
          console.warn('[dsh-spend-tracker] could not open session', error)
        }
      }

      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: PANEL_ID,
        locale: NS,
        inject: () => ({ hooks: { stats: statsStore }, refresh: refreshStats, openSession }),
      }, SpendPage))

      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 25,
        locale: NS,
        label: () => t('panel'),
      }, SpendNavIcon))

      ctx.slots.inject('conversation.chat.turnTail', () => ctx.slots.register({
        name: 'conversation.chat.turnTail',
        id: 'spend-turn',
        order: 10,
        locale: NS,
        inject: (sessionId) => ({ sessionId, hooks: { cost: turnStoreFor(sessionId) } }),
      }, TurnCost))
    }

    return { inject: ['slots', 'locale'], apply }
  },
})
