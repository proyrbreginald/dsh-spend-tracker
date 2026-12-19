# dsh-spend-tracker

为 DeepSeek Harness 增加费用可见性：每轮回复结束后显示本轮花费与截至本轮累计，在左侧栏增加「费用」页面，展示今日、近 7 天、近 30 天统计和当前 DeepSeek 账号余额。所有花费都是基于 token 用量的估算，不是平台账单。

仓库：<https://github.com/proyrbreginald/dsh-spend-tracker>

## 功能

- **逐轮费用**：每轮回复完成后，在回复下方显示一行 `本轮 ≈¥x.x · 截至本轮累计 ≈¥y.y`。首轮累计与本轮相同，因此只显示本轮；鼠标悬停可看到 token 数与未定价调用数。累计包含该会话派生的子代理花费与轮内压缩调用。
- **左侧栏费用页**：左侧栏新增「费用」入口。页面顶部显示当前账号的充值余额、赠送余额和合计；下方三张卡片分别显示今日、近 7 天、近 30 天花费，点击卡片切换下方统计范围。
- **可视化**：选中「今日」时按小时显示柱状图，选中近 7 天/近 30 天时按天显示柱状图；悬停、点按或用键盘聚焦柱子即可在图表上方看到花费、调用次数和 token 数，并显示峰值。图表下方显示所选时间段的模型分布（花费、占比、调用次数、token）与花费最高的会话，点击会话可直接打开。
- **高效率**：Host 按会话日志的 revision/seq 缓存折叠结果，只重新读取发生变化的会话；页面每 15 秒自动刷新，窗口重新获得焦点时也会刷新；余额默认缓存 60 秒，手动刷新会强制更新。
- **余额状态**：已登录但读取失败、未登录、账号服务未启用都会显示对应提示，不会把失败伪装成 0 元余额。
- **中文/英文界面**：页面和插件管理元数据均提供中英文。

## 安装

在 DSH 0.3.0-rc.4 的 Web profile 中安装本地目录：

```sh
git clone https://github.com/proyrbreginald/dsh-spend-tracker.git
```

然后在 DSH 的 **Plugins** 页面选择 **Add plugin**，选中克隆下来的 `dsh-spend-tracker` 目录。插件会出现在左侧栏（「费用」）和会话回复下方。

本插件的 `engines.dsh` 为 `^0.3.0-rc.4`，只声明对当前验证版本的支持。

## 使用

1. 发起一次对话；DeepSeek 回复结束后，回复下方出现费用行。
2. 点击左侧栏 **费用**：顶部查看账号余额，卡片查看今日/近 7 天/近 30 天估算花费；点击卡片切换趋势图、模型分布和花费最高的会话。
3. 点击 **刷新** 强制重新扫描会话并刷新余额；不点击时页面也会自动刷新。

费用金额按人民币显示到小数点后一位，并用「估算」标签与 `≈` 标明；小于 0.05 元的正数显示为 `<¥0.1`，避免显示成 `¥0.0` 造成误导。未定价调用导致花费未知时，卡片显示 `—` 并提示未定价次数。余额是账号接口返回的实际值，保留两位小数。

## 费用如何计算

插件读取本地会话日志中由 DSH 记录的模型调用信息：

- 模型路由来自 `request/context`（缺失时回退到 `request/header` 中的 `config.model`）；压缩摘要使用 `compaction/summary` 自带的模型与用量。
- token 用量来自 `assistant/message` 的 `usage`，以及 `assistant/attempt` / `assistant/message` 的紧凑流中最后一条 `chunk.type = 'usage'` 记录；失败重试只要留下了用量记录也会计入。`compaction/summary` 中记录的自动/手动压缩调用也会计入（轮内压缩计入对应轮次）。
- 输入 token 分为缓存命中、缓存未命中（含 cache write，如有）和输出 token；`reasoningTokens` 已包含在输出 token 中，不重复计费。
- 每次模型调用按**请求发起时间**所在的北京时间峰谷时段计价（接口按平台接收到请求的时间计费）：优先使用 `step/start` 或 `llm/retry-started` 的时间，其次使用流中最早时间戳，最后回退到结算事件时间；压缩摘要使用 `compaction/start` 时间。
- 今日/近 7 天/近 30 天按浏览器上报的本地 UTC 偏移划分自然日；Host 未收到偏移时使用配置的 `utcOffsetMinutes`（默认 480，即北京时间）。页面本地展示的日期与统计口径一致。
- 子代理会话（`origin: subagent` 或 `delegationDepth > 0`）的花费会按时间归入父会话对应轮次，并计入父会话累计；全局统计中每笔调用只计一次，不会重复。

### 官方单价（人民币，每百万 tokens）

| 模型 | 缓存命中（空闲/高峰） | 缓存未命中（空闲/高峰） | 输出（空闲/高峰） |
|---|---:|---:|---:|
| `deepseek-flash` | ¥0.02 / ¥0.04 | ¥1 / ¥2 | ¥4 / ¥8 |
| `deepseek-v4-pro` | ¥0.15 / ¥0.30 | ¥4.5 / ¥9 | ¥13.5 / ¥27 |

数据来源：[DeepSeek 模型 & 价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)（2026-12-19 读取）。旧模型名 `deepseek-v4-flash`、`deepseek-v4-flash-vision-exp` 按 `deepseek-flash` 计价。

**高峰时段**：北京时间周一至周五 09:00–12:00、14:00–18:00，不含中国法定节假日；其余时段、周末和节假日全天为空闲时段，价格是高峰的一半。已内置 2025、2026、2027 年国务院办公厅公布的法定节假日日期；更早或更晚的日期需通过 `holidays` 配置补充。

### 估算与真实账单的差异

