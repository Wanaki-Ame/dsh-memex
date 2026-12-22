# 变更记录

## 0.1.0 — 2026-12-22

- 首个 Memex 版本，适配 DSH `0.3.0-rc.2`，包含 Host、Web Client 与 MCP。
- 自带本地 JSON 存储（默认 `~/.dsh/memex/store.json`）。
- `profile`、`L1` 提示词 section 与 `memex-memory` skill。
- 工具：`memex_status`、`memex_index`、`memex_read`、`memex_search`、`memex_patch`、`memex_working`、`memex_profile`、`memex_distill`、`memex_commit`、`memex_project`、`memex_cleanup`、`memex_metrics`、`memex_import`、`memex_export`。
- L1 `+20/5000` 守卫、证据要求、密钥扫描、乐观版本与审计。
- L3 SOP skill provider（`memex-sop-*`）。
- 子 Agent 写保护、会话工作记忆、dirty 提示。
- GA 记忆导入（默认 dry-run）与 JSON 导出。
- `memex-mcp` stdio MCP 适配（13 个工具，无额外依赖）。
- 会话标题栏“记忆”面板：查看/编辑/新增/删除记忆与用户画像，查看状态、工作记忆和审计。
- 可选 `profileApproval: host`，通过 `tools/pre-execute` 请求宿主审批。
