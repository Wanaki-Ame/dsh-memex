# 验证、基准与兼容性限制（0.3.0，含 0.3.2 兼容更新）

> 返回 [README](../README.md) · 0.3.0 行为细节见 [CONTEXT_RELIABILITY.md](CONTEXT_RELIABILITY.md) · 自动召回/来源/Dreaming 见 [RECALL_AND_DREAMING.md](RECALL_AND_DREAMING.md)

## 1. 隔离测试与运行时检查

- 本地开发环境（测试脚本不随仓库/发布包分发）通过 `node test/run-tests.mjs` 运行：**31/31** 个测试文件通过（4.3s 左右），包含 `recall`、`recall-trace`、`snippet`、`reliability`、`local-only`、`index-integration` 等；测试使用隔离临时 `dataDir`，不触碰生产 `~/.dsh/memex/store.json`。
- `npm run check`：`Memex runtime OK: dsh-memex@0.3.2, Node 22.19.0, DSH >=0.3.0-rc.2 <0.4.0-0 || ^0.4.0-rc.1`；检查运行时必需文件、`cordis.patch.yml`、peer 依赖等。
- `node scripts/check-local-only.mjs`：递归扫描 22 个运行时文件（`index.js`、`lib/**`、`mcp/**`、`scripts/**`），**0 网络引用**；`client.js` 的 `/memex/api` 同源请求是唯一白名单例外。
- **CI**（`.github/workflows/ci.yml`）运行 `verify-runtime` 与 `check-local-only`；不依赖未上传的测试脚本，因此公开仓库 CI 仍可独立通过。
- **0.3.1 阈值调整**：基于 67 条 `recall-trace.jsonl` 记录，`recallMinScore` 默认值由 3 改为 14（详见 [RECALL_AND_DREAMING.md](RECALL_AND_DREAMING.md)）；本地测试与 `verify-runtime` 已复跑。
- **0.3.2 DSH 0.4 兼容更新**：`engines.dsh` 与 host peer 范围扩为 `>=0.3.0-rc.2 <0.4.0-0 || ^0.4.0-rc.1`，保留 0.3.x 并支持 0.4.0-rc.1；运行时逻辑未改。`verify-runtime`、`check-local-only` 与 31/31 隔离测试均复跑通过。
- 测试覆盖新增：A1 压缩恢复（成功/失败压缩、重复 seq、每次压缩一次、空 keyInfo、子 Agent、关闭配置、项目目录重注）；A2 作用域固定（首次绑定、持久化、切目录拒绝、恢复目录、working 裁剪后 pin 仍在、`scopeGuard:false`）；A3 命中片段（CJK/英文/元数据-only/密钥/长度/召回块）；A4 项目目录（过滤、预算、无正文、仅父会话首轮、压缩后重注）；A5 Skill 文档；A6 local-only 正反向样本；真实入口集成测试与真实 DSH 事件形态（`event.data`）。

## 2. 真实 DSH live 验证

- **隔离 profile live（2026-12-27 19:40–19:58）**：临时 `DSH_HOME` + 临时 profile + 独立 Web host；真实 `/compact` 两次均无错误，下一次 pre-step 同时注入压缩恢复通知（`working.key_info`）与项目上下文目录（不含 SOP 正文）；`workingDirectory.set` 切到 wsB 后只召回 global L2，`memex_project` 抛 `WORKSPACE_SCOPE_CHANGED`；返回 wsA 后项目目录与 global+project 召回恢复。
- **桌面 host 实机 live（2026-12-27 20:54）**：在启用后的真实桌面 profile/host 上，用临时 `dataDir` 与测试驱动会话执行 14 项检查，**全部通过**：`compactionSuccess`、`restoreNoticeAfterCompaction`、`projectDirectoryAfterCompaction`、`restoreAndProjectSamePreStep`、`projectDirectoryNeverContainsSopBody`、`workspaceRootChangeToWsB`、`scopeMismatchNoticeAfterWsB`、`relatedRecallAfterWsB`、`relatedRecallHasGlobal`、`relatedRecallExcludesProject`、`workspaceScopeChangedToolError`、`returnedWorkspaceRootToWsA`、`workingKeyInfoPersisted`、`sessionScopePinned`。测试后 helper、profile patch 与生产 `dataDir` 已还原。
- **DSH 0.4.0-rc.1 桌面 profile live（2026-12-29）**：在运行中的桌面 profile 重新加载 `dsh-memex@0.3.2` 后，`list_plugins` 显示 `include:memex` 为 `active`；`memex_status` 正常返回当前 store 状态，`memex-memory` skill 进入可用技能目录，自动召回块恢复注入。本轮 0.4 验证覆盖加载、工具调用与召回注入，未重跑压缩/切目录全链路的 0.4 live（该链路的最近完整实机结果仍为 2026-12-27 的 0.3.0 记录）。
- 隔离 live 期间发现并修复 `54f5b83`：真实 DSH `user/message` 事件把消息直接放在 `event.data` 且注入上下文排在用户提示之后，旧 `latestUserTexts` 误取注入文本/读不到消息，导致按需召回不触发；修复后 31/31 测试通过。

