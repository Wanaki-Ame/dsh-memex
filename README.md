# Memex

[English](README.en.md) | **简体中文**

> 给 DeepSeek Harness 的长期记忆与自进化插件

**当前版本：v0.3.0（候选，尚未发布）** · 适配 DSH `^0.3.0-rc.2` · MIT License

Memex 让 DSH Agent 不再从零开始。它把一次任务中真正可复用的经验，在可校验证据支持时沉淀为长期记忆，并在下一次会话中自动带回——不是简单聊天记录，而是一套有分层、有预算、有审计的记忆系统。

## 为什么需要 Memex

DSH 的会话日志能记住一次对话，但跨会话的经验需要有人整理。Memex 负责这件事：

- **记住该记的**：规则、事实、SOP、工具用法、项目约定；
- **忘掉该忘的**：一次性事件、临时路径、模型猜测、密钥；
- **让记忆可复用**：L1 常驻索引 + L2/L3 按需读取，不把上下文塞满；
- **让写入可审计**：长期记忆带来源、版本、审计；未通过证据校验的候选不会注入 L1/SOP；
- **让 Agent 自进化**：从真实工具结果中提取候选，经审阅后写回记忆。

## 核心特性

- **自带完整记忆层**：本地 JSON 存储，不依赖任何外部记忆服务或网络。
- **profile + L1 热记忆**：用户画像与核心规则以提示词 section 注入，每次会话自动可见。
- **L2/L3 分层**：事实/文档按需检索；SOP 以 DSH skill 形式动态出现；工具引用指向已注册的 DSH tool。
- **15 个记忆工具**：覆盖读取、检索、写入、提纯、项目记忆、清理、指标、来源展示、Dreaming 整理、导入和导出。
- **来源与召回日志**：自动召回块显示来源与命中字段/分数；`memex_read`/`memex_search` 返回来源/证据/命中详情；`meta.recallLog` 记录最近召回（id/分数/命中词 + 当前请求词/阈值，不存上下文原文）；`dataDir/recall-trace.jsonl` 追加每次候选命中的召回判定（含低于阈值的近失候选、候选分数、相关词与阈值快照），供后续统一调参。
- **命中片段与上下文可靠性（0.3.0）**：`memex_search` 与自动召回摘要围绕命中词截取（长文档命中后不再只显示开头）；上下文压缩成功后下一次 pre-step 仅对当前会话回注一次 `working.key_info`（脱敏、默认 ≤600 字符），并重新注入项目 L1/SOP 目录；会话首次绑定项目（独立于 working TTL），切换工作目录时项目级记忆暂停并拒绝 project 写入（`scopeGuard`）；父会话首轮注入当前项目 L1 规则与 L3 SOP 目录（不含正文）；`local-only` 静态门禁守住运行时不联网。
- **Skill 纪律（0.3.0）**：`memex-memory` skill 内置指令优先级链（system/developer > AGENTS.md > 当前用户 > 存储记忆）、活代码/测试验证、按需搜索、保存与遗忘判断，避免过度搜索、临时指令长期化或照搬旧记忆。
- **Dreaming 整理**：本地确定性整理 global L2：合并完全重复项、为空 triggers 补高区分度触发词，其余（近重复/冲突/过期/提升）只给建议；不删除、不改正文、不调用模型；支持空闲/启动后台运行与 `memex_dream` 手动运行。
- **可落地的记忆形成流程**：回复中写一行 `事实:`/`规则:`/`决定:`/`SOP:` 等标记 → `memex_distill` 返回带 `evidence`、`triggers` 建议和可直接提交 candidates JSON → 审阅后 `memex_commit`；提醒和 dirty hint 不会自动写入。
- **证据与守卫**：L1 单次净增 ≤20、默认 3000/硬上限 5000；distill/commit 校验会话事件、quoteHash 与候选内容关联；未校验 L2 只标记 unverified，不进入 L1/SOP 注入；密钥扫描、乐观版本、审计日志。
- **子 Agent 安全**：子 Agent 默认可读、可提纯，但不能写长期记忆；工具限制与内核写路径检查双重拦截。
- **可迁移**：支持从 GenericAgent（GA）的 memory 文件预览/导入，也支持 JSON 导出备份。
- **可视化面板**：会话标题栏的“记忆”按钮打开面板，可查看全部记忆与状态，并手动新增、编辑、删除。
- **记忆整理提醒**：任务完成或超过 N 个 step 时提醒模型 distill + commit，可按项目配置频率，面板可编辑。
- **MCP 适配**：内置 `memex-mcp` stdio MCP 服务，可把同一套记忆能力接入其他 MCP 客户端。

