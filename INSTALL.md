# Memex 安装与运行环境

## 1. 运行要求

| 项 | 要求 |
|---|---|
| DSH | `>=0.3.0-rc.2 <0.4.0-0 || ^0.4.0-rc.1`（实测 `0.3.0-rc.2`、`0.4.0-rc.1`；`package.json` 的 `engines.dsh` 会校验） |
| Node.js | `>=22.19.0`（由 DSH 运行时提供；插件本身不需要额外 Node 安装） |
| 记忆服务 | **不需要**任何外部记忆服务；Memex 自带本地 JSON 存储 |
| 网络 | 不需要 |
| 数据目录 | 默认 `~/.dsh/memex`，可通过 `dataDir` 修改 |
| 依赖 | `@deepseek-ai/dsh-tools`、`@deepseek-ai/dsh-llm`、`@deepseek-ai/schemastery` 由 DSH/宿主提供；`package.json` 已声明为 optional peerDependencies |

> 如果 profile 里同时启用了其他记忆插件，建议先禁用它们，避免两套记忆同时注入。Memex 自身不依赖其他记忆插件。

## 2. 安装方式

### 方式 A：从目录安装（推荐）

1. 拿到发布包目录（例如 `memex-0.3.2/`，或从 tarball 解压）。
2. 在 DSH 中打开 **Plugins** → **Add plugin**，选择该目录。
3. 在 Plugins 列表确认 `memex` 行已启用。
4. 新建一个会话；旧会话的工具列表可能不会刷新。

### 方式 B：使用 `plugin_manager`

在有 `plugin_manager` 工具的 DSH 会话中，传入该目录的**绝对路径**：

```text
plugin_manager action="install_bundle" target="<绝对路径>/memex-0.3.2"
```

如果安装返回 `application: applied`，说明已生效。若返回 `incompatible-version`，检查 DSH 版本是否在 `engines.dsh` 范围内；不要跳过版本检查。

### 方式 C：tarball

`release/memex-0.3.2.tgz` 是 `npm pack` 产物。当前 DSH 的本地插件安装以目录为目标，建议先解压：

```powershell
tar -xzf memex-0.3.2.tgz
```

然后按方式 A/B 安装解压出的 `package/` 目录。不要直接修改 profile 的 `package.json` 或 `cordis.patch.yml`。

## 3. 启用后验证

新建会话后，检查：

1. 工具列表中存在 `memex_status`、`memex_index`、`memex_search`、`memex_patch`、`memex_distill`、`memex_dream` 等 15 个 `memex_*` 工具；
2. skill 目录中存在 `memex-memory`；
3. 会话指令中出现 `[MEMEX]` section；
4. 调用：

```text
memex_status
memex_metrics
memex_cleanup
```

预期 `memex_status` 显示 `storageMode=json-file`、`dataDir`、profile/L1 预算和记录数。

## 4. 配置

插件行 id 是 `memex`。以下为全部配置项与默认值（分主题列出；`~` 表示 `~/.dsh/memex`）。配置应通过 DSH 的配置编辑流程写入，不要直接手工改 profile 的 `cordis.patch.yml`。

### 核心与存储

| 键 | 默认 | 说明 |
|---|---|---|
| `enabled` | `true` | 是否启用 Memex |
| `dataDir` | `""` → `~/.dsh/memex` | 本地 JSON 存储目录 |
| `profileMaxChars` | `1500` | 用户画像注入预算 |
| `l1MaxChars` | `3000` | L1 索引预算（硬上限 5000） |
| `l1MaxGrowth` | `20` | L1 单次净增上限 |
| `l2MaxBytes` | `30720` | L2 同 scope（fact + doc）字节上限 |
| `projectMaxChars` | `8000` | project scope 内容字符上限 |
| `l3MaxLines` | `100` | 单条 L3 SOP 最大行数 |
| `l3MaxChars` | `10240` | 单条 L3 SOP 最大字符数 |
| `maxDocChars` | `200000` | 单条 doc 记录最大字符数 |
| `maxReadChars` | `12000` | `memex_read` 默认返回的最大字符数 |
| `searchMaxResults` | `20` | `memex_search` 默认最大返回条数 |
| `staleDays` | `90` | `memex_cleanup` 过期判定天数 |
| `auditRetention` | `10000` | 审计最多保留条数 |
| `importMaxBytes` | `2097152` | 单个导入文件最大字节数 |
| `lockTimeoutMs` | `3000` | 等待存储锁超时毫秒数 |
| `lockStaleMs` | `600000` | 持有者进程仍存活时锁的最长保留毫秒数 |
| `allowExternalExport` | `false` | 是否允许导出到 `dataDir/exports` 之外 |
| `profileSectionOrder` | `0` | 用户画像 section order；0 自动 |
| `indexSectionOrder` | `0` | L1 section order；0 自动 |

