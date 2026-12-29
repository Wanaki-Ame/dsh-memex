# 变更记录

## 0.3.2 — 2026-12-29（DSH 0.4 兼容）

- 适配 DSH `0.4.0-rc.1`：将 `engines.dsh` 与 `@deepseek-ai/dsh-llm` / `@deepseek-ai/dsh-tools` 的 host peer 范围扩为 `>=0.3.0-rc.2 <0.4.0-0 || ^0.4.0-rc.1`，保留原有 DSH 0.3.x 支持。
- 核对 DSH 0.4 升级指南：`ctx.agents`、Timer 服务、LLM 类型声明和事件参数等 0.4 变更未改变本插件的运行时调用方式；本次为兼容声明与验证更新，不改变记忆检索、写入或存储逻辑。
- 验证：隔离测试 31/31 通过；在 DSH `0.4.0-rc.1` 上重新加载并验证插件行、工具与事件注册。

## 0.3.1 — 2026-12-28（召回阈值调整：`recallMinScore` 3 → 14）

- **依据**：`recall-trace.jsonl` 67 条（2026-12-27 16:00–2026-12-28 19:35，3 个会话；`injected` 9、`below_threshold` 7、`no_selection` 51）与 `meta.recallLog` 20 条。全部快照为 `minScore=3,maxItems=3,maxPerTurn=2,maxChars=600,contextChars=2000`。
- **分数带**：近失 `priorityScore` 1–2；泛词「测试」达标但误命中 7–13（A1 记忆 7、LoCoMo 记忆 13）；确认相关命中 16–95（`/compact` 测试 19/22、`locomo 复跑` 16、`recall-trace` 查询 41/45/51/95）；3–5 与 14–15 无样本。
- **调整**：默认 `recallMinScore` 从 3 调到 **14**（`lib/config.js` DEFAULTS 与 `index.js` Config schema 同步）；其余召回阈值不变。
- **回放效果**：按历史 trace 重放，注入事件 9→4、注入条数 13→7；被过滤的 5 个事件均为“测试”泛词误命中，4 个相关事件全部保留。
- **限制**：样本仍少（3 会话、5 个不同用户请求）且含测试/长循环会话；单技术词（如仅 `schema`，13 分）不再自动召回；`MemoraX`/`LoCoMo`/`dsh-memex` 等强词仍可达 14–16 分。后续继续积累 trace 再评估。
- **验证**：本地 `node test/run-tests.mjs` **31/31** 通过（含更新后的默认阈值断言）；`verify-runtime` OK；`check-local-only` 22 个运行时文件 0 命中。

## 0.3.0 — 2026-12-27（上下文可靠性：压缩恢复、项目作用域、命中片段、项目目录、Skill 纪律与 local-only 门禁）