## 记忆分层

| 层 | 内容 | 何时可见 |
|---|---|---|
| `profile` | 用户身份、偏好、长期协作约定 | 每次会话的 `memex-profile` section |
| `L1` | 短规则、索引、指针 | 每次会话的 `memex-index` section |
| `L2` | 环境事实、决策、长文档 | 按需 `memex_read` / `memex_search` |
| `L3` | 场景 SOP（skill）、工具引用（tool_ref） | 按需加载 skill / 工具 |
| `L4` | 会话历史 | 由 DSH session log 保存；Memex 不复制完整 L4，默认不保存 assistant 原文（可显式开启脱敏截断摘要） |
| `working` | 当前任务约束、进度、摘要 | 当前会话短期状态；默认单字段 ≤2000 字符、最多 50 会话、30 天 TTL；压缩后可一次性回注 `key_info` |
| 会话作用域绑定 | 会话首次 pin 的 workspace/project（内部 `store.sessionScopes`） | 独立于 working TTL/容量；默认按 `pinnedAt` 保留最新 1000 个会话（`scopePinMaxSessions`）；旧 working pin 字段只读兼容 |

## 工作方式

```mermaid
flowchart LR
    A[真实任务] --> B[工具结果与会话证据]
    B --> C[memex_distill 提取候选]
    C --> D[审阅与 memex_patch / memex_commit]
    D --> E[L1/L2/L3 记忆与审计]
    E --> F[下一次会话的 profile/L1 注入]
    E --> G[按需读取 L2/L3 skill]
    F --> A
    G --> A
```

记忆不是自动变多的：只有**经过工具验证**、且符合复用标准的内容，才会进入长期记忆。

## 快速开始

### 环境要求

- DSH `^0.3.0-rc.2`（实测 `0.3.0-rc.2`）
- Node.js `>=22.19.0`（由 DSH 运行时提供）
- 不需要外部记忆服务或网络

### 安装

