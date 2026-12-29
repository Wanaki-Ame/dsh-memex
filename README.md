# Memex

[English](README.en.md) | **简体中文**

> 给 DeepSeek Harness 的长期记忆与自进化插件

**当前版本：v0.3.2** · 适配 DSH `>=0.3.0-rc.2 <0.4.0-0 || ^0.4.0-rc.1` · MIT License

Memex 让 DSH Agent 不再从零开始。它把一次任务中真正可复用的经验，在可校验证据支持时沉淀为长期记忆，并在下一次会话中自动带回——不是简单聊天记录，而是一套有分层、有预算、有审计的记忆系统。

> **0.3.0 主题：上下文可靠性。** 补齐压缩后恢复、会话作用域固定、项目 L1/SOP 目录、命中片段、Skill 纪律与 local-only 门禁，并修复真实 DSH 用户消息形态下的按需召回。已通过 31 个隔离测试、隔离真实 DSH live 与桌面实机 host live 验证。

> **0.3.1 阈值调整：** 根据 0.3.0 的 `recall-trace.jsonl`（67 条）将 `recallMinScore` 默认值由 3 调整为 **14**，过滤“测试”等泛词误召回并保留相关召回；详见 [CHANGELOG.md](CHANGELOG.md) 与 [docs/RECALL_AND_DREAMING.md](docs/RECALL_AND_DREAMING.md)。

> **0.3.2 兼容更新：** 适配 DSH 0.4.0-rc.1，同时保留 DSH 0.3.x 支持；未改变记忆检索、写入或运行时行为。详见 [CHANGELOG.md](CHANGELOG.md)。

## 为什么需要 Memex

DSH 的会话日志能记住一次对话，但跨会话的经验需要有人整理。Memex 负责这件事：

- **记住该记的**：规则、事实、SOP、工具用法、项目约定；
- **忘掉该忘的**：一次性事件、临时路径、模型猜测、密钥；
- **让记忆可复用**：L1 常驻索引 + L2/L3 按需读取，不把上下文塞满；
- **让写入可审计**：长期记忆带来源、版本、审计；未通过证据校验的候选不会注入 L1/SOP；
- **让 Agent 自进化**：从真实工具结果中提取候选，经审阅后写回记忆。

## 0.3.0 更新亮点

| 能力 | 解决的问题 | 当前行为 |
|---|---|---|
| **压缩后恢复** | 长会话自动压缩后，模型忘记当前任务约束 | 成功 `compaction/end` 后，下一次 pre-step 仅对当前会话回注一次 `working.key_info`（脱敏、默认 ≤600 字符），并重注项目 L1/SOP 目录 |
| **会话作用域固定** | 会话中途切目录导致项目记忆串台；working TTL 到期丢失项目绑定 | 首次进入把 workspace/project 固定在独立 `sessionScopes`（默认 1000 条，独立于 working）；切目录后只召回 global L2、暂停项目目录、拒绝 project 写入（`WORKSPACE_SCOPE_CHANGED`） |
| **项目上下文目录** | 项目 L1/SOP 不在全局 prompt/skill 中，模型看不到 | 父会话首轮注入项目 L1 规则摘要 + L3 SOP 标题/触发词/id（不含正文，默认 ≤600 字符）；压缩后重注；子 Agent 不注入 |
| **命中片段** | 长文档命中的正文在深处，摘要只显示开头 | `memex_search` 与自动召回摘要围绕命中词截取（约 2/3 前、1/3 后）；默认 `searchSnippetChars=240`、`recallSnippetChars=100` |
| **Skill 纪律** | 过度搜索、照搬旧记忆、把临时指令长期化 | `memex-memory` skill 明确指令优先级链、活代码/测试验证、按需搜索与保存/更新/遗忘判断 |
| **local-only 门禁** | 防止运行时误引入网络依赖 | `check-local-only.mjs` 递归扫描 22 个运行时文件（0 命中）；`client.js` 同源面板 API 是唯一白名单 |

> 0.3.0 还修复了真实 DSH 形态下的按需召回：只把真实用户消息（`source.kind === 'user'`）当作用户请求，排除 DSH 注入的 runtime-context/skill-catalog/time-context/memex 等 user-role 消息；`eventMessage()` 同时兼容真实 `event.data` 与测试 fixture。完整行为与边界见 [docs/CONTEXT_RELIABILITY.md](docs/CONTEXT_RELIABILITY.md)。

## 核心能力