- **压缩后恢复（A1）**：监听 `session/event` 的成功 `compaction/end`，只给当前会话设置内存标记；下一次 `agent/pre-step`（父会话、`decision.kind==="enter"`、非 abort）注入一次当前会话的 `working.key_info`（先 `redactSecrets` 再截断到 `compactionRestoreMaxChars`，默认 600 字符；含数据声明与“当前用户请求优先”）。空 `key_info` 不注入；子 Agent 不注入；同一事件按 `event.seq` 去重，避免 resume/replay 重复；`session/disposed` 与 unload 清理标记。配置：`compactionRestore`（默认 true）、`compactionRestoreMaxChars`（600，clamp 100–2000）。
- **会话作用域固定（A2）**：新增 `lib/scope.js`；父会话首次 pre-step 将 workspace/project 写入 `working` 的可选 `workspacePath/projectId/pinnedAt` 字段（旧 store 兼容，无 schema 变更）；当前目录与绑定项目不一致时，自动召回只用 global L2、跳过项目上下文、只通知一次，`memex_project` 与 project-scope 写入抛 `WORKSPACE_SCOPE_CHANGED`，global 读写仍可用。`scopeGuard:false` 退回跟随当前目录。`lib/reminder.js` 的 `resolveProjectIdentity` 移到 `scope.js` 并保持原导出。
- **命中片段（A3）**：新增 `lib/snippet.js`（`matchedSnippet`）：脱敏、空白归一、定位原始查询/命中词并取命中前后窗口（约 2/3 前、1/3 后），标题/触发词-only 命中回退开头；`memex_search`（`searchSnippetChars` 默认 240）与自动召回摘要（`recallSnippetChars` 不变）改用命中窗口，长文档不再只显示开头。
- **项目 SOP/L1 可见性（A4）**：新增 `lib/project-context.js`；父会话首轮注入当前项目 L1 规则与 L3 SOP 目录（标题/触发词/id，不含 SOP 正文；过滤 private/unverified/archived；≤`projectContextIndexMaxChars`，默认 600；无记录不注入；子 Agent 不注入）；目录只是导航，全文仍用 `memex_read(id)`。配置：`projectContextIndex`（默认 true）、`projectContextIndexMaxChars`（600，clamp 200–2000）。
- **Skill 纪律（A5）**：`skills/memex-memory.md` 增加指令优先级链（system/developer > AGENTS.md > 当前用户 > 存储记忆）、活代码/测试验证、按需搜索判断、保存判断、更新/遗忘语义、压缩恢复与项目上下文使用说明。
- **local-only 门禁（A6）**：新增 `scripts/check-local-only.mjs`（扫描 `index.js`、`lib/**`、`mcp/**`、`scripts/**` 的 `fetch`/`WebSocket`/网络模块/外链 URL；仅 `client.js` 同源面板 API 例外）与 `test/local-only.mjs`；运行时树 0 命中。
- **测试与校验**：新增 `test/snippet.mjs`、`test/reliability.mjs`、`test/local-only.mjs`、`test/index-integration.mjs`（用最小 DSH peer stub 加载真实 `index.js` 覆盖 pre-step/compaction/scope/project 工具接线）；更新 `test/prestep.mjs` 源级接线断言、`scripts/run-tests.mjs`、`scripts/verify-runtime.mjs`（新增运行时文件）。**31 个隔离测试文件全部通过**（`node scripts/run-tests.mjs`）；`node scripts/verify-runtime.mjs` OK；`node scripts/check-local-only.mjs` 23 个运行时文件 0 命中。

### 0.3.0 评价修复（2026-12-27）

- **A1/A4 压缩后项目目录重注**：成功的 `compaction/end`（按 `event.seq` 新事件）清 `projectContextShown`；下一次 `agent/pre-step` 先注 `working.key_info` 恢复，再重注项目 L1/SOP 目录（不受 `compactionRestore:false` 影响，仍受 `projectContextIndex` 与 scope 匹配约束）；`test/index-integration.mjs` 断言恢复步有 2 条 notice（恢复 + 项目目录，不含 SOP 正文）且再次压缩可再次注入。
- **A2 作用域绑定生命周期**：pin 从 `working` 迁到独立 `store.sessionScopes[sessionId]`（`workspacePath/projectId/pinnedAt/updatedAt`；旧 working pin 字段只读回退），不再随 working 30 天 TTL/50 会话容量裁剪；新增 `scopePinMaxSessions`（默认 1000，clamp 10–100000，按 `pinnedAt` 保留最新）。`test/reliability.mjs` 增加 working 过期裁剪后 pin 仍在、容量上限、既有 working 保留断言。
- **A2 边界明确**：显式 `memex_search({scope:"project:<id>"})` 与 `memex_read(id)` 作为显式取证入口不受 scopeGuard 限制（默认搜索仍隐藏项目记录，增加测试）；`scopeGuard` 仅跟随本地 `workingDirectory.get(session)`，DSH 远程执行 host cwd 暂未纳入——写入 README/README.en。
- **A3 窗口方向修正**：`snippetWindow` 改为按 `limit-2-hitLen` 的约 **2/3 前置、1/3 后置**（与方案/README/注释一致；边角自动把空间让给另一侧）；`test/snippet.mjs` 增加 240 字符居中命中比例断言（前 156 / 后 79，含命中词）。
- **A6 local-only 扫描补强**：`runtimeFiles` 递归遍历 `lib/**`、`mcp/**`、`scripts/**`（含嵌套目录）；新增 `undici`/`axios`/`got`/`node-fetch`/`superagent`/`ws` 导入与 `process.getBuiltinModule('node:https')` 等模式；`test/local-only.mjs` 增加嵌套 `lib/net/evil.js` 与新模式负向用例。仍只定位为回归门禁，不是安全沙箱。
- **真实 DSH live 发现的召回上下文形态修复**：DSH 真实 `user/message` 事件把消息直接放在 `event.data`（没有 `data.message`），且 `runtime-context`/`skill-catalog`/`time-context`/`memex` 等 user-role 注入消息排在用户提示之后。此前 `latestUserTexts`/`buildRecallContext` 会把后置注入上下文当成最新用户文本，且 session 事件回退读不到 `data.message`；在压缩后、切目录等注入上下文变化时导致按需召回（含 mismatch 后的 global 回退）不触发。现只接受 `source.kind === 'user'`（或无 source 的兼容 fixture）的用户消息，并兼容 `event.data` 与 `event.data.message` 两种事件形态；`test/recall.mjs` 增加真实 DSH 形态、注入上下文与 global 回退召回用例。
- **测试**：仍为 **31 个隔离测试文件**，新增断言全部通过；实现记录、README/README.en/INSTALL 与评价跟进同步。