### 证据、审批与安全

| 键 | 默认 | 说明 |
|---|---|---|
| `requireEvidence` | `true` | distill 来源写入必须有 evidence |
| `requireApprovalForProfile` | `true` | profile 写入是否审批 |
| `profileApproval` | `host` | `host` 通过 `tools/pre-execute` 请求宿主审批；`arg` 仅要求 `approved=true`（非真实审批） |
| `subagentWrites` | `false` | 子 Agent 是否允许写长期记忆 |

### 工作记忆、压缩恢复与作用域（0.3.0）

| 键 | 默认 | 说明 |
|---|---|---|
| `workingMaxChars` | `2000` | working 的 key_info/summary 单字段上限 |
| `workingMaxSessions` | `50` | working 最多保留会话数 |
| `workingTtlDays` | `30` | working 会话过期天数；0 表示不按时间清理 |
| `workingCaptureSummary` | `false` | 是否把 assistant 文本脱敏截断后写入 working.summary |
| `compactionRestore` | `true` | 压缩成功后下一次 pre-step 是否回注当前会话 `working.key_info`（单会话、每次压缩最多一次） |
| `compactionRestoreMaxChars` | `600` | 压缩恢复注入的 `key_info` 字符上限 |
| `scopeGuard` | `true` | 固定会话首次绑定的 workspace/project；切目录后暂停项目级记忆并拒绝 project 写入 |
| `scopePinMaxSessions` | `1000` | 会话作用域绑定最多保留条数（独立于 working TTL；超出按 `pinnedAt` 淘汰最旧） |
| `projectContextIndex` | `true` | 父会话首轮是否注入当前项目 L1/L3 SOP 目录（不含正文） |
| `projectContextIndexMaxChars` | `600` | 项目上下文目录字符上限 |

### 自动召回、检索与诊断

| 键 | 默认 | 说明 |
|---|---|---|
| `l2CatalogEnabled` | `true` | 是否在 prompt 注入 L2 目录（标题/触发词/id，不含正文） |
| `l2CatalogMaxItems` | `12` | L2 目录最多条目数 |
| `l2CatalogMaxChars` | `400` | L2 目录总字符预算 |
| `l2CatalogSectionOrder` | `0` | L2 目录 section order；0 自动为 indexOrder+1 |
| `l2CatalogIncludeId` | `true` | L2 目录是否带记录 id |
| `recallEnabled` | `true` | 是否在 pre-step 自动召回可能相关的 L2 |
| `recallMaxItems` | `3` | 单次自动召回最多条数 |
| `recallMaxChars` | `800` | 单次自动召回块字符上限（含来源/命中段） |
| `recallSnippetChars` | `100` | 每条召回摘要字符上限 |
| `recallMinScore` | `14` | 自动召回评分阈值（0.3.1 起默认 14；基于 recall-trace 数据调整） |
| `recallContextChars` | `2000` | 自动召回使用的最近上下文最大字符数 |
| `recallMaxPerTurn` | `2` | 每个用户问题最多自动召回注入次数 |
| `recallSkipChild` | `false` | 是否跳过子 Agent 自动召回 |
| `recallShowSource` | `true` | 召回块是否显示来源 |
| `recallShowWhy` | `true` | 召回块是否显示命中字段/分数 |
| `recallSourceChars` | `44` | 每条来源段字符上限 |
| `recallWhyChars` | `28` | 每条命中说明字符上限 |
| `recallEvidenceQuote` | `false` | 召回块是否带证据 quote；默认不带 |
| `recallLogEnabled` | `true` | 是否记录最近自动召回日志 |
| `recallLogLimit` | `100` | 召回日志上限（0 关闭） |
| `recallTraceEnabled` | `true` | 是否把每次候选命中的召回判定写入 `recall-trace.jsonl`（调参用） |
| `recallTraceMaxBytes` | `10485760` | `recall-trace.jsonl` 大小上限（字节；超过后轮转为 `.1`） |
| `stateRecallLimit` | `20` | `/state` 默认返回最近召回条数 |
| `sourceEvidenceChars` | `160` | 工具/面板单条证据 quote 截断字符数 |
| `searchSnippetChars` | `240` | `memex_search` 每条结果摘要字符上限；命中在正文深处时展示命中附近片段 |
| `stateRecordLimit` | `200` | `/state` 单页最大记录数 |
| `stateWorkingLimit` | `20` | `/state` 单页最大 working 会话数 |
| `stateAuditLimit` | `50` | `/state` 单页最大审计条数 |

### Dreaming