- **完整本地记忆栈**：本地 JSON 存储，无外部记忆服务/网络；写入具备文件锁、三路合并、版本、预算与审计。
- **profile + L1 热记忆**：用户画像和核心规则作为 prompt section 每次会话注入。
- **L2/L3 分层**：事实/文档按需检索；SOP 动态作为 DSH skill 出现；工具引用指向已注册 DSH tool。
- **15 个记忆工具**：覆盖状态、索引、读取、检索、写入、提纯、工作记忆、项目、清理、指标、Dreaming、导入与导出。
- **按需自动召回**：只有当前用户消息或 `working.keyInfo` 命中候选且达到阈值才注入；旧上下文只参与已命中候选的排序；带来源/命中说明、召回日志与 `recall-trace.jsonl` 诊断。
- **证据与守卫**：校验会话事件、quoteHash 与候选内容关联；未校验记录不进入 L1/SOP；密钥扫描、乐观版本、子 Agent 工具+内核双重写保护。
- **记忆形成与 Dreaming**：显式标记 → `memex_distill` → `memex_commit`；本地确定性 Dreaming 合并完全重复、为空 triggers 补词、其余只给建议。
- **可观测与可迁移**：来源展示、召回日志/诊断、可视化面板、GenericAgent 记忆导入、JSON 导出、`memex-mcp` stdio MCP 适配。

## 记忆分层

| 层 | 内容 | 何时可见 |
|---|---|---|
| `profile` | 用户身份、偏好、长期协作约定 | 每次会话的 `memex-profile` section |
| `L1` | 短规则、指针 | 每次会话的 `memex-index` section |
| `L2` | 环境事实、决策、长文档 | 按需 `memex_read` / `memex_search`；满足条件时自动召回 |
| `L3` | 场景 SOP（skill）、工具引用（tool_ref） | 按需加载 skill / 工具；项目 SOP 以项目上下文目录出现（不含正文） |
| `L4` | 会话历史 | 由 DSH session log 保存；Memex 不复制完整 L4，默认不保存 assistant 原文 |
| `working` | 当前任务约束、进度、摘要 | 当前会话短期状态；默认单字段 ≤2000 字符、最多 50 会话、30 天 TTL；压缩后可一次性回注 `key_info` |
| 会话作用域绑定 | 会话首次 pin 的 workspace/project（内部 `store.sessionScopes`） | 独立于 working TTL/容量，默认保留最新 1000 条（`scopePinMaxSessions`） |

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

- DSH `>=0.3.0-rc.2 <0.4.0-0 || ^0.4.0-rc.1`（实测 `0.3.0-rc.2`、`0.4.0-rc.1`）
- Node.js `>=22.19.0`（由 DSH 运行时提供）
- 不需要外部记忆服务或网络

### 安装