## 0.2.6 — 2026-12-27（召回诊断：相关词、候选分数与阈值快照）

- **召回相关词**：`autoRecall` 在 `meta.recallLog` 实际召回条目中补充 `priorityTerms`（当前用户消息 + `working.keyInfo` 的请求词，≤16）与 `minScore` 阈值；面板「来源」tab 显示“当前词 … · 阈值=…”。只存脱敏截断后的词，不存原始提问/上下文/正文。
- **召回诊断日志**：新增 `recallTraceEnabled`（默认 `true`）与 `recallTraceMaxBytes`（默认 10 MiB）；每次**候选命中**的召回判定（实际注入、低于阈值的近失、`no_context`/`no_selection`/`empty_block` 等）追加到 `dataDir/recall-trace.jsonl`：记录 `outcome/injected/child`、阈值快照（`minScore/maxItems/maxPerTurn/maxChars/contextChars`）、`terms`（`user/working/priority`：当前用户词、`working.keyInfo` 词、合并请求词）、`candidates`（`priorityScore/priorityMatched/priorityFields/priorityByField`、`score/matched/fields/byField`、`excluded/selected`）、`injectedIds`、`turnInjectedBefore/After`、`truncated` 等；零重合的普通步骤不写。只保存 id、脱敏截断（≤48 字符）的请求词/命中词和分数，不保存原始提问、上下文、正文或证据 quote；文件超过上限轮转为 `recall-trace.jsonl.1`。
- **测试**：新增 `test/recall-trace.mjs`（追加写入、脱敏/截断、近失只写 trace、轮转、关闭、`recallLog` 相关词）；`test/recall.mjs` 新增实际召回/近失/零重合/关闭 trace 断言；27 个隔离测试全部通过。

## 0.2.5 — 2026-12-26（自动召回改回真正按需）

- **问题**：0.2.4 的自动召回把最近 12 条会话事件/工具结果（最多 2000 字符）也都计入打分；只凭旧上下文里的 `object`/`json`/`tool` 等词就能达到 `recallMinScore`，导致当前用户问题与记忆无关时也注入 L2 来源块。`latestUserTexts` 默认取最近 2 条用户消息，也会把上一轮话题带进当前轮。
- **修复**：
  - 召回触发门禁：只有 **当前用户消息 + `working.keyInfo`** 中的词至少命中一条候选且达到 `recallMinScore`，才允许召回；
  - 最近会话事件/工具结果只用于已命中候选的排序与命中解释，**不能单独触发**；
  - `latestUserTexts` 默认只取当前 1 条用户消息（需要多轮时可显式传 `limit:2`）；`extractRecallTerms` 与 `autoRecall` 同步；
  - 既有 `recallLog`/来源展示/`working.keyInfo` 显式保留主题的行为不变。
- **测试**：`test/recall.mjs` 新增“旧用户消息/旧上下文含主题但当前问题无关 → 不召回”、“`working.keyInfo` 显式保留主题 → 可召回”用例；26 个隔离测试全部通过。

## 0.2.4 — 2026-12-24（0.2.3 测试修复：来源命中显示 / 召回日志 / 触发词质量 / Dreaming 计划）

