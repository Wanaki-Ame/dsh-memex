# 自动召回、检索、来源与 Dreaming

> 返回 [README](../README.md) · 完整配置见 [INSTALL.md](../INSTALL.md) · 验证与基准见 [VERIFICATION.md](VERIFICATION.md)

## L2 目录

独立 prompt section `memex-l2-catalog`：列出 global、active、非 private、非 unverified 的 L2 标题/触发词/id（不含正文），默认 ≤12 条、≤400 字符；每条最多显示前 3 个触发词（按写入顺序，最关键的放前面）；空目录返回空字符串不占 token；L1 预算与 `l1Chars()` 不受影响。配置：`l2CatalogEnabled`/`l2CatalogMaxItems`/`l2CatalogMaxChars`/`l2CatalogSectionOrder`/`l2CatalogIncludeId`。

`memex_index({layer:"L2"})` 可随时浏览目录，返回带数据声明的文本与 `catalog/total/shown/truncated`；空目录显示 0 条提示而不是空输出。

## 自动召回

- 在每轮 `agent/pre-step` 本地匹配当前项目/global 的 L2。
- **按需门禁**：只有**当前用户消息或 `working.keyInfo`** 命中候选且达到 `recallMinScore` 才会召回；旧会话事件/工具结果只用于已命中候选的排序与命中解释，不能单独触发。
- `latestUserTexts` 默认只取当前 1 条真实用户消息（`source.kind === 'user'` 或无 source 的兼容 fixture；排除 runtime-context/skill-catalog/time-context/memex 等注入消息）；`working.keyInfo` 可显式保留跨步主题。`extractRecallTerms` 同步只取当前 1 条。
- 每次最多 `recallMaxItems=3` 条、默认 ≤`recallMaxChars=800` 字符（含来源/命中段），每轮最多注入 `recallMaxPerTurn=2` 次；同轮已注入 id 去重。
- 只召回 active、非 private、非 unverified 且 scope 为 `global` 或当前 `project:<id>` 的 L2；不跨 workspace，不写 L1/记录（仅增加 `recalls` 指标）。
- 命中块带 `MEMEX_DATA_NOTICE`、来源与命中字段/分数（`recallShowSource`/`recallShowWhy` 可关），只给标题+id+脱敏摘要，完整内容仍需 `memex_read(id)`；证据 quote 默认不进提示词（`recallEvidenceQuote:false`）。
- 命中摘要使用命中片段（见 [CONTEXT_RELIABILITY.md](CONTEXT_RELIABILITY.md)），默认 `recallSnippetChars=100`。
- `memex_metrics` 输出包含 `自动召回=recalls`。`l2CatalogEnabled:false`、`recallEnabled:false` 可独立关闭；`recallSkipChild:true` 可跳过子 Agent 自动召回。

## 检索（`memex_search`）

- 关键词检索，不是语义检索；使用中文 bigram、英文词、IP/端口术语与 triggers 权重；`问题` 这类停用词或单字查询会回退到子串匹配。
- 日期/版本/计数等纯数字不占用召回术语名额；IP/URL 端口及 `端口 8080`/`port: 443` 仍保留。
- 命中正文深处时返回围绕命中词的片段（约 2/3 前置、1/3 后置），默认 `searchSnippetChars=240`；标题/触发词命中时回退开头。
- 默认搜索不返回 private 记录；项目记录默认不返回，可用 `memex_search({scope:"project:<id>"})` 显式检索（切目录后仍可用，属于显式取证入口）。
- `memex_cleanup` 会提示无 triggers/tags 的 L2。

## 来源展示

- 召回块每条形如：
  `- 标题（id｜来源: 会话提纯·证据2·sess a1b2/t3｜命中: 触发词GitHub+标题代理·分=12）：摘要`
- `memex_read` 返回 `source/sourceLabel/evidenceStatus/evidence/triggers/tags/createdAt/updatedAt/editedBy/status/provenance`。
- `memex_search` 返回 `matched/fields/byField/source/sourceLabel/evidenceStatus`。
- 面板「来源」tab 显示最近自动召回（含当前词、阈值与命中详情）、Dreaming 状态/试运行/立即整理/运行历史，以及召回日志。

## 召回日志与诊断 trace

### `meta.recallLog`（最近实际召回）

- 每次实际注入写入 `meta.recallLog`（最多 `recallLogLimit=100` 条），保存 `id/score/matched/fields/byField/session/turn/step`，以及 `priorityTerms`（当前用户消息 + `working.keyInfo` 的请求词，≤16）与 `minScore` 阈值。
- 只存脱敏截断后的词和记录 id，不保存原始提问、上下文、正文或证据 quote；纳入三路合并，`/state` 可分页读取。

### `dataDir/recall-trace.jsonl`（调参用）

- 每次召回判定只要在当前请求词下有候选得分 > 0（包括实际注入、低于阈值的近失、`no_context`/`no_ranking_terms`/`no_selection`/`empty_block` 等），就追加一行 JSON：
  - `v/id/ts/sessionId/turn/step/child/outcome/injected`
  - 阈值快照 `threshold`：`minScore/maxItems/maxPerTurn/maxChars/contextChars`
  - `terms`：`user/working/priority`（当前用户词、`working.keyInfo` 词、合并请求词）
  - `candidates`：`priorityScore/priorityMatched/priorityFields/priorityByField`、`score/matched/fields/byField`、`excluded/selected`
  - `injectedIds`、`turnInjectedBefore/After`、`turnRecallCountBefore/After`、`truncated` 等