## 3. LoCoMo 全量检索基准（n=1,976）

- 数据集：LoCoMo 全量 10 段对话；每模式 1,986 QA 中跳过 10 题（4 题空证据、6 题证据格式不可解析）→ 每模式 **1,976** 题；plain/auto/idf 三模式同一批题；只使用本地研究数据，不随插件分发。
- 最终 0.3.0 与 0.2.6 对照：`autoIds`、`searchTop`（session 与分数）、autoHit/rank、searchHit/rank **逐题 0 差异**，所有总体指标逐位相同；0.3.0 不改变排序或召回能力边界。

| 模式 | auto hit@3 | search hit@10 |
|---|---:|---:|
| plain | 0.6275 | 0.8451 |
| auto | 0.6093 | 0.8462 |
| idf | 0.6387 | 0.8512 |

- **命中片段（A3）收益**：search top-10 与首个证据命中的实际查询词覆盖由 0.9978 / 0.9968 提升到 **1.0000 / 1.0000**；平均 search 摘要由 252.00 降到 **240.00** 字符（单行截断，无 `\n[truncated]` 尾注）；旧“正文前 240 字符”口径的覆盖率不变（0.9977 / 0.9962），说明收益来自命中窗口而非排序变化。
- **弱项未变**：词法检索在开放域（0.3820）与多跳（0.5107）上的表现仍弱；0.3.0 不引入语义检索。
- 之前 `97f75a4` 上出现的 auto hit@3 +0.1~0.3pp 来自较短摘要让部分题多容纳第 3 条记录（plain 6 / auto 35 / idf 10 题，新增命中 2/6/2 题，排名变差 0 题）；F5 修正片段窗口为约 2/3 前置、1/3 后置并保持 240 字符截断后该副作用全部消失，**不应再引用旧增益数字**。

## 4. 兼容性与限制

- Web 面板只在 DSH Web 会话内可用；headless/CLI 场景使用工具或 MCP。
- 本地 JSON 单文件存储，不是数据库；写操作有所有者令牌文件锁、三路合并、字段级 working 合并与冲突报错（`STORE_CONFLICT`/`VERSION_CONFLICT`）；支持跨进程交替读写，不建议高并发同时写。
- `memex_search` 是关键词检索，不是语义检索；开放域/多跳问题仍是弱项。
- `memex_distill` 基于显式标记（`规则:`/`决定:`/`事实:`/`注意:`/`SOP:`/`结论:`），不是 LLM 总结。
- MCP 不提供 `memex_distill` / `memex_commit`；`memex-mcp` 与 DSH 插件共享本地 JSON 存储。
- `profileApproval` 默认 `host`，需要宿主支持审批；`arg` 模式只是要求 `approved=true`，不是真实审批。
- 真实父 Agent 的批量提交、高并发同时写、session fork/replay 尚未端到端验证。
- **0.3.0 边界**：
  - 压缩恢复的待恢复标记在进程内存中；DSH 在“压缩后、下一次 pre-step 前”重启会丢标记（`working` 仍在磁盘，可用 `memex_working get` 读取）；`compaction/prune` 不触发恢复（详见 [CONTEXT_RELIABILITY.md](CONTEXT_RELIABILITY.md)）。
  - 会话作用域解析只跟随本地 `workingDirectory.get(session)`；DSH 远程执行 host 的 cwd 暂未纳入，需新开会话或关闭 `scopeGuard`；显式 `memex_search({scope:"project:<id>"})` / `memex_read(id)` 是切目录后仍可用的显式取证入口（详见 [CONTEXT_RELIABILITY.md](CONTEXT_RELIABILITY.md)）。
  - 项目上下文目录只含导航信息（标题/触发词/id 与 L1 规则摘要），不含 SOP 正文；SOP 全文仍需 `memex_read(id)` 或显式按 project scope 搜索；同一会话内只展示一次，后续新增/修改不会刷新已展示版本。
  - `check-local-only.mjs` 是防误引入网络调用的回归门禁，不是安全沙箱，也不覆盖宿主提供的模型/LLM 服务调用。
  - Repo Memory 尚未包含在 0.3.0 中（作为 0.4.0 候选，需先试点验证）。

## 5. 测试与环境说明

- 测试环境：Windows · Node `v22.19.0`（隔离测试）与 DSH 内置 Node `24.22.3`（桌面 profile）；DSH 兼容基线 `0.3.0-rc.2`，本轮兼容更新已在 `0.4.0-rc.1` 验证。
- 隔离 live 与桌面 live 均使用临时测试 `dataDir`/测试驱动会话，不写入生产记忆；测试后已清理。
- 基准使用独立临时 `dataDir`，每个样本跑完删除；LoCoMo 原始数据与内部测试记录不随插件发布包分发。