| 键 | 默认 | 说明 |
|---|---|---|
| `dreamingEnabled` | `true` | 启用 Dreaming 子系统 |
| `dreamingAutoRun` | `true` | 是否后台自动运行 Dreaming |
| `dreamingMode` | `safe` | `safe` 自动应用安全子集；`suggest` 只建议 |
| `dreamingIdleMinutes` | `10` | turn/end 后空闲多少分钟触发 |
| `dreamingCooldownMinutes` | `360` | 后台运行最小冷却分钟数 |
| `dreamingMaxOps` | `20` | 单次最多应用操作数 |
| `dreamingMaxRecords` | `500` | 扫描 L2 记录上限 |
| `dreamingAutoEnrich` | `true` | safe 模式是否给空 triggers 的 global L2 补触发词 |
| `dreamingAutoArchiveStale` | `false` | 是否自动归档过期未用 L2 |
| `dreamingStaleDays` | `0` | 0 沿用 staleDays |
| `dreamingPromoteMinRecalls` | `3` | 提升 L1 建议阈值 |
| `dreamingLlmEnabled` | `false` | 可选 LLM Dreaming；首版关闭 |
| `dreamLogLimit` | `20` | Dreaming 运行日志上限 |
### 记忆整理提醒

默认开启，按 DSH `step` 计数：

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
- 任务完成（`turn/end` 且 `completed`）且本轮 step 数 ≥ `minSteps`、有工具结果时提醒；
- 或本轮累计 `everySteps` 个 step 时提醒；
- `remindersPerTurn` 默认 `1`：每次用户问题最多提醒 1 次；可选 `2/3/5`，设为 `0` 表示不限次数；`onTurnEnd` 与 `everySteps` 共用这个次数上限；
- 提醒只注入一条 user 消息，提示模型执行 `memex_distill` + `memex_commit`，不会自动写入，也不会额外调用模型；
- 模型调用过 `memex_distill` / `memex_commit` / `memex_patch` / `memex_import` 后计数重置；
- `projects` 按 workspace 路径覆盖全局设置；`enabled: false` 可单独关闭某个项目；
- 示例中的 `D:\Workspace\example-project` 只是占位路径，请替换为你的实际 workspace 路径；
- 面板“提醒”页可可视化编辑并保存；保存后写入本地 store，覆盖插件配置默认值，可“恢复插件默认”。

## 5. 数据与备份

- 默认存储：`~/.dsh/memex/store.json`。
- 导出：调用 `memex_export`，默认写到 `<dataDir>/exports/memex-export-<timestamp>.json`。
- 导入 GA 记忆：`memex_import` 默认 `dry_run=true`，只预览；`dry_run=false` 才写入。
- 卸载/停用：在 Plugins 中禁用 `memex` 行；如需清除数据，备份后删除 `~/.dsh/memex`。
- 不要同时运行 GA 的 scheduler/L4 进程写同一批记忆；Memex 是唯一记忆权威。

### GA 记忆导入（`memex_import`）

如果曾使用 GenericAgent（GA），它的 `memory/` 目录通常包含 `global_mem_insight.txt`（L1 索引/规则）、`global_mem.txt`（L2 事实）、`*_sop.md`（场景 SOP）。`memex_import` 会把这些文件解析成 Memex 候选记录：

- 默认 `dry_run=true`，只预览，不写入；确认后传 `dry_run=false`；
- 自动跳过疑似密钥的行，不导入 `.py` 工具；
- 不导入 L4 原始会话、scheduler 任务或 goal 状态。

```text
memex_import path="<GA memory 目录>" dry_run=true
```

### JSON 导出（`memex_export`）

`memex_export` 把当前有效记录和用户画像导出为 JSON，默认写到 `<dataDir>/exports/memex-export-<timestamp>.json`，用于备份、审计或迁移；只导出 Memex 自己保存的记忆，不导出聊天记录。

## 6. 可视化记忆面板

插件启用后，在任意会话的顶部标题栏操作区（agent preset、终端等标题栏动作附近）会出现 **记忆** 按钮。点击后打开面板：

- **记忆**：查看/编辑/新增/删除 L1/L2/L3/项目记忆，编辑或清空用户画像；
- **状态**：查看记录数、预算、工作记忆、项目记忆、使用计数和最近审计；工作记忆 `summary` 以 Markdown 渲染，长内容可展开全部；
- **提醒**：可视化编辑记忆整理提醒的全局设置和项目覆盖，保存或恢复插件默认；
- **来源**：查看最近自动召回（含当前词、阈值与命中详情）、Dreaming 状态/试运行/立即整理/运行历史，以及召回日志；
- 手动修改使用用户来源并写入审计；L1 预算、密钥扫描、画像长度等守卫仍然生效；
- 面板读写 `/memex/api/*`，与 DSH 工具、MCP 服务共用同一个 `dataDir`。