- 这是根据会话日志中已记录的 token 用量和官方公开单价计算的估算值，不是 DeepSeek 平台的真实账单。平台优惠、赠送额度抵扣、汇率、API Key 与账号计费差异不会体现在估算中。
- 某些未在会话日志中记录用量的调用（例如部分标题生成请求）无法计入；它们通常 token 很少。会话中已记录用量的压缩摘要调用已经计入。
- 没有配置单价的模型（例如自定义第三方模型）不会被当作 0 元定价：其 token 仍用于统计，但费用显示为未定价，并在卡片/费用行中提示未定价调用次数。
- 无法读取的会话（格式迁移中、文件损坏等）会被跳过并在页面提示「统计可能不完整」，不会让整页失败。

### 余额

余额通过 DSH 已有的 DeepSeek 账号服务读取 `get_user_summary` 返回的充值钱包与赠送钱包，不额外保存或暴露账号 token。未登录、余额接口失败、账号服务未启用时分别显示对应状态。

## 配置（可选）

默认配置已内置，通常无需修改。需要覆盖价格、时区、节假日或缓存时，可在 profile 的 `cordis.patch.yml` 中按插件行配置：

```yaml
- id: dsh-spend-tracker
  name: dsh-spend-tracker
  config:
    # 本地自然日统计使用的 UTC 偏移（分钟），默认 480 即北京时间
    # 浏览器访问 /stats 时会自动带上当前本地偏移；此项用于未提供偏移的调用方
    utcOffsetMinutes: 480
    # 页面自动刷新时的会话扫描缓存（毫秒）
    scanCacheMs: 1000
    # 余额缓存（毫秒）
    balanceCacheMs: 60000
    # 单次余额读取等待上限（毫秒）
    balanceTimeoutMs: 8000
    # 覆盖某个模型的单价（元/百万 tokens，需同时给出 peak 和 offPeak）
    prices:
      deepseek-flash:
        cacheHit: { peak: 0.04, offPeak: 0.02 }
        cacheMiss: { peak: 2, offPeak: 1 }
        output: { peak: 8, offPeak: 4 }
    # 如需自定义别名，可映射到内置模型 id
    modelAliases:
      my-flash-alias: deepseek-flash
    # 提供后完全替换内置的 2025-2027 节假日列表；如需支持更晚年份，请补充新一年的放假日
    holidays:
      - '2026-01-01'
```

注意：`holidays` 是完整替换，不是追加；`prices` 中每个模型条目必须包含 `cacheHit`、`cacheMiss`、`output` 三组 `peak`/`offPeak` 数值。配置非法时插件会在加载时抛出错误，而不会静默使用错误价格。

## 数据、隐私与安全

- 仅读取本机会话日志，不修改任何会话，不向模型追加提示或工具。
- 对 DeepSeek 平台的网络请求只有余额读取，经 DSH 自带的 `deepseek-account` 服务发出，使用现有登录态。
- 费用接口为只读 GET，使用 DSH 的 `auth: 'required'`，并要求请求来自 owner 身份、同源页面且携带 `x-dsh-spend-tracker: 1` 请求头；不会返回 token 或会话正文。
- 插件不向 Agent 暴露任何工具。

## 已知限制

- 仅针对 Web 界面验证；Desktop 原生窗口中的自定义 HTTP 路由行为未验证。
- 子代理按时间归入父会话轮次；如果子代理用量发生在父会话两轮之间的空档，会归入之前最近的一轮。父会话已删除时，子代理会话会作为独立会话计入全局统计。
- 统计以会话日志中的请求开始时间/事件时间为准；不校正系统时钟偏差。
- 节假日表目前覆盖 2025-2027 年；其他年份的工作日高峰会按常规时段处理，直到通过配置补充节假日。
- 费用估算以人民币计价；如果账号以美元或其他币种结算，页面仍显示人民币估算值。
- 依赖 DSH `sidebar.panellist`、`main`、`conversation.chat.turnTail` 槽位和会话持久化接口；DSH 升级后若这些接口变化，可能需要更新。

## 开发与测试

纯费用计算在 `lib/cost.js` 中，不依赖 DSH，可直接用 Node 测试；`tests/host.test.mjs` 用内存服务验证路由、缓存、鉴权和余额状态。

```sh
cd dsh-spend-tracker
npm test
# 有 DSH 源码 checkout 时，再跑客户端注册与静态渲染检查
DSH_CHECKOUT=/path/to/deepseek-harness node tests/client.render.mjs
```

测试覆盖：官方峰谷价格与节假日、模型别名链、缓存命中/未命中与输出计价、会话折叠、紧凑流中的 attempt 用量、压缩摘要用量、按请求开始时间定价、子代理轮次归属、今日/7 天/30 天聚合、模型/会话排行、浏览器时区偏移、缓存失效、路由鉴权、余额各种状态和异常会话跳过；`tests/client.render.mjs` 还会在中英文下静态渲染页面、余额状态和逐轮费用行。

## English overview

**dsh-spend-tracker** adds a Spend page to the left sidebar and a compact cost row below every completed reply. It estimates CNY costs from token usage recorded in local DSH sessions using official DeepSeek peak/off-peak prices (with 2025-2027 Chinese holidays), prices each call by its request start time, includes retry attempts and compaction summaries, attributes subagent spend to the parent conversation, caches folds by session revision, and reads the signed-in DeepSeek account balance through DSH's existing account service. Amounts are rounded to one decimal place (positive values below ¥0.05 display as `<¥0.1`) and are clearly labeled as estimates; they are not the platform invoice. Install the local directory through **Plugins → Add plugin**. Requires DSH `^0.3.0-rc.4`. Tests run with `npm test`; client registration and static render checks run with `DSH_CHECKOUT=/path/to/dsh-checkout node tests/client.render.mjs`.

## License

[MIT](LICENSE)
