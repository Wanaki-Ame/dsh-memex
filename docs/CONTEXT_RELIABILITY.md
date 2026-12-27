# 上下文可靠性（0.3.0）

> 返回 [README](../README.md) · 完整配置见 [INSTALL.md](../INSTALL.md) · 验证与基准见 [VERIFICATION.md](VERIFICATION.md)

0.3.0 的六项增强（A1–A6）聚焦“上下文可靠性”：压缩后恢复任务约束、固定会话项目作用域、让项目 L1/SOP 可见、让深正文命中可读、强化 Skill 纪律，并用 local-only 门禁守住运行时不联网。同时修复了真实 DSH 用户消息形态下的按需召回。

## 压缩后恢复（A1）

- 监听 `session/event` 的 `compaction/end`，仅成功压缩（事件数据为对象且 `error === undefined`）才为**当前父会话**记待恢复标记，并清理该会话的“项目目录已展示”记录。
- 下一次 `agent/pre-step` 若该会话有非空 `working.key_info`，注入一次恢复 notice（含数据声明与“当前用户请求优先”提示），随后清除标记；同一步若项目仍匹配，会**重新注入项目上下文目录**（`projectContextIndex`，即使 `compactionRestore:false` 也会重注目录）。
- `key_info` 先 `redactSecrets` 再截断到 `compactionRestoreMaxChars`（默认 600 字符）；空 `key_info`、子 Agent、`compactionRestore:false` 不注入恢复 notice。
- 每个成功压缩事件最多一次；同一会话多次压缩则每次各一次；重复 `seq` 事件去重；`compaction/prune`（无 summary 的模型无关裁剪）不触发恢复。
- 这是**单会话短期上下文**：不读取或写入 L1/L2/L3，不跨会话，不改变 `working` 持久化内容。
- **边界**：待恢复标记保存在进程内存中；DSH 在“压缩后、下一次 pre-step 前”重启会丢失标记（`working` 仍在磁盘，可用 `memex_working get` 读取）。

## 会话作用域固定（A2）

- 父会话首次进入时把 workspace/project 写入独立 map `store.sessionScopes[sessionId]`（`workspacePath`/`projectId`/`pinnedAt`/`updatedAt`），不随 working 的 30 天 TTL 或最大会话数裁剪；该 map 默认按 `scopePinMaxSessions`（1000）保留最新项，超出按 `pinnedAt` 淘汰最旧。旧 0.3.0 开发期的 working pin 字段仍可只读回退。
- 当前工作目录与绑定项目不一致时：自动召回只使用 global L2、不注入项目上下文、只通知一次；`memex_project` 与 project-scope 写入抛 `WORKSPACE_SCOPE_CHANGED`；global 读写仍可用。需要切换项目请新开会话。
- `scopeGuard:false` 可退回“跟随当前目录”的旧行为（并刷新绑定）。
- **边界**：
  - 显式 `memex_search({scope:"project:<id>"})` 与按 id 的 `memex_read` 是显式取证入口，切目录后仍可用；默认搜索仍不返回项目记录。
  - scope 解析当前只跟随本地 `workingDirectory.get(session)`；DSH 远程执行 host（`workingDirectory.host(session)`）的 cwd 暂未纳入，远程 host 场景需新开会话或关闭 `scopeGuard`。

## 项目上下文目录（A4）

- 父会话首次进入且有项目 L1 规则/L3 SOP 时，注入一条不超过 `projectContextIndexMaxChars`（默认 600 字符）的目录 notice：L1 规则摘要 + L3 SOP 标题/触发词/id，含数据声明，**不含 SOP 正文**。
- private/unverified/archived 记录不出现；无项目记录不注入；子 Agent 不注入。
- 成功压缩后会清展示记录并在下一次 pre-step 重注（`scopeGuard` 不匹配时仍跳过，等回到绑定项目后再注）；同一会话内项目目录只展示一次，后续新增/修改项目记录不会刷新已展示版本，新会话会重新生成。
- 目录只是导航：全文仍需 `memex_read(id)`，或用 `memex_search({scope:"project:<id>"})` 检索。

## 命中片段（A3）

- `memex_search` 与自动召回摘要不再固定取正文开头：先在正文中定位原始查询/命中词，再截取命中前后窗口（约 2/3 前置、1/3 后置），标题/触发词命中时回退为开头。
- 摘要先经密钥脱敏并归一为单行，总长受 `searchSnippetChars`（默认 240）或 `recallSnippetChars`（默认 100）限制。
- 仅改变摘要展示文本，不改变检索/召回排序。

## Skill 纪律（A5）

- `memex-memory` skill 内置指令优先级链（system/developer > AGENTS.md > 当前用户 > 存储记忆）、活代码/测试验证、按需搜索、保存/更新/遗忘判断，以及压缩恢复与项目上下文目录的使用说明；避免过度搜索、临时指令长期化或照搬旧记忆。
- 详见 [skills/memex-memory.md](../skills/memex-memory.md)。

## local-only 门禁（A6）

- `node scripts/check-local-only.mjs`（也是 `npm test` 的一项）**递归**扫描 `index.js`、`lib/**`、`mcp/**`、`scripts/**`（含嵌套目录）中的 `fetch`/`WebSocket`/网络模块（含 `undici`/`axios`/`ws` 等）/`process.getBuiltinModule` 网络内建/外链 URL；运行时必须 0 命中。
- 浏览器面板 `client.js` 对同源 `/memex/api` 的 `fetch` 是唯一白名单例外。
- **边界**：这是防误引入网络调用的回归检查，不是安全沙箱，也不覆盖宿主提供的模型/LLM 服务调用。

## 真实用户消息识别修复

真实 DSH 的 `user/message` 事件把消息直接放在 `event.data`，且 `runtime-context`、`skill-catalog`、`time-context`、`memex` 等注入消息也以 user role 排在用户提示之后。旧实现会误取这些注入文本作为“当前用户消息”，或读不到 `event.data.message`，导致按需召回门禁不触发。0.3.0 修复为：

- `latestUserTexts` / `buildRecallContext` 只把真实用户消息（`source.kind === 'user'`，或无 source 的兼容 fixture）当作用户请求，排除 DSH 注入的 user-role 消息；
- `eventMessage()` 同时兼容真实 `event.data` 与测试 fixture 的 `event.data.message`。

## 相关配置

| 键 | 默认 | 说明 |
|---|---|---|
| `compactionRestore` | `true` | 压缩成功后下一次 pre-step 是否回注当前会话 `working.key_info`（单会话、每次压缩最多一次） |
| `compactionRestoreMaxChars` | `600` | 压缩恢复注入的 `key_info` 字符上限 |
| `scopeGuard` | `true` | 会话首次绑定的 workspace/project 是否固定；切目录后暂停项目级记忆并拒绝 project 写入 |
| `scopePinMaxSessions` | `1000` | 会话作用域绑定最多保留条数（独立于 working TTL；超过按 `pinnedAt` 淘汰最旧） |
| `projectContextIndex` | `true` | 父会话首轮是否注入当前项目 L1/L3 SOP 目录（不含正文） |
| `projectContextIndexMaxChars` | `600` | 项目上下文目录字符上限 |
| `searchSnippetChars` | `240` | `memex_search` 每条结果摘要字符上限；命中在正文深处时展示命中附近片段 |
| `recallSnippetChars` | `100` | 每条召回摘要字符上限 |

完整配置见 [INSTALL.md](../INSTALL.md#4-配置)。验证与基准见 [VERIFICATION.md](VERIFICATION.md)。