- **来源命中显示**：`scoreRecord().byField` 的 `triggers`/`tags` 改为记录实际匹配到的字段值（去重），不再把命中的查询词（例如 `C:\Users\...\.dsh\...` 长路径）当成“触发词”展示；`formatMatchWhy` 现在显示 `触发词DSH+schema·标题schema`，且不泄漏路径查询词。
- **召回日志**：`recordRecall()` 改用单行截断（`oneLine`）而非 `clip`，不再把 `\n[truncated]` 写进 `matched`/`byField`，每条 ≤32 字符、保持单行；`id` 也改单行截断。
- **触发词建议/补词质量**：新增共享 `triggerCandidates`（`suggestTriggers` 与 Dreaming `extractIdfTriggers` 共用）：中文按虚词/功能字切 2–9 字短语块，排除跨词 bigram（并在/持嵌/并通/布负等）与通用英文/错误词/类型词；IDF 并列优先更长/ASCII 技术词；`PROTECTED_RE` 支持字母开头的字母数字 TLD，`rollback.ps1` 不再被截成 `rollback.ps`。
- **Dreaming 计划**：合并重复项（含将归档的重复记录）不再同时出现在 enrich/conflict/stale 建议或二次自动操作里；避免同一计划对同一记录生成冲突操作。
- **测试**：`test/recall.mjs`（中文短语/代理/IP/文件名触发词）、`test/provenance.mjs`（路径匹配时 byField 实际触发词）、`test/dreaming.mjs`（召回日志单行截断、旧重复不产生 stale/conflict/enrich 计划、子 Agent `memex_dream` 写保护）；仍为 26 个隔离测试文件，全部通过。

## 0.2.3 — 2026-12-24（记忆形成流程优化）

- `memex_distill`：候选用途更明确——新增 `triggers` 建议（从内容提取高区分度技术词，纯通用算法）、更短标题；输出包含完整 `evidence` 和可直接传给 `memex_commit` 的 candidates JSON，解决“distill 看得到但 commit 不知道怎么传 evidence”的问题；无候选时明确提示先写 `事实:` 标记。
- `memex_commit`：candidate schema 支持 `triggers`/`tags`，可直接提交 distill 返回的完整候选；证据/内容匹配校验不变。
- 提醒与 dirty hint：提醒文案给出可执行步骤（写 `事实:` 标记 → `memex_distill` → 把返回 candidates 传 `memex_commit`），并明确“提醒本身不会自动写入”；dirty hint 同步。
- skill `memex-memory` 补充形成流程；`suggestTriggers` 增加单测，evidence/reminder/tool-schema 测试同步。

## 0.2.2 — 2026-12-24（schema 热修复）

- 修复 DSH 工具输出 schema 校验：`memex_read` 的 `provenance` 对象、`memex_search` 的 `fields`/`byField` 对象补显式 `additionalProperties: true`；`outputSchema` helper 支持嵌套 schema 定义。解决 `unsupported JSON schema: schema.properties.provenance.additionalProperties must be explicitly true or false`。

## 0.2.1 — 2026-12-24（来源展示 + 后台 Dreaming）

按《Memex 0.3.0 后台 Dreaming 与来源展示》方案实现，版本按用户要求记为 0.2.1：