- 零重合的普通步骤不写；只保存记录 id、脱敏并截断（≤48 字符）的请求词/命中词和分数，不保存原始提问、上下文、正文或证据 quote。
- 文件默认上限 10 MiB（`recallTraceMaxBytes=10485760`），超过后轮转为 `recall-trace.jsonl.1`；`recallTraceEnabled:false` 可关闭。
- 运行一段时间后可按 `outcome`、`priorityScore`、`minScore`、`priorityByField` 等聚合分析再统一制定阈值。

### 阈值调整（0.3.1）

- **数据**：2026-12-27 16:00 至 2026-12-28 19:35 的 `recall-trace.jsonl` 共 **67 条**（`injected` 9、`below_threshold` 7、`no_selection` 51），阈值快照均为 `minScore=3`、`maxItems=3`、`maxPerTurn=2`、`maxChars=600`、`contextChars=2000`。
- **分数分布**：低于阈值的近失 `priorityScore` 为 1–2；被实际选中的命中里，泛词「测试」（用户消息为“测试”或“不是测试脚本不上传的吗”）只拿到 7–13 分（A1 记忆 7、LoCoMo 记忆 13）；确认相关的命中最低 16 分（“locomo 复跑” 16；“/compact …” 19/22；“recall-trace…” 41/45/51/95）。3–5 分与 14–15 分无样本。
- **调整**：`recallMinScore` 默认值由 3 调为 **14**（`lib/config.js` DEFAULTS 与 `index.js` Config schema 同步）；`recallMaxItems`/`recallMaxPerTurn`/`recallMaxChars`/`recallContextChars` 未改。
- **按历史 trace 回放**：注入事件 9→**4**、注入条数 13→**7**；被移除的 5 个事件均为泛词“测试”误命中；`/compact`、`locomo 复跑`、`recall-trace` 查询 4 个相关事件保留。
- **代价与限制**：样本仅 3 个会话、5 个不同用户请求，且包含测试/长循环会话；单技术词查询（如仅 “schema” 13 分）会不再触发自动召回，`MemoraX`/`LoCoMo`/`dsh-memex` 等强词仍可达 14–16 分。后续继续积累 trace 再评估；可单独用 `recallMinScore` 覆盖默认值。

## Dreaming 整理

- **范围**：只处理 `L2 + global + active + 非 private + 非 unverified`。`safe` 模式自动：
  1. 合并 `normalizeContent` 完全相同的重复项：canonical 保留，重复项归档并记录 `mergedInto`/`archivedBy:'dreaming'`，不改正文/标题/source；
  2. 给 `triggers=[]` 的记录补 1–3 个高区分度触发词（TF-IDF 门槛，`dreamingAutoEnrich` 可关）。
- 近重复、冲突、过期、提升 L1 只出建议；不删除、不调用模型、不写 L1/L3/project。`planDreaming`/`buildDreamPlan` 为只读计划，`applyDreamPlan`/`runDreaming` 才写盘；`expectedVersion` 不匹配会跳过冲突项。
- **触发**：`turn/end` 后空闲 `dreamingIdleMinutes`（默认 10 分钟）+ 冷却 `dreamingCooldownMinutes`（默认 6 小时）；启动后 catch-up；手动 `memex_dream`（默认 `dry_run:true`）或面板「试运行整理/立即整理」；`dreamingEnabled:false` 可整体关闭。
- 运行结果写入 `meta.dreamLog`（默认 `dreamLogLimit=20`）、`lastDreamAt`、`lastDreamIndexVersion`，并记录审计；面板「来源」tab 可查看历史。

## 相关配置

完整配置表见 [INSTALL.md](../INSTALL.md#4-配置)；常用项：

| 键 | 默认 | 说明 |
|---|---|---|
| `l2CatalogEnabled` | `true` | 是否在 prompt 注入 L2 目录 |
| `recallEnabled` | `true` | 是否在 pre-step 自动召回 |
| `recallMaxItems` | `3` | 单次召回最多条数 |
| `recallMaxChars` | `800` | 单次召回块字符上限 |
| `recallSnippetChars` | `100` | 每条召回摘要字符上限 |
| `recallMinScore` | `14` | 召回评分阈值（0.3.1 起默认 14） |
| `recallContextChars` | `2000` | 自动召回使用的最近上下文最大字符数 |
| `recallMaxPerTurn` | `2` | 每个用户问题最多注入次数 |
| `recallLogEnabled` / `recallLogLimit` | `true` / `100` | 最近召回日志开关/上限 |
| `recallTraceEnabled` / `recallTraceMaxBytes` | `true` / `10485760` | 诊断 trace 开关/大小上限 |
| `searchSnippetChars` | `240` | `memex_search` 摘要字符上限 |

> 说明：`recallContextChars` 参与排序与命中解释，但旧上下文不能单独触发召回；`recallMinScore` 只约束当前请求词门禁。