1. 从 [Releases](https://github.com/Wanaki-Ame/dsh-memex/releases) 下载最新发布包并解压；
2. 在 DSH 中打开 **Plugins → Add plugin**，选择解压后的目录；
3. 确认 `memex` 插件行已启用；
4. 新建会话，调用：

```text
memex_status
memex_metrics
```

安装、配置、数据目录和故障排查详见 [INSTALL.md](INSTALL.md)。

> 如果同时启用了其他记忆插件，建议先禁用它们，避免两套记忆同时注入。Memex 不依赖其他记忆插件。

## 工具一览

| 类别 | 工具 | 作用 |
|---|---|---|
| 状态 | `memex_status` | 查看存储、预算、记录数与最近审计 |
| 状态 | `memex_metrics` | 查看读取/检索/写入/提纯/自动召回等使用计数 |
| 索引 | `memex_index` | 查看当前 L1 索引；`layer:"L2"` 查看 L2 目录（标题/触发词/id，不含正文） |
| 读取 | `memex_read` | 按 id 读取记录，支持 offset/limit |
| 检索 | `memex_search` | 关键词检索（词法，不是语义） |
| 写入 | `memex_patch` | 新建/修改 L1/L2/L3/project，带守卫 |
| 写入 | `memex_profile` | 读取/更新用户画像（用户请求或审批） |
| 提纯 | `memex_distill` | 从最近会话提取候选（只读） |
| 提纯 | `memex_commit` | 批量提交提纯候选 |
| 整理 | `memex_dream` | 本地整理 global L2（合并重复/补 triggers/建议）；默认只预览 |
| 工作记忆 | `memex_working` | 读取/更新当前会话短期状态 |
| 项目 | `memex_project` | 读取/设置/清除当前 workspace 项目记忆 |
| 维护 | `memex_cleanup` | 查找重复、过期、幽灵工具引用（不自动删除） |
| 迁移 | `memex_import` | 预览/导入 GenericAgent 记忆文件 |
| 备份 | `memex_export` | 导出当前记录与用户画像为 JSON |

## 可视化记忆面板

安装后，会话顶部标题栏的操作区（agent preset、终端等标题栏动作旁）会出现一个 **记忆** 按钮。点击即可打开 Memex 面板：

- **记忆** tab：查看用户画像和全部记忆记录；支持新增、编辑、删除记录，以及修改/清空用户画像；
- **状态** tab：查看 L1/L2/L3/项目数量、预算、工作记忆、项目记忆、使用计数和最近审计；工作记忆的 `summary` 按 Markdown 渲染（标题、列表、加粗、行内代码、链接、代码块等），长内容默认折叠，可点击“展开全部”；
- **提醒** tab：可视化编辑记忆整理提醒的全局设置和项目覆盖，可保存或恢复插件默认；
- 所有手动修改都按用户操作记录审计；L1 预算、密钥扫描、画像长度等守卫仍然生效；
- 数据来自本地 `~/.dsh/memex/store.json`，与 Agent 工具、MCP 服务共用同一份存储。

面板通过 DSH 的会话标题栏 action 和 `shell.overlay` 渲染，不修改其他插件的 DOM。

## MCP 适配

Memex 内置一个无额外依赖的 stdio MCP 服务 `memex-mcp`，让 Claude Desktop、Cline、其他 DSH 会话或其他 MCP 客户端也能读写同一套本地记忆。

- 入口：`mcp/cli.js`（安装包后也可使用 `memex-mcp` 命令）
- 协议：JSON-RPC 2.0 over stdio（newline-delimited）
- 暴露工具：13 个，覆盖状态、索引、读取、检索、写入、画像（只读）、项目、清理、指标、Dreaming 整理、导入、导出
- **不暴露 `memex_distill` / `memex_commit`**：它们依赖 DSH 会话事件证据；MCP 客户端请直接使用 `memex_patch`
- 入参按 JSON Schema 校验；每个 MCP 连接使用独立 working 会话；支持 `--config` / `MEMEX_CONFIG` 配置透传与 `MEMEX_KNOWN_TOOLS` 工具引用校验
- 与 DSH 插件共享同一数据目录，默认 `~/.dsh/memex`

启动：

```bash
node <memex目录>/mcp/cli.js --data-dir <数据目录>
```

或使用环境变量：

```bash
MEMEX_DATA_DIR=<数据目录> memex-mcp
```

MCP 客户端配置示例：

```json
{
  "mcpServers": {
    "memex": {
      "command": "node",
      "args": ["<memex目录>/mcp/cli.js", "--data-dir", "<数据目录>"]
    }
  }
}
```

说明：

- `--data-dir` 省略时使用 `MEMEX_DATA_DIR`，再回退到 `~/.dsh/memex`；
- MCP 模式下 `memex_profile` 只读，写入被禁用；修改画像请在 DSH 面板或审批流程中完成；
- MCP 进程与 DSH 插件共用本地 JSON 存储，通过文件锁 + 三路合并支持跨进程交替读写；仍建议单实例使用并保留备份。

## 配置

插件行 id 为 `memex`。常用配置：

| 键 | 默认 | 说明 |
|---|---|---|
| `dataDir` | `~/.dsh/memex` | 本地 JSON 存储目录 |
| `profileMaxChars` | `1500` | 用户画像注入预算 |
| `l1MaxChars` | `3000` | L1 索引预算（硬上限 5000） |
| `l1MaxGrowth` | `20` | L1 单次净增上限 |
| `l2MaxBytes` | `30720` | L2 同 scope（fact + doc）字节上限 |
| `projectMaxChars` | `8000` | project scope 内容字符上限 |
| `requireEvidence` | `true` | 提纯写入是否要求证据 |
| `reminder` | 见下 | 记忆整理提醒：`enabled`、`onTurnEnd`、`remindersPerTurn`、`everySteps`、`minSteps`、`projects` |
| `injectDirtyHint` | `true` | `memex_distill` 找到未提交候选时注入提醒 |
| `requireApprovalForProfile` | `true` | 用户画像变更是否审批 |
| `profileApproval` | `host` | `host` 走 `tools/pre-execute` 审批；`arg` 仅要求 `approved=true`（非真实审批） |
| `subagentWrites` | `false` | 子 Agent 是否允许写长期记忆 |
| `staleDays` | `90` | cleanup 的过期阈值 |
| `workingMaxChars` | `2000` | working 的 key_info/summary 单字段上限 |
| `workingMaxSessions` | `50` | working 最多保留会话数 |
| `workingTtlDays` | `30` | working 会话过期天数；0 表示不按时间清理 |
| `workingCaptureSummary` | `false` | 是否把 assistant 文本脱敏截断后写入 working.summary；默认关闭 |
| `compactionRestore` | `true` | 上下文压缩成功后下一次 pre-step 是否回注当前会话 `working.key_info`（单会话、每次压缩最多一次） |
| `compactionRestoreMaxChars` | `600` | 压缩恢复注入的 `key_info` 字符上限 |
| `scopeGuard` | `true` | 会话首次绑定的 workspace/project 是否固定；切目录后暂停项目级记忆并拒绝 project 写入 |
| `scopePinMaxSessions` | `1000` | 会话作用域绑定最多保留条数（独立于 working TTL；超过按 `pinnedAt` 淘汰最旧） |
| `projectContextIndex` | `true` | 父会话首轮是否注入当前项目 L1/L3 SOP 目录（不含正文） |
| `projectContextIndexMaxChars` | `600` | 项目上下文目录字符上限 |
| `stateRecordLimit` | `200` | `/state` 单页最大记录数 |
| `stateWorkingLimit` | `20` | `/state` 单页最大 working 会话数 |
| `stateAuditLimit` | `50` | `/state` 单页最大审计条数 |
| `l2CatalogEnabled` | `true` | 是否在 prompt 注入 L2 目录（标题/触发词/id，不含正文） |
| `l2CatalogMaxItems` | `12` | L2 目录最多条目数 |
| `l2CatalogMaxChars` | `400` | L2 目录总字符预算 |
| `l2CatalogSectionOrder` | `0` | L2 目录 section 的 order；0 自动为 indexOrder+1 |
| `l2CatalogIncludeId` | `true` | L2 目录是否带记录 id |
| `recallEnabled` | `true` | 是否在 pre-step 自动召回可能相关的 L2 |
| `recallMaxItems` | `3` | 单次召回最多条数 |
| `recallMaxChars` | `800` | 单次召回块字符上限（含来源/命中段） |
| `recallSnippetChars` | `100` | 每条召回摘要字符上限 |
| `recallMinScore` | `3` | 召回评分阈值 |
| `recallContextChars` | `2000` | 自动召回使用的最近上下文最大字符数 |
| `recallMaxPerTurn` | `2` | 每个用户问题最多自动召回注入次数 |
| `recallSkipChild` | `false` | 是否跳过子 Agent 自动召回 |
| `recallShowSource` | `true` | 召回块是否显示来源 |
| `recallShowWhy` | `true` | 召回块是否显示命中字段/分数 |
| `recallSourceChars` | `44` | 每条来源段字符上限 |
| `recallWhyChars` | `28` | 每条命中说明字符上限 |
| `recallEvidenceQuote` | `false` | 召回块是否带证据 quote（默认不带） |
| `recallLogEnabled` | `true` | 是否记录最近自动召回日志 |
| `recallLogLimit` | `100` | 召回日志上限（0 关闭） |
| `recallTraceEnabled` | `true` | 是否把每次候选命中的召回判定写入 `recall-trace.jsonl`（调参用） |
| `recallTraceMaxBytes` | `10485760` | `recall-trace.jsonl` 大小上限（字节，默认 10 MiB；超过后轮转为 `.1`） |
| `stateRecallLimit` | `20` | `/state` 默认返回最近召回条数 |
| `sourceEvidenceChars` | `160` | 工具/面板单条证据 quote 截断字符数 |
| `searchSnippetChars` | `240` | `memex_search` 每条结果摘要字符上限；命中在正文深处时展示命中附近片段 |
| `dreamingEnabled` | `true` | 启用 Dreaming 子系统 |
| `dreamingAutoRun` | `true` | 是否后台自动运行（idle/startup） |
| `dreamingMode` | `safe` | `safe` 自动应用安全子集；`suggest` 仅建议/日志 |
| `dreamingIdleMinutes` | `10` | turn/end 后空闲多少分钟触发 |
| `dreamingCooldownMinutes` | `360` | 两次后台运行最小间隔（分钟） |
| `dreamingMaxOps` | `20` | 单次最多应用操作数 |
| `dreamingMaxRecords` | `500` | 扫描 L2 记录上限 |
| `dreamingAutoEnrich` | `true` | safe 模式是否给空 triggers 的 global L2 补触发词 |
| `dreamingAutoArchiveStale` | `false` | 是否自动归档过期未用 L2（默认只建议） |
| `dreamingStaleDays` | `0` | 0 沿用 `staleDays` |
| `dreamingPromoteMinRecalls` | `3` | 提升 L1 建议的最近召回次数阈值 |
| `dreamingLlmEnabled` | `false` | 可选 LLM Dreaming；首版固定关闭 |
| `dreamLogLimit` | `20` | Dreaming 运行日志上限 |

### 记忆整理提醒

默认开启，按 DSH 的 **step** 计数：

```yaml
reminder:
  enabled: true
  onTurnEnd: true
  remindersPerTurn: 1
  everySteps: 15
  minSteps: 10
  projects:
    - workspacePath: "D:\\Workspace\\example-project"
      enabled: true
      onTurnEnd: true
      remindersPerTurn: 1
      everySteps: 10
      minSteps: 8
```

- **按用户问题（turn）重新计数**：每次用户发送新问题，`step` 计数与提醒次数都会重置；不是整个会话只提醒一次；
- 任务完成（`turn/end` 且 `completed`）且本轮 step 数 ≥ `minSteps`、有工具结果时，在下一次模型调用前提醒；
- 或本轮累计 `everySteps` 个 step 时提醒；
- `remindersPerTurn` 默认 `1`：每次用户问题最多提醒 1 次；可选 `2/3/5`，设为 `0` 表示不限次数；`onTurnEnd` 与 `everySteps` 共用这个次数上限；
- 提醒只注入一条 user 消息，提示模型执行 `memex_distill` + `memex_commit`，不会自动写入，也不会额外调用模型；
- 模型调用过 `memex_distill` / `memex_commit` / `memex_patch` / `memex_import` 后计数重置；
- `projects` 按 workspace 路径覆盖全局设置；`enabled: false` 可单独关闭某个项目；
- 示例中的 `D:\Workspace\example-project` 只是占位路径，请替换为你的实际 workspace 路径；
- 面板“提醒”页可可视化编辑并保存；保存后写入本地 store，覆盖插件配置默认值，可“恢复插件默认”。

### L2 目录与自动召回

- **L2 目录**是独立 prompt section `memex-l2-catalog`：列出 global、active、非 private、非 unverified 的 L2 标题/触发词/id（不含正文），默认 ≤12 条、≤400 字符；每条最多显示前 3 个触发词（按写入顺序，最关键的放前面）；空目录返回空字符串不占 token；L1 预算与 `l1Chars()` 不受影响。
- **自动召回**在每轮 `agent/pre-step` 本地匹配当前项目/global 的 L2；**只有当前用户消息或 `working.keyInfo` 命中候选且达到 `recallMinScore` 才会召回**，旧会话事件/工具结果只用于已命中候选的排序与命中解释，不能单独触发；`latestUserTexts` 默认只取当前 1 条用户消息（`working.keyInfo` 可显式保留跨步主题）；每次最多 3 条、默认 ≤800 字符（含来源/命中段），每轮最多注入 2 次；命中块带 `MEMEX_DATA_NOTICE`、来源与命中字段/分数，只给标题+id+脱敏摘要，完整内容仍需 `memex_read(id)`。
- 只召回 active、非 private、非 unverified 且 scope 为 `global` 或当前 `project:<id>` 的 L2；不跨 workspace，不写 L1/记录（仅增加 `recalls` 指标）。
- `memex_index({layer:"L2"})` 可随时浏览目录，返回带数据声明的文本与 `catalog/total/shown/truncated`；空目录显示 0 条提示而不是空输出。`memex_search` 使用中文 bigram/英文/IP/端口术语与 triggers 权重（`问题` 这类停用词或单字查询会回退到子串匹配）；日期/版本/计数等纯数字不再占用召回术语名额（IP/URL 端口及 `端口 8080`/`port: 443` 仍保留）；`memex_cleanup` 会提示无 triggers/tags 的 L2。
- `memex_metrics` 输出包含 `自动召回=recalls`。
- 两者可独立关闭：`l2CatalogEnabled:false`、`recallEnabled:false`；`recallSkipChild:true` 可跳过子 Agent 自动召回。

### 上下文可靠性（0.3.0）

- **压缩后恢复**：`session/event` 收到成功的 `compaction/end` 后，只给该会话记一个待恢复标记并清理“项目目录已展示”记录；下一次 `agent/pre-step` 若该会话有非空 `working.key_info`，注入一次恢复 notice（含数据声明与“当前用户请求优先”提示），随后清除标记；同一步若项目仍匹配，会**重新注入项目上下文目录**（`projectContextIndex`，即使 `compactionRestore:false` 也会重注目录）。`key_info` 先脱敏再截断到 `compactionRestoreMaxChars`（默认 600 字符）；空 `key_info`、子 Agent、`compactionRestore:false` 不注入恢复；每个成功压缩事件最多一次（同一会话多次压缩则每次各一次；同 `seq` 重复事件去重）。这是**单会话短期上下文**：不读取/写入 L1/L2/L3，不跨会话。DSH 在“压缩后、下一次 pre-step 前”重启会丢内存标记（`working` 仍在本地，可用 `memex_working get` 读取）。
- **会话作用域固定**：父会话首次进入时把 workspace/project 写入独立 map `store.sessionScopes[sessionId]`（`workspacePath/projectId/pinnedAt/updatedAt`，旧 0.3.0 开发的 working 字段仍可只读回退），不随 working 的 30 天 TTL 或最大会话数裁剪；该 map 默认按 `scopePinMaxSessions`（1000）保留最新项，超出按 `pinnedAt` 淘汰最旧。之后当前工作目录与绑定项目不一致时，自动召回只使用 global L2、不注入项目上下文、不重复通知，`memex_project` 与 project-scope 写入抛 `WORKSPACE_SCOPE_CHANGED`，global 读写仍可用；需要切换项目请新开会话。`scopeGuard:false` 可退回“跟随当前目录”的旧行为（并刷新绑定）。**边界**：显式 `memex_search({scope:"project:<id>"})` 与按 id 的 `memex_read` 是显式取证入口，切目录后仍可用；默认搜索仍不返回项目记录。scope 解析当前只跟随本地 `workingDirectory.get(session)`，DSH 远程执行 host（`workingDirectory.host(session)`）的 cwd 暂未纳入，远程 host 场景需新开会话或关闭 `scopeGuard`。
- **项目上下文目录**：父会话首次进入且有项目 L1 规则/L3 SOP 时，注入一条 ≤`projectContextIndexMaxChars`（默认 600 字符）的目录 notice（L1 规则摘要 + L3 SOP 标题/触发词/id，不含 SOP 正文；含数据声明）；private/unverified/archived 记录不出现；无项目记录不注入；子 Agent 不注入。成功压缩后会清展示记录并在下一次 pre-step 重注（`scopeGuard` 不匹配时仍跳过，等回到绑定项目后再注）。目录只是导航，全文仍用 `memex_read(id)`，或 `memex_search({scope:"project:<id>"})` 检索。
- **命中片段**：`memex_search` 与自动召回摘要不再固定取正文开头；先在正文中定位原始查询/命中词，再截取命中前后窗口（约 2/3 前置、1/3 后置），标题/触发词命中时回退为开头；摘要先经密钥脱敏并归一为单行，总长受 `searchSnippetChars`（默认 240）或 `recallSnippetChars` 限制。
- **local-only 门禁**：`node scripts/check-local-only.mjs`（也是 `npm test` 的一项）**递归**扫描 `index.js`、`lib/**`、`mcp/**`、`scripts/**`（含嵌套目录）中的 `fetch`/`WebSocket`/网络模块（含 `undici`/`axios`/`ws` 等）/`process.getBuiltinModule` 网络内建/外链 URL；运行时必须 0 命中。浏览器面板 `client.js` 对同源 `/memex/api` 的 `fetch` 是唯一白名单例外。该门禁是**防误引入网络调用的回归检查**，不是安全沙箱，也不覆盖宿主提供的模型/LLM 服务调用。

### 来源展示与 Dreaming 整理

- **召回块来源/命中**：每条形如 `- 标题（id｜来源: 会话提纯·证据2·sess a1b2/t3｜命中: 触发词GitHub+标题代理·分=12）：摘要`；来源/命中可分别用 `recallShowSource`/`recallShowWhy` 关闭；证据 quote 默认不进提示词（`recallEvidenceQuote:false`）。
- **工具输出**：`memex_read` 返回 `source/sourceLabel/evidenceStatus/evidence/triggers/tags/createdAt/updatedAt/editedBy/status/provenance`；`memex_search` 返回 `matched/fields/byField/source/sourceLabel/evidenceStatus`；证据 quote 默认脱敏截断（`sourceEvidenceChars`）。
- **召回日志**：每次实际注入写入 `meta.recallLog`（最多 `recallLogLimit` 条），保存 id/分数/命中词/字段计数/session/turn/step，以及 `priorityTerms`（当前用户消息 + `working.keyInfo` 的请求词，≤16）和 `minScore` 阈值；只存脱敏截断后的词，不保存上下文原文、正文或证据 quote；面板「来源」tab 显示最近召回、当前词与阈值，以及 Dreaming 运行记录。
- **召回诊断日志（调参用）**：每次召回判定只要在当前请求词下有候选得分 > 0（包括实际注入、低于阈值的近失、`no_context`/`no_selection`/`empty_block` 等），就向 `dataDir/recall-trace.jsonl` 追加一行 JSON：`v/id/ts/sessionId/turn/step/child/outcome/injected`、阈值快照 `threshold`（`minScore/maxItems/maxPerTurn/maxChars/contextChars`）、`terms`（`user/working/priority`：当前用户词、`working.keyInfo` 词、合并后的请求词）、`candidates`（`priorityScore/priorityMatched/priorityFields/priorityByField`、`score/matched/fields/byField`、`excluded/selected`）、`injectedIds`、`turnInjectedBefore/After`、`truncated` 等；零重合的普通步骤不写。只保存记录 id、脱敏并截断（≤48 字符）的请求词/命中词和分数，不保存原始提问、上下文、正文或证据 quote；文件默认上限 10 MiB（`recallTraceMaxBytes`），超过后轮转为 `recall-trace.jsonl.1`；`recallTraceEnabled:false` 可关闭。运行一段时间后可按 `outcome`、`priorityScore`、`minScore`、`priorityByField` 等聚合分析再定阈值。
- **Dreaming 范围**：只处理 `L2 + global + active + 非 private + 非 unverified`；safe 模式自动：
  1. 合并 `normalizeContent` 完全相同的重复项：canonical 保留，重复项归档并记录 `mergedInto`/`archivedBy:'dreaming'`，不改正文/标题/source；
  2. 给 `triggers=[]` 的记录补 1–3 个高区分度触发词（TF-IDF 门槛，`dreamingAutoEnrich` 可关）；
  - 近重复、冲突、过期、提升 L1 只出建议；不删除、不调用模型、不写 L1/L3/project。
- **触发**：`turn/end` 后空闲 `dreamingIdleMinutes`（默认 10 分钟）+ 冷却 `dreamingCooldownMinutes`（默认 6 小时）；启动后 catch-up；手动 `memex_dream`（默认 `dry_run:true`）或面板「试运行整理/立即整理」；`dreamingEnabled:false` 可整体关闭。

### 记忆形成流程（0.2.3）

1. 在本轮回复中**单独写一行**显式标记：`事实: ...`、`规则: ...`、`决定: ...`、`注意: ...`、`SOP: ...` 或 `结论: ...`；
2. 调用 `memex_distill`：它只读取“成功工具结果之后、assistant 消息里的显式标记”；返回的每个候选包含：
   - `evidence`（session/turn/step/eventIndex/toolCallId/quote/quoteHash）；
   - `triggers` 建议（从内容提取的高区分度技术词，纯通用算法）；
   - 可直接传给 `memex_commit` 的 candidates JSON；
3. 审阅/修改 title、triggers、tags，调用 `memex_commit({candidates:[...]})`；不通过证据/内容匹配校验的候选不会写入；
4. 没有可复用内容就忽略提醒；**提醒与 dirty hint 只提示，不会自动写记忆**。

## GA 记忆导入与 JSON 导出

### `memex_import`：从 GenericAgent 迁移记忆

如果你曾使用 GenericAgent（GA），它的 `memory/` 目录通常包含：

- `global_mem_insight.txt`：L1 索引/规则；
- `global_mem.txt`：L2 事实；
- `*_sop.md`：场景 SOP。

`memex_import` 会把这些文件解析成 Memex 候选记录：

- **默认 `dry_run=true`**：只预览会导入什么，不写入任何记录；
- 确认后传 `dry_run=false` 才真正写入；
- 会自动跳过疑似密钥的行，不导入 `.py` 工具；
- 不导入 L4 原始会话、scheduler 任务或 goal 状态。

示例：

```text
memex_import path="<GA memory 目录>" dry_run=true
```

### `memex_export`：JSON 备份

`memex_export` 把当前有效的 Memex 记录和用户画像导出为 JSON 文件，默认写到：

```text
<dataDir>/exports/memex-export-<timestamp>.json
```

适合备份、审计或迁移到其他机器。它不是“导出聊天记录”，只导出 Memex 自己保存的记忆。

## 数据与隐私

- 记忆保存在本地：默认 `~/.dsh/memex/store.json`；
- 不联网，不调用外部记忆服务；
- 长期记忆 content/title/reason/tags/triggers/evidence 与 profile 写入前扫描密钥；
- 密钥扫描命中时拒绝长期记忆写入；working 中的已知密钥模式会替换为 `[REDACTED]`；
- 长期记忆写入经过版本、证据（distill 来源）、预算与审计；working/提醒设置/导出等有各自的上限与审计覆盖；
- `memex_commit` 对照当前会话事件复验 evidence（eventIndex/toolCallId/quoteHash/quote）并校验候选内容与引用消息的关联；失败不增指标；未校验候选不会注入 L1/SOP；
- 默认不保存 assistant 原文；审计项写入前脱敏并受 `auditRetention` 上限约束；
- 子 Agent 默认不能写长期记忆（工具限制 + 内核写路径检查）；
- `private` 记录不进入 prompt/search/skill；project 范围的 L1/SOP 不注入全局 prompt/skill，但会在所属项目的父会话首轮以“项目上下文目录”出现（只含标题/触发词/id 与 L1 规则摘要，不含 SOP 正文）；
- 可通过 `memex_export` 随时备份。

## 兼容性与限制

- Web 面板只在 DSH Web 会话内可用；headless/CLI 场景使用工具或 MCP；
- 本地 JSON 单文件存储，不是数据库；写操作有所有者令牌文件锁、三路合并、字段级 working 合并与冲突报错（`STORE_CONFLICT`/`VERSION_CONFLICT`）；支持跨进程交替读写，不建议高并发同时写；
- `memex_search` 是关键词检索，不是语义检索；
- `memex_distill` 基于显式标记（`规则:`/`决定:`/`事实:`/`注意:`/`SOP:`/`结论:`），不是 LLM 总结；
- MCP 不提供 `memex_distill` / `memex_commit`；`memex-mcp` 与 DSH 插件共享本地 JSON 存储；
- `profileApproval` 默认 `host`，需要宿主支持审批；`arg` 模式只是要求 `approved=true`，不是真实审批；
- 真实父 Agent 的批量提交、高并发同时写、session fork/replay 尚未端到端验证；0.3.0 的压缩恢复、项目上下文重注、项目绑定与切目录回退已在隔离真实 DSH profile（临时 `DSH_HOME`、真实 `/compact` 与 `workingDirectory.set`）live 验证通过（2026-12-27）；发布部署后仍应在桌面 profile/host 复验。

## 版本

候选版本 **0.3.0**（隔离真实 DSH live 验证已通过，尚未 push/发布部署；包含 0.1.1 A1–A9、0.1.2 B1–B9、0.1.3 审计修复、0.1.4 面板/迁移修复、0.1.5 按问题计数提醒、0.1.6/0.2.0 L2 目录和自动召回、0.2.1 来源展示与 Dreaming 整理、0.2.2 schema 热修复、0.2.3 记忆形成流程优化、0.2.4 来源命中显示/召回日志/触发词质量/Dreaming 计划修复、0.2.5 自动召回按需门禁、0.2.6 召回诊断日志与相关词记录，以及 0.3.0 上下文可靠性增强）：

- Host、Web Client 与 MCP 三部分；
- profile/L1 提示词 section，L3 SOP skill provider；
- 15 个 DSH 记忆工具；MCP 13 个工具；
- 可验证 evidence（eventIndex/quoteHash/候选内容关联）、审批/来源信任模型、子 Agent 工具+内核双重写保护；
- 所有者令牌锁 + 三路合并/冲突检测 + 原子写、metrics 批量 flush、working 默认不保存原文与启动迁移；
- private/scope 可见性过滤、L1/L2/project 预算、project 生命周期；
- 全字段密钥扫描、审计脱敏与覆盖、提醒计数修复、SOP 删除立即失效；
- GA 记忆导入与 JSON 导出、会话标题栏记忆面板；
- `memex-mcp` stdio MCP 适配（含 schema 校验与配置透传）。
- L2 目录 section、`memex_index({layer:"L2"})`、中文/术语检索增强与 pre-step 本地自动召回（目录/召回仅注入标题+摘要+数据声明）。
- 来源模型/召回日志、来源+命中展示、梦醒（Dreaming）安全整理与后台调度、`memex_dream` 工具、面板「来源」tab。
- distill 候选带 evidence/triggers 与可直接提交 JSON；提醒文案给出显式标记→distill→commit 流程。
- 召回相关词/阈值写入 `meta.recallLog`；`recall-trace.jsonl` 记录每次候选命中的召回判定、候选分数与近失候选，供后续统一调参。
- `memex_search`/自动召回命中片段围绕命中词截取；压缩后恢复（单会话、每次压缩最多一次）；会话作用域固定与 project 写入保护；项目 L1/L3 SOP 目录首轮注入；`memex-memory` skill 纪律强化；local-only 运行时无网络门禁。

完整变更见 [CHANGELOG.md](CHANGELOG.md)。

## 文档与反馈

- 安装与运行环境：[INSTALL.md](INSTALL.md)
- 问题反馈：<https://github.com/Wanaki-Ame/dsh-memex/issues>
- 发布页：<https://github.com/Wanaki-Ame/dsh-memex/releases>

## License

MIT © 2026 Wanaki-Ame