- **来源展示**：新增 `lib/provenance.js`（`describeProvenance` / `formatSourceSegment` / `formatMatchWhy`）；自动召回块每条带来源与命中字段/分数（`recallShowSource/Why`、`recallSourceChars/WhyChars`、`recallEvidenceQuote`，默认预算 800/100）；`memex_read` 返回来源/证据/时间/triggers/tags/provenance；`memex_search` 返回 matched/fields/byField/source/sourceLabel/evidenceStatus；面板记忆卡显示来源徽标、证据引用与召回次数。
- **召回日志**：`meta.recallLog`（可配 `recallLogLimit`，默认 100）、`store.recordRecall/getRecallLog`；只存 id/score/matched/fields/byField/session/turn，不存上下文/正文/证据 quote；前台脱敏；纳入三路合并。
- **Dreaming**：新增 `lib/dreaming.js`（`normalizeContent`、`extractIdfTriggers`、`buildDreamPlan`、`applyDreamPlan`、`runDreaming`、`dreamIsDue`）；只处理 global active 非 private/unverified L2；safe 模式自动合并完全重复（归档并 `mergedInto`，不改正文/标题/source）与为空 triggers 补 1–3 个 IDF 触发词；近重复/冲突/过期/提升仅建议；不删除、不调模型；`expectedVersion`/L2 预算/密钥守卫；audit + `dreamLog` 可幂等。
- **调度与接口**：`turn/end` 后空闲 `dreamingIdleMinutes` 防抖 + `dreamingCooldownMinutes` 冷却 + 启动补跑；新工具 `memex_dream`（默认 `dry_run=true`）与 MCP 同步（13 工具）；`POST /memex/api/dream`；`GET /state` 增加 `recallLog` 分页、`dream`、`dreamLog`、records provenance；`memex_metrics` 增加 `dreams/dreamOps`。
- **面板**：新增「来源」tab（最近自动召回 + Dreaming 状态/试运行/立即整理/历史）；记忆卡片显示来源徽标、证据引用与召回次数；编辑弹窗显示只读来源。
- **配置**：新增 `dreaming*`、`recallShowSource/Why`、`recallSourceChars/WhyChars`、`recallEvidenceQuote`、`recallLogEnabled/Limit`、`stateRecallLimit`、`sourceEvidenceChars`、`dreamLogLimit`；`recallMaxChars` 默认 800、`recallSnippetChars` 默认 100。
- **测试**：新增 `test/provenance.mjs`、`test/dreaming.mjs`，更新 recall/store/concurrency/web-api/mcp/tool-schema；共 26 个隔离测试。

## 0.2.0 — 2026-12-24（L2 目录 + 自动召回）

- 文档：新增英文 [README.en.md](README.en.md)；默认入口仍为中文 [README.md](README.md)。

包含 0.1.6 Phase 1 与 0.2.0 Phase 2：

- **L2 目录**：`lib/store.js` 新增 `renderL2Catalog()`；`lib/prompt.js` 新增常驻 section `memex-l2-catalog`（标题/触发词/id，不含正文，上限 400 字符，`interpolate:false`）；空目录不占 token；只收 global、active、非 private、非 unverified。
- **`memex_index` 支持 `layer:"L2"`**：返回 `catalog` 目录项（id/title/triggers/updatedAt）、`total`、`shown`、`truncated` 与渲染文本；L1 行为不变；MCP 同步。
- **检索增强**：新增 `lib/recall.js` 纯函数：`extractTerms`（CJK 整串+bigram、ASCII 词、URL/IP/端口/路径保留、停用词）、`scoreRecord`（triggers=6/title=5/tags=3/content=1，content 每词最多 2 次，短 ASCII 词边界）；`store.search` 复用，支持中文多词/端口/IP 查询。
- **pre-step 自动召回**：`autoRecall()` 从最近上下文（用户消息 + 最近 12 条会话事件 + working.keyInfo，排除 memex 自身注入）本地匹配当前项目/全局 L2；每轮最多 2 次、每次最多 3 条、≤600 字符，含 `MEMEX_DATA_NOTICE`，只注入标题+id+脱敏摘要；同轮去重；不写 L1/不写记录。
- **pre-step 收集式重构**：召回、dirty hint、提醒改为收集后一次返回，可共存；child 可只读召回（`recallSkipChild` 可关），仍不接收 dirty hint/提醒；不创建 child working。
- **配置**：`l2CatalogEnabled/MaxItems/MaxChars/SectionOrder/IncludeId`、`recallEnabled/MaxItems/MaxChars/SnippetChars/MinScore/ContextChars/MaxPerTurn/SkipChild`；`recall` 指标；`memex_cleanup` 报告无 triggers/tags 的 L2。
- **skill**：新增“检索（先看再写）”纪律：先 `memex_search`/`memex_index({layer:"L2"})`，再 read 全文；召回只是线索。
- **测试**：新增 `test/recall.mjs`、`test/catalog.mjs`、`test/prestep.mjs`，共 24 个隔离测试；验证目录过滤/不插值/预算、评分权重/边界、召回去重/次数/脱敏/上下文、pre-step 组合与 child 行为。
- **发布前测试修订（0.2.0 最终）**：自动召回改为**最新用户消息/working.keyInfo 术语优先**再补最近上下文（修复长上下文中旧事件填满 16 词导致最新请求漏召回；最新优先 16 词、总词数 24）；纯数字术语改为仅保留 IP/URL 端口与 `端口 8080`/`port: 443` 提示，避免日期/版本/计数挤占词表；`memex_index({layer:"L2"})` 空目录与文本输出补 `[MEMEX L2 目录]` 头/数据声明（不再空输出）；`memex_metrics` 补齐并展示 `recalls`（自动召回）计数；`memex_search` 对停用词/单字查询回退旧子串匹配；对应回归测试加入 `test/recall.mjs`/`test/catalog.mjs`/`test/tool-schema.mjs`/`test/mcp.mjs`。

