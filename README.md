# Memex

DeepSeek Harness 的自带长期记忆与自进化插件。

Memex 是一个 **Host-only** DSH bundle。它使用本地存储，不依赖任何外部记忆服务。

## 功能

- `profile` 热记忆：用户身份/偏好，以 `memex-profile` section 注入。
- `L1` 规则/索引：以 `memex-index` section 注入。
- `L2` 事实/文档、`L3` SOP/工具引用：按需读取/检索。
- 14 个工具：`memex_status`、`memex_index`、`memex_read`、`memex_search`、`memex_patch`、`memex_working`、`memex_profile`、`memex_distill`、`memex_commit`、`memex_project`、`memex_cleanup`、`memex_metrics`、`memex_import`、`memex_export`。
- `memex-memory` skill：GA 风格的记忆纪律。
- L1 `+20/5000` 守卫、证据要求、密钥扫描、audit、版本控制、子 Agent 写保护、working state 与 dirty 提示。
- L3 SOP skill provider（`memex-sop-*`）。
- GA 记忆导入（默认 dry-run）与 JSON 导出。

## 环境要求

- DSH `^0.3.0-rc.2`（实测 `0.3.0-rc.2`）。
- Node.js `>=22.19.0`（由 DSH 运行时提供）。
- 不需要外部记忆服务、不需要网络。
- `@deepseek-ai/dsh-tools`、`@deepseek-ai/dsh-llm`、`@deepseek-ai/schemastery` 由 DSH/宿主提供，`package.json` 中声明为 optional peerDependencies。

## 安装

推荐从目录安装：把本目录（或发布包解压后的目录）加入 **Plugins** → **Add plugin**，或在有 `plugin_manager` 的会话中：

```text
plugin_manager action="install_bundle" target="<绝对路径>/dsh-memex"
```

安装后确认 `memex` 行已启用；旧会话的工具列表可能不会刷新，建议新建会话。

如果同时启用了其他记忆插件，建议先禁用，避免两套记忆同时注入。Memex 不依赖其他记忆插件。

详细安装、配置、数据目录、故障排查见 [INSTALL.md](INSTALL.md)。

## 配置

插件行 id 是 `memex`。常用配置：

| 键 | 默认 | 说明 |
|---|---|---|
| `dataDir` | `~/.dsh/memex` | 本地 JSON 存储目录 |
| `profileMaxChars` | `1500` | profile section 预算 |
| `l1MaxChars` | `3000` | L1 section 预算（硬上限 5000） |
| `l1MaxGrowth` | `20` | L1 单次净增上限 |
| `requireEvidence` | `true` | distill 来源写入需要 evidence |
| `injectDirtyHint` | `true` | 每轮结束后的 dirty 提醒 |
| `requireApprovalForProfile` | `true` | profile 写入审批 |
| `profileApproval` | `arg` | `arg` 要求 `approved=true`；`host` 走 `tools/pre-execute` |
| `subagentWrites` | `false` | 子 Agent 是否允许写长期记忆 |
| `staleDays` | `90` | cleanup 过期阈值 |

## 验证

新会话中调用：

```text
memex_status
memex_metrics
memex_cleanup
```

应看到 `[MEMEX]` section、`memex-memory` skill 和 14 个 `memex_*` 工具。

## 限制（0.1.0）

- 本地 JSON 单文件存储，不是数据库；多进程并发写未验证。
- `memex_search` 是关键词检索，不是语义检索。
- `memex_distill` 基于显式 marker（`规则:`/`决定:`/`事实:`/`注意:`/`SOP:`/`结论:`），不是 LLM 总结。
- 没有 UI；是 Host-only bundle。
- `profileApproval: host` 依赖宿主审批支持；当前测试会话禁用了审批提示，因此该路径只做了 kernel 测试。
- 真实父 Agent 的 `memex_commit` 工具调用、真实 goals/schedule/workflow 任务、session fork/replay 尚未做端到端验证。

## 开发/打包

```powershell
cd <memex源码目录>
node scripts/verify-runtime.mjs
node scripts/package.mjs
```

打包产物默认在当前仓库的 `release/` 下（`memex-0.1.0/` 与 `memex-0.1.0.tgz`）；可用 `MEMEX_RELEASE_DIR` 指定输出目录。