1. 获取安装目录：从 [Releases](https://github.com/Wanaki-Ame/dsh-memex/releases) 下载发布包并解压，或按 [INSTALL.md](INSTALL.md) 从源码打包（`npm run pack:local`）；
2. 在 DSH 中打开 **Plugins → Add plugin**，选择解压后的目录；
3. 确认 `memex` 插件行已启用；
4. 新建会话，调用 `memex_status`、`memex_metrics` 验证。

> 如果同时启用了其他记忆插件，建议先禁用它们，避免两套记忆同时注入。完整安装、配置、数据目录、面板与 MCP 说明见 [INSTALL.md](INSTALL.md)。

### 验证（可选）

```bash
npm run check     # 运行时/依赖检查
node scripts/check-local-only.mjs   # 递归扫描运行时网络调用（0 命中）
```

> 测试脚本不随仓库或发布包分发；本地开发环境另运行 31 个隔离测试文件。

## 工具一览

| 类别 | 工具 | 作用 |
|---|---|---|
| 状态 | `memex_status` | 存储、预算、记录数与最近审计 |
| 状态 | `memex_metrics` | 读取/检索/写入/提纯/召回/Dreaming 等计数 |
| 索引 | `memex_index` | 查看 L1 索引；`layer:"L2"` 查看 L2 目录（标题/触发词/id，不含正文） |
| 读取 | `memex_read` | 按 id 读取记录，支持 offset/limit |
| 检索 | `memex_search` | 关键词检索（词法，不是语义）；深正文命中返回命中附近片段 |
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

## 记忆形成流程与 Skill 纪律

1. 在本轮回复中**单独写一行**显式标记：`事实:`、`规则:`、`决定:`、`注意:`、`SOP:` 或 `结论:`；
2. 调用 `memex_distill`：只读取“成功工具结果之后、assistant 消息里的显式标记”，返回带 `evidence`、`triggers` 建议和可直接提交 candidates JSON 的候选；
3. 审阅/修改 title、triggers、tags，调用 `memex_commit({candidates:[...]})`；不通过证据/内容校验的候选不会写入；
4. 没有可复用内容就忽略提醒；**提醒与 dirty hint 只提示，不会自动写记忆**。

`memex-memory` skill 规定：system/developer > AGENTS.md > 当前用户请求 > 存储记忆；用活代码/测试验证记忆；按需搜索；只保存可复用、可验证的事实/SOP；临时指令不长期化，过时记忆应更新或遗忘。详见 [skills/memex-memory.md](skills/memex-memory.md)。

## 常用配置

完整配置表（含分组、提醒 YAML、Dreaming 与状态分页）见 [INSTALL.md §4](INSTALL.md#4-配置)。常用项：

| 键 | 默认 | 说明 |
|---|---|---|
| `dataDir` | `~/.dsh/memex` | 本地 JSON 存储目录 |
| `profileMaxChars` / `l1MaxChars` | `1500` / `3000` | 用户画像 / L1 索引预算（L1 硬上限 5000） |
| `recallEnabled` / `recallMinScore` | `true` / `14` | 自动召回开关与评分阈值（0.3.1 起默认 14） |
| `recallMaxItems` / `recallMaxChars` | `3` / `800` | 单次召回条数 / 块字符上限 |
| `compactionRestore` / `compactionRestoreMaxChars` | `true` / `600` | 压缩后恢复开关 / `key_info` 上限 |
| `scopeGuard` / `scopePinMaxSessions` | `true` / `1000` | 会话作用域固定开关 / 绑定保留上限 |
| `projectContextIndex` / `projectContextIndexMaxChars` | `true` / `600` | 项目 L1/SOP 目录开关 / 字符上限 |
| `recallLogEnabled` / `recallTraceEnabled` | `true` / `true` | 最近召回日志 / 诊断 trace 开关 |
| `dreamingEnabled` / `dreamingMode` | `true` / `safe` | Dreaming 开关 / 模式 |
| `searchSnippetChars` | `240` | `memex_search` 摘要字符上限 |

## 验证与基准摘要

- **隔离测试**：本地开发环境 31/31 个测试文件通过（测试脚本不随仓库/发布包分发）；`npm run check` 通过；local-only 扫描 22 个运行时文件 0 命中。
- **真实 DSH live**：隔离 profile 与桌面 host 实机均通过（桌面 14/14 项检查：真实 `/compact` 后同时恢复 `key_info` 与项目目录；切目录后只召回 global 且 `memex_project` 抛 `WORKSPACE_SCOPE_CHANGED`；返回原目录恢复）。
- **LoCoMo 全量（每模式 n=1,976）**：最终 0.3.0 与 0.2.6 逐题检索/自动召回指标完全一致（auto hit@3 `0.6275/0.6093/0.6387`，search hit@10 `0.8451/0.8462/0.8512`）；命中片段将 search 实际查询词覆盖提升至 `1.0000`，平均摘要 252 → `240.00` 字符。
- 完整数字、弱项与 0.3.0 边界见 [docs/VERIFICATION.md](docs/VERIFICATION.md)。

## 文档导航

| 文档 | 内容 |
|---|---|
| [INSTALL.md](INSTALL.md) | 安装、运行要求、完整配置表、提醒 YAML、数据/备份/GA 导入导出、可视化面板、MCP 适配、FAQ、已知限制 |
| [docs/CONTEXT_RELIABILITY.md](docs/CONTEXT_RELIABILITY.md) | 0.3.0 压缩恢复、作用域固定、项目目录、命中片段、Skill 纪律、local-only 门禁与边界 |
| [docs/RECALL_AND_DREAMING.md](docs/RECALL_AND_DREAMING.md) | L2 目录、按需自动召回、检索与命中片段、来源展示、召回日志与诊断 trace、Dreaming |
| [docs/VERIFICATION.md](docs/VERIFICATION.md) | 隔离测试、真实 DSH live、LoCoMo 全量基准、兼容性与限制 |
| [CHANGELOG.md](CHANGELOG.md) | 完整变更历史 |
| [skills/memex-memory.md](skills/memex-memory.md) | L0 记忆纪律 Skill |

## 版本

当前版本 **0.3.2**。0.3.2 扩展 DSH 兼容范围至 0.4.0-rc.1，并保留 0.3.x 支持；0.3.1 根据 0.3.0 的召回诊断数据将 `recallMinScore` 默认值 3→14；相较 0.2.6，0.3.0 聚焦上下文可靠性（A1–A6），并修复真实 DSH 用户消息形态下的按需召回；0.2.x 已提供 L2 目录、按需自动召回、来源/召回日志与诊断 trace、Dreaming 整理、证据/守卫、记忆面板、提醒、MCP 与 GA 导入导出等能力。更早历史见 [CHANGELOG.md](CHANGELOG.md)。

## 文档与反馈

- 安装与运行环境：[INSTALL.md](INSTALL.md)
- 变更记录：[CHANGELOG.md](CHANGELOG.md)
- 问题反馈：<https://github.com/Wanaki-Ame/dsh-memex/issues>
- 发布页：<https://github.com/Wanaki-Ame/dsh-memex/releases>

## License

MIT © 2026 Wanaki-Ame