## 0.1.5 — 2026-12-24

- **提醒语义修正**：`oncePerConversation` 改为按用户问题（turn）计数的 `remindersPerTurn`，每次用户发送新问题重置 step 计数与提醒次数；默认每个问题最多提醒 1 次，可选 2/3/5 或 `0` 不限。
- `turn/start` 重置 `stepsSinceReminder`、`remindersThisTurn`、`remindedOnce`；`turn-end` 投递的提醒不占用新问题的提醒次数。
- `shouldRemindBySteps` / `shouldRemindOnTurnEnd` 改为按 `remindersThisTurn` 判定，不再使用会话级 `remindedOnce` 阻断。
- 面板提醒页改用“每次用户提问最多提醒次数”下拉（全局与项目覆盖），并更新 README/INSTALL 说明。
- 兼容旧配置：`oncePerConversation: true` 迁移为 `remindersPerTurn: 1`，`false` 迁移为 `0`（不限）。

## 0.1.4 — 2026-12-24

- **面板新增记忆修复**：层级和类型联动（L1→rule/index、L2→fact/doc、L3→sop/tool_ref）；切换层级自动落到合法类型，新增时不再提供 `project` 层；修复 L2 选 `rule` 触发 `BAD_KIND` 的问题。
- **working 清理与展示**：迁移与周期裁剪会清理无 `keyInfo/summary/dirty`、无提醒活动的旧空 working 会话（含历史 child 遗留）；面板隐藏空会话并显示“有效/总数”；时间戳格式化显示，不再直接显示毫秒值。
- **project 面板编辑**：允许面板编辑已存在的 project 记录（仍禁止面板新建 project 层记录）。
- **迁移持久化**：修复 `schemaVersion` 未随三路合并写回的问题；迁移后顶层 `schemaVersion` 持久化为 2。

## 0.1.3 — 2026-12-24（审计修复）

- **B3 工具层修复**：`memex_commit` evidence 入参补齐 `eventIndex`/`quoteHash`，与 distill 输出和校验对齐；新增工具 schema 回归测试。
- **证据闭环**：commit 校验候选内容与引用 assistant 消息关联；最近工具结果是失败时不再借用更早成功结果；未校验（unverified）候选不注入 L1/SOP；SOP skill 描述/正文加入“记忆是数据”trust notice；commit 指标按成功条数计。
- **密钥误报**：`sk-` 改为带边界/长度约束，避免 `task-management-system`/`risk-assessment-framework` 等误报；evidence 全字段扫描；导入预览/冲突标题脱敏；导入单文件大小上限 `importMaxBytes`。
- **B1 并发与冲突**：锁带 pid/token，失效/死亡进程锁自动回收，释放校验 token；`expectedVersion` 使用最新磁盘状态；写合并检测记录/profile 并发冲突并抛 `STORE_CONFLICT`/`VERSION_CONFLICT`；working 字段级合并；失败保存回滚到上次持久化状态；profile get/update 前刷新；新增死锁回收与 CAS 测试。
- **B2/B5/B6 生命周期**：启动迁移会截断/脱敏旧 working 摘要并脱敏旧审计，随后持久化；`pruneWorking` 不再删除近期活动/提醒中的会话，并周期执行；child 不创建 working；scope 只允许 global 或当前 workspace projectId；`memex_patch` 禁止直接写 project 层；归档记录禁止编辑复活；project 映射记录缺失/归档时自动清理后重建；L2/project 预算计入 tags/triggers/evidence。
- **导出/导入残留**：导出路径做大小写规范化 + realpath 校验，阻止 `exports`/符号链接逃逸；外部导出需同时开启配置 `allowExternalExport` 与 `allow_external`；导入预览与冲突信息不回显密钥。
- **提醒**：pre-step 提醒在真正进入 `step/start` 后才落盘 `markReminderShown`；归档记录触发 `changeHook`；子 Agent 不创建 working。
- **测试/发布**：`test/` 纳入公开仓库，CI 真实运行 21 个隔离测试文件；`run-tests.mjs` 缺测试时 exit 1；版本升至 `0.1.3`。

