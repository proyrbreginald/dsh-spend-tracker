# Changelog

## 1.0.0 — 2026-12-19

- Add the left-sidebar **费用 / Spend** page with today, last 7 days, and last 30 days.
- Show per-turn cost and cumulative session cost below every completed reply, including subagent usage.
- Show the signed-in DeepSeek account balance, with graceful signed-out and failure states.
- Estimate costs from official DeepSeek CNY prices with peak/off-peak and 2025-2027 Chinese holiday handling.
- Price each model call (including retries and compaction summaries) by its request start time.
- Label estimates clearly, show model cost shares, and make chart bars usable by mouse, touch, and keyboard.
- Add Host/Client tests, plugin manager metadata, and an original icon.