如果标题栏没有出现“记忆”按钮，先确认插件行已启用并刷新/重开页面；如果 `/memex/api/state` 返回 401/403，说明当前 Web 会话未通过路由鉴权，请在已登录的 DSH Web 页面中打开。

## 7. MCP 适配

Memex 自带一个无额外依赖的 stdio MCP 服务，入口为 `mcp/cli.js`（安装后也可使用 `memex-mcp` 命令）。协议为 JSON-RPC 2.0 over stdio（newline-delimited）；暴露 13 个工具（不包含依赖 DSH 会话事件的 `memex_distill` / `memex_commit`），与 DSH 插件共享同一数据目录；支持 `--config <json>` / `MEMEX_CONFIG` 配置透传和 `MEMEX_KNOWN_TOOLS`。

启动：

```powershell
node <memex目录>\mcp\cli.js --data-dir <数据目录>
```

也可以设置 `MEMEX_DATA_DIR` 后直接运行 `memex-mcp`。MCP 客户端配置示例：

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
- MCP 进程与 DSH 插件共用本地 JSON 存储，通过文件锁 + 三路合并支持跨进程交替读写；仍建议保留备份并避免高并发写入；
- MCP 不提供 `memex_distill` / `memex_commit`，请使用 `memex_patch` 写入。

## 8. 常见问题

### 插件激活失败：`Cannot find package '@deepseek-ai/schemastery'`

说明插件加载器没有把宿主提供的 `@deepseek-ai/schemastery` 暴露给该 bundle。检查：

- 安装方式是否把 `package.json` 一起带上了（不能只复制 `index.js`）；
- DSH 版本是否在 `engines.dsh` 范围；
- 是否使用 `plugin_manager install_bundle` / **Add plugin** 安装，而不是手工拷贝到 profile 目录。

### 插件激活失败：`unsupported JSON schema ... additionalProperties`

这是工具 schema 校验错误；请使用本发布包中的完整 `lib/tools.js`，不要使用旧版或自行删改 schema。

### `[MEMEX]` section 没有出现

- 确认插件行 `memex` 已启用；
- 新开会话（旧会话可能保留旧工具/section 快照）；
- 如果 profile/L1 为空，section 内容可能很少或为空；先调用 `memex_profile`/`memex_patch` 写入内容。

### 子 Agent 不能写记忆

这是预期行为。子 Agent 的工具会被限制，内核也会拒绝写路径；父 Agent 负责 `memex_patch`/`memex_commit`。需要放开时把 `subagentWrites` 设为 `true`，但不建议在生产中这样做。

## 9. 已知限制（0.3.0）

- 存储是单个本地 JSON 文件，不是数据库；写操作有文件锁与三路合并，支持跨进程交替读写，但不建议高并发同时写。
- `memex_search` 是关键词检索，不是语义/向量检索。
- `memex_distill` 基于显式 marker（`Rule:`/`Decision:`/`Fact:`/`Note:`/`SOP:`/`Conclusion:`），不是 LLM 总结。
- Web 面板只在 DSH Web 会话内可用；headless/CLI 场景使用工具或 MCP。
- `profileApproval` 默认 `host`，依赖宿主审批支持；`arg` 模式只是要求 `approved=true`，不是真实审批。
- 真实父 Agent 的 `memex_commit` 工具调用、高并发同时写、session fork/replay 尚未做端到端验证。
- 0.3.0 边界：压缩恢复标记在进程内存（压缩后、下一 pre-step 前重启会丢标记）；会话作用域只跟随本地 `workingDirectory.get(session)`，远程执行 host 的 cwd 未纳入；显式 `memex_search({scope:"project:<id>"})` / `memex_read(id)` 切目录后仍可用；项目目录只含导航信息不含 SOP 正文；`check-local-only.mjs` 是回归门禁不是安全沙箱；Repo Memory 不在 0.3.0 范围。详见 [docs/CONTEXT_RELIABILITY.md](docs/CONTEXT_RELIABILITY.md) 与 [docs/VERIFICATION.md](docs/VERIFICATION.md)。

## 10. 发布/校验命令

在插件源码目录执行：

```powershell
node scripts/verify-runtime.mjs
npm run check
node scripts/check-local-only.mjs
npm pack --dry-run
```

> 测试脚本不随仓库/发布包分发；本地开发环境的 31 个隔离测试通过 `node test/run-tests.mjs` 运行（需存在本地 `test/` 目录）。

生成可分发目录与 tarball：

```powershell
node scripts/package.mjs
```

产物默认在当前仓库的 `release/` 下（`memex-0.3.2/` 与 `memex-0.3.2.tgz`）；可用 `MEMEX_RELEASE_DIR` 指定输出目录。