## 0.1.2 — 2026-12-24

- **B1 存储一致性**：写入使用跨进程文件锁 + 三向合并 + 原子写；读/搜索/metrics 不再同步写盘，metrics 内存累积后批量 flush；新增跨实例/跨进程交替写测试。
- **B2 working 隐私与有界化**：默认不保存 assistant 原文（`workingCaptureSummary=false`）；开启时脱敏截断并 400ms 去抖；`/state` 支持分页上限与总数、working 按更新时间排序；TTL/数量裁剪保留。
- **B3 可验证证据**：distill 只取成功工具结果之后、排除代码块/引用，evidence 增加 `eventIndex`/`toolCallId`/`quoteHash`；commit 对照会话事件复验，失败不增指标；读 `ownEvents()`（回退 `snapshotEvents()`）；删除未使用的 distill `focus/scope` 参数。
- **B4 审批与来源**：`profileApproval` 默认 `host`，两种模式均尊重 `requireApprovalForProfile`；MCP profile 只读；profile 支持 `expectedVersion` 与 actor 审计。
- **B5 预算与项目生命周期**：L2 按 scope 统计 fact+doc 字节；scope 白名单；project 字符上限、路径大小写规范化、跨 workspace 路径限制、`expectedVersion`；project clear 归档记录并审计。
- **B6 密钥与审计**：扩展密钥正则（JWT/Slack/GitLab/AWS/Stripe 等）；patch 全字段扫描 tags/triggers/reason/evidence；working 脱敏；审计项脱敏、保留上限；补 working/reminder/cleanup/export/import/project-clear 审计。
- **B7 提醒与生命周期**：turn-end 保留 pending 步骤数；pre-step 仅在 enter decision 后标记；child 不发提示；删除/归档 L3 触发 changeHook 立即失效。
- **B8 MCP**：入参 schema 校验；移除无会话证据的 `memex_commit`（12 工具）；per-connection working；`--config`/`MEMEX_CONFIG` 配置透传；可选 `MEMEX_KNOWN_TOOLS`。
- **B9 测试/版本**：新增并发、跨进程、证据、预算、密钥、审批测试；`npm test` 覆盖 20 个隔离测试文件；新增 CI workflow；版本升至 `0.1.2`。

## 0.1.1 — 2026-12-24（未发布）

- 提示词 section 关闭 DSH 插值，避免记忆内容中的 `{{...}}` 被当作模板。
- 子 Agent 写保护加固：限制全部写工具，内核所有写路径统一拒绝子 Agent。
- 证据/来源/审批信任模型：`memex_patch` 不再允许模型声明 `user`/`import` 来源；evidence 校验非空 quote；面板编辑保留 source/evidence 并记录 `editedBy`；`profileApproval` 默认 `host`；MCP 画像只读。
- working 隐私：摘要默认 ≤2000 字符并脱敏，排除子 Agent，TTL/数量裁剪，`memex_working` 限长/脱敏，cleanup 报告 stale working。
- L1 守卫：禁止改 layer/kind/scope；未知 id 不再静默新建；`new_text` 无 `old_text` 走整段覆盖检查；L1 预算按 prompt 投影计算。
- 存储可靠性：临时文件 + fsync + rename 原子写、上一版 `.bak`、损坏隔离与备份恢复、load 不写盘、POSIX 0600。
- 导入/导出：导出仅允许 `dataDir/exports`（外部路径需 `allow_external=true`）并审计；导入拒绝空路径、去重、报告截断并审计。
- 可见性：`private` 记录不进入 prompt/search/read/skill；project 范围 L1/SOP 不注入全局 prompt/skill。
- 文档/测试：更新 README/INSTALL/locale；`effect-fixture` 强制显式 dataDir；新增 `npm test` 隔离测试入口。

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
