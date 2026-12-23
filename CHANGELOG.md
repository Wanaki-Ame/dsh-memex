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
- 状态页工作记忆 `summary` 支持安全 Markdown 渲染（不执行原始 HTML）。
- 工作记忆 `summary` 保留换行与 Markdown 结构（不再压成单行/400 字符截断），长内容可点击“展开全部”。
- “未提交记忆”提醒改为仅在 `memex_distill` 找到候选时触发，写入/提交后清除，避免每轮重复提示。
- L1 提示词 section 移除索引版本与 L2/L3 计数，降低记忆写入导致的缓存前缀失效。
- 新增可开关的“记忆整理提醒”：默认开启，按 step 计数（默认 15 步、最少 10 步），任务完成时提醒；支持按 workspace 项目覆盖频率；面板“提醒”页可视化编辑。
- 提醒默认“每次对话只提醒一次”（`oncePerConversation: true`），保留最低步数限制；可在面板/项目覆盖中关闭以恢复重复提醒。
- 可选 `profileApproval: host`，通过 `tools/pre-execute` 请求宿主审批。
