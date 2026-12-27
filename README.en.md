# Memex

[简体中文](README.md) | **English**

> A long-term memory and self-evolution plugin for DeepSeek Harness

**Current version: v0.3.0 (candidate, not yet released)** · Compatible with DSH `^0.3.0-rc.2` · MIT License

Memex keeps DSH agents from starting from zero. It distills genuinely reusable experience from a task, persists it as long-term memory when verifiable evidence supports it, and brings it back in later sessions. It is not a chat transcript: it is a layered memory system with budgets and auditing.

## Why Memex

DSH session logs remember one conversation, but experience across sessions needs curation. Memex handles that:

- **Remember what matters**: rules, facts, SOPs, tool usage, and project conventions.
- **Forget what should be forgotten**: one-off events, temporary paths, model guesses, and secrets.
- **Keep memory reusable**: a resident L1 index plus on-demand L2/L3, without filling the context window.
- **Make writes auditable**: long-term memory carries source, version, and audit entries; candidates that fail evidence verification are not injected into L1/SOP.
- **Let agents evolve**: extract candidates from real tool results, review them, and write them back to memory.

## Core features

- **Complete memory stack built in**: local JSON storage; no external memory service or network required.
- **Profile + L1 hot memory**: the user profile and core rules are injected as prompt sections and are visible in every session.
- **L2/L3 tiers**: facts and documents are retrieved on demand; SOPs appear dynamically as DSH skills; tool references point to registered DSH tools.
- **15 memory tools**: read, search, write, distill, project memory, cleanup, metrics, provenance display, Dreaming consolidation, import, and export.
- **Provenance and recall log**: recall blocks show source and matched fields/score; `memex_read` / `memex_search` return source/evidence/match details; `meta.recallLog` records recent recalls (id/score/matched terms plus request terms and threshold, never raw context); `dataDir/recall-trace.jsonl` appends every candidate-hit recall decision (including below-threshold near misses, candidate scores, related terms, and the threshold snapshot) for later threshold tuning.
- **Matched snippets and context reliability (0.3.0)**: `memex_search` and auto-recall snippets center on the matched term (long documents no longer show only their opening); after a successful context compaction the next pre-step restores the current session's `working.key_info` once (redacted, default ≤600 chars) and re-injects the project directory; each session pins its project independently of working TTL and pauses project-scoped memory plus rejects project writes if the working directory changes (`scopeGuard`); the first parent pre-step injects a compact directory of the current project's L1 rules and L3 SOPs (no SOP bodies); a local-only static gate keeps runtime network-free.
- **Skill discipline (0.3.0)**: the `memex-memory` skill now states the instruction precedence chain (system/developer > AGENTS.md > current user > stored memory), live-code/test verification, on-demand search, and save/forget rules to avoid over-searching, persisting one-off instructions, or trusting stale memory over current code.
- **Dreaming consolidation**: deterministic local cleanup of global L2: merge exact duplicates, enrich empty triggers with high-discrimination terms, and report near-duplicates/conflicts/stale/promotion suggestions; never deletes, never edits content, never calls a model; supports idle/startup background runs and manual `memex_dream`.
- **Actionable memory formation**: write one marker line in the reply (`事实:`/`规则:`/`决定:`/`SOP:` etc.) → `memex_distill` returns candidates with `evidence`, suggested `triggers`, and a commit-ready candidates JSON → review and `memex_commit`; reminders and dirty hints never write memory automatically.
- **Evidence and guards**: L1 single-patch net growth ≤20, default 3000/hard limit 5000; distill/commit verify session events, quoteHash, and candidate-content association; unverified L2 records are only marked `unverified` and never injected into L1/SOP; secret scanning, optimistic versions, and audit logs.
- **Sub-agent safety**: sub-agents can read and distill by default, but cannot write long-term memory; both tool restrictions and kernel write-path checks enforce this.
- **Migration friendly**: preview/import GenericAgent (GA) memory files, and export JSON backups.
- **Visual panel**: the **Memory** button in the session header opens a panel to inspect all memories and status, and to add, edit, or delete records manually.
- **Memory curation reminders**: remind the model to distill + commit when a task completes or after N steps; frequency can be configured per project and edited in the panel.
- **MCP adapter**: the built-in `memex-mcp` stdio MCP server exposes the same memory to other MCP clients.

## Memory layers

| Layer | Content | When visible |
|---|---|---|
| `profile` | User identity, preferences, long-term collaboration conventions | `memex-profile` prompt section in every session |
| `L1` | Short rules, indexes, pointers | `memex-index` prompt section in every session |
| `L2` | Environment facts, decisions, long documents | On demand via `memex_read` / `memex_search` |
| `L3` | Scenario SOPs (skills), tool references (`tool_ref`) | On demand as skills / tools |
| `L4` | Session history | Stored in the DSH session log; Memex does not copy full L4 and does not store raw assistant text by default (redacted, truncated summaries can be explicitly enabled) |
| `working` | Current task constraints, progress, summary | Short-lived session state; default per-field limit ≤2000 characters, max 50 sessions, 30-day TTL; may restore `key_info` once after compaction |
| Session scope pin | Workspace/project pinned on first use (internal `store.sessionScopes`) | Independent of working TTL/capacity; keeps the newest 1000 pins by `pinnedAt` (`scopePinMaxSessions`); legacy working pin fields are read as a fallback |

## How it works

```mermaid
flowchart LR
    A[Real task] --> B[Tool results and session evidence]
    B --> C[memex_distill extracts candidates]
    C --> D[Review and memex_patch / memex_commit]
    D --> E[L1/L2/L3 memories and audit]
    E --> F[profile/L1 injection in later sessions]
    E --> G[On-demand L2/L3 and skills]
    F --> A
    G --> A
```

Memory does not grow automatically: only content that is **verified through tools** and meets reuse criteria enters long-term memory.

## Quick start

### Requirements

- DSH `^0.3.0-rc.2` (tested with `0.3.0-rc.2`)
- Node.js `>=22.19.0` (provided by the DSH runtime)
- No external memory service or network required

### Installation

1. Download the latest release from [Releases](https://github.com/Wanaki-Ame/dsh-memex/releases) and extract it.
2. In DSH, open **Plugins → Add plugin** and select the extracted directory.
3. Confirm the `memex` plugin row is enabled.
4. Start a new session and call:

```text
memex_status
memex_metrics
```

See [INSTALL.md](INSTALL.md) for installation, configuration, data directory, and troubleshooting details (Chinese).

> If other memory plugins are enabled, disable them first so two memory systems do not inject at the same time. Memex does not depend on any other memory plugin.

## Tools

| Category | Tool | Purpose |
|---|---|---|
| Status | `memex_status` | Storage, budgets, record counts, and recent audit entries |
| Status | `memex_metrics` | Usage counters such as reads, searches, writes, distillation, and automatic recall |
| Index | `memex_index` | Current L1 index; `layer:"L2"` shows the L2 catalog (titles/triggers/ids, no content) |
| Read | `memex_read` | Read a record by id, with `offset`/`limit` |
| Search | `memex_search` | Keyword search (lexical, not semantic) |
| Write | `memex_patch` | Create/update L1/L2/L3/project records with guards |
| Write | `memex_profile` | Read/update the user profile (user request or approval) |
| Distill | `memex_distill` | Extract candidates from recent session events (read-only) |
| Distill | `memex_commit` | Commit distilled candidates in a batch |
| Consolidate | `memex_dream` | Local consolidation of global L2 (duplicates, triggers, suggestions); preview by default |
| Working | `memex_working` | Read/update short-term state for the current session |
| Project | `memex_project` | Read/set/clear project memory for the current workspace |
| Maintenance | `memex_cleanup` | Find duplicates, stale records, and ghost tool references (no automatic deletion) |
| Migration | `memex_import` | Preview/import GenericAgent memory files |
| Backup | `memex_export` | Export current records and the user profile as JSON |

## Visual memory panel

After installation, a **Memory** button appears in the session header action area (next to actions such as agent preset and terminal). Click it to open the Memex panel:

- **Memory** tab: view the user profile and all memory records; add, edit, and delete records; edit or clear the profile.
- **Status** tab: view L1/L2/L3/project counts, budgets, working memory, project memory, usage counters, and recent audits. Working `summary` is rendered as safe Markdown (headings, lists, bold, inline code, links, code blocks, and more); long content is collapsed by default with an "Expand all" button.
- **Reminder** tab: visually edit global memory-curation reminder settings and project overrides; save or restore plugin defaults.
- All manual changes are audited as user actions; guards such as the L1 budget, secret scanning, and profile length still apply.
- Data comes from local `~/.dsh/memex/store.json`, shared with the agent tools and the MCP service.

The panel uses DSH's session-header action and `shell.overlay`; it does not modify other plugins' DOM.

## MCP adapter

Memex includes a dependency-free stdio MCP server, `memex-mcp`, so Claude Desktop, Cline, other DSH sessions, or other MCP clients can read and write the same local memory.

- Entry: `mcp/cli.js` (after package installation, the `memex-mcp` command is also available)
- Protocol: JSON-RPC 2.0 over stdio (newline-delimited)
- Tools exposed: 13, covering status, index, read, search, write, profile (read-only), project, cleanup, metrics, Dreaming consolidation, import, and export
- **`memex_distill` / `memex_commit` are not exposed**: they depend on DSH session event evidence; MCP clients should use `memex_patch` directly
- Inputs are validated against JSON Schema; each MCP connection uses its own working session; `--config` / `MEMEX_CONFIG` and `MEMEX_KNOWN_TOOLS` tool-reference validation are supported
- Shares the same data directory as the DSH plugin, default `~/.dsh/memex`

Start it with:

```bash
node <memex-dir>/mcp/cli.js --data-dir <data-dir>
```

Or with environment variables:

```bash
MEMEX_DATA_DIR=<data-dir> memex-mcp
```

Example MCP client configuration:

```json
{
  "mcpServers": {
    "memex": {
      "command": "node",
      "args": ["<memex-dir>/mcp/cli.js", "--data-dir", "<data-dir>"]
    }
  }
}
```

Notes:

- If `--data-dir` is omitted, `MEMEX_DATA_DIR` is used, then `~/.dsh/memex`.
- In MCP mode, `memex_profile` is read-only and writes are disabled; edit the profile in the DSH panel or approval flow.
- The MCP process and the DSH plugin share the local JSON store; file locking and three-way merging support alternating cross-process access. Single-instance use with backups is still recommended.

## Configuration

The plugin row id is `memex`. Common settings:

| Key | Default | Description |
|---|---|---|
| `dataDir` | `~/.dsh/memex` | Local JSON storage directory |
| `profileMaxChars` | `1500` | User profile injection budget |
| `l1MaxChars` | `3000` | L1 index budget (hard limit 5000) |
| `l1MaxGrowth` | `20` | Maximum single-patch growth for L1 |
| `l2MaxBytes` | `30720` | L2 per-scope (fact + doc) byte limit |
| `projectMaxChars` | `8000` | Project-scope content character limit |
| `requireEvidence` | `true` | Whether distillation writes require evidence |
| `reminder` | See below | Curation reminders: `enabled`, `onTurnEnd`, `remindersPerTurn`, `everySteps`, `minSteps`, `projects` |
| `injectDirtyHint` | `true` | Inject a hint when `memex_distill` finds uncommitted candidates |
| `requireApprovalForProfile` | `true` | Whether profile changes require approval |
| `profileApproval` | `host` | `host` uses `tools/pre-execute` approval; `arg` only requires `approved=true` (not real approval) |
| `subagentWrites` | `false` | Whether sub-agents may write long-term memory |
| `staleDays` | `90` | Staleness threshold for cleanup |
| `workingMaxChars` | `2000` | Max characters per working `key_info`/`summary` field |
| `workingMaxSessions` | `50` | Max retained working sessions |
| `workingTtlDays` | `30` | Working session TTL in days; 0 disables time-based cleanup |
| `workingCaptureSummary` | `false` | Whether to store redacted, truncated assistant text in `working.summary`; disabled by default |
| `compactionRestore` | `true` | Restore the current session's `working.key_info` once at the next pre-step after a successful compaction |
| `compactionRestoreMaxChars` | `600` | Max characters of `key_info` injected by the compaction restore |
| `scopeGuard` | `true` | Pin the first workspace/project seen in a session; pause project memory and reject project writes after a directory change |
| `scopePinMaxSessions` | `1000` | Max session scope pins kept (independent of working TTL; oldest by `pinnedAt` evicted first) |
| `projectContextIndex` | `true` | Inject a directory of the current project's L1 rules / L3 SOPs on the first parent pre-step (no SOP bodies) |
| `projectContextIndexMaxChars` | `600` | Character budget of the project context directory |
| `stateRecordLimit` | `200` | Max records per `/state` page |
| `stateWorkingLimit` | `20` | Max working sessions per `/state` page |
| `stateAuditLimit` | `50` | Max audit entries per `/state` page |
| `l2CatalogEnabled` | `true` | Whether to inject the L2 catalog into the prompt (titles/triggers/ids, no content) |
| `l2CatalogMaxItems` | `12` | Max entries in the L2 catalog |
| `l2CatalogMaxChars` | `400` | Total character budget of the L2 catalog |
| `l2CatalogSectionOrder` | `0` | Order of the L2 catalog section; 0 means `indexOrder+1` |
| `l2CatalogIncludeId` | `true` | Whether catalog entries include record ids |
| `recallEnabled` | `true` | Whether to automatically recall relevant L2 records at pre-step |
| `recallMaxItems` | `3` | Max items per automatic recall |
| `recallMaxChars` | `800` | Character budget per recall block (including source/match segments) |
| `recallSnippetChars` | `100` | Max characters per recall snippet |
| `recallMinScore` | `3` | Recall score threshold |
| `recallContextChars` | `2000` | Max characters of recent context used for auto-recall |
| `recallMaxPerTurn` | `2` | Max automatic recall injections per user question |
| `recallSkipChild` | `false` | Whether to skip auto-recall for sub-agents |
| `recallShowSource` | `true` | Show the source segment in recall blocks |
| `recallShowWhy` | `true` | Show matched fields/score in recall blocks |
| `recallSourceChars` | `44` | Max characters for each source segment |
| `recallWhyChars` | `28` | Max characters for each match explanation |
| `recallEvidenceQuote` | `false` | Include evidence quotes in recall blocks (off by default) |
| `recallLogEnabled` | `true` | Record recent automatic recalls |
| `recallLogLimit` | `100` | Max recall log entries (0 disables) |
| `recallTraceEnabled` | `true` | Append every candidate-hit recall decision to `recall-trace.jsonl` for threshold tuning |
| `recallTraceMaxBytes` | `10485760` | Max size of `recall-trace.jsonl` in bytes (default 10 MiB; rotates to `.1`) |
| `stateRecallLimit` | `20` | Default recent recalls returned by `/state` |
| `sourceEvidenceChars` | `160` | Max characters per evidence quote in tools/panel |
| `searchSnippetChars` | `240` | Max characters per `memex_search` snippet; shows a window around a deep body match |
| `dreamingEnabled` | `true` | Enable the Dreaming subsystem |
| `dreamingAutoRun` | `true` | Run Dreaming automatically (idle/startup) |
| `dreamingMode` | `safe` | `safe` applies the safe subset; `suggest` only reports |
| `dreamingIdleMinutes` | `10` | Idle minutes after turn/end before Dreaming runs |
| `dreamingCooldownMinutes` | `360` | Minimum minutes between automatic runs |
| `dreamingMaxOps` | `20` | Max operations applied per run |
| `dreamingMaxRecords` | `500` | Max L2 records scanned per run |
| `dreamingAutoEnrich` | `true` | Fill empty triggers on global L2 in safe mode |
| `dreamingAutoArchiveStale` | `false` | Auto-archive stale unused L2 (suggestions by default) |
| `dreamingStaleDays` | `0` | 0 falls back to `staleDays` |
| `dreamingPromoteMinRecalls` | `3` | Recall threshold for promotion suggestions |
| `dreamingLlmEnabled` | `false` | Optional LLM Dreaming; fixed off in this release |
| `dreamLogLimit` | `20` | Max Dreaming run log entries |

### Memory curation reminders

Enabled by default and counted in DSH **steps**:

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

- **Counters reset per user question (turn)**: each new user message resets both the step counter and the reminder count; this is not once per entire conversation.
- A reminder is delivered before the next model call when a task completes (`turn/end` with `completed`), the turn used at least `minSteps` steps, and there was a tool result.
- Or when the current turn reaches `everySteps` steps.
- `remindersPerTurn` defaults to `1`: at most one reminder per user question. Options are `2/3/5`; `0` means unlimited. `onTurnEnd` and `everySteps` share this limit.
- A reminder injects a single user message asking the model to run `memex_distill` + `memex_commit`; it never writes automatically and never makes an extra model call.
- Calling `memex_distill` / `memex_commit` / `memex_patch` / `memex_import` resets the step counter.
- `projects` overrides global settings by workspace path; `enabled: false` disables a single project.
- `D:\Workspace\example-project` is only a placeholder; replace it with your actual workspace path.
- The **Reminder** panel tab edits and saves these settings. Saved settings are written to the local store, override plugin config defaults, and can be restored with "Restore plugin defaults".

### L2 catalog and automatic recall

- **L2 catalog** is a separate prompt section, `memex-l2-catalog`: it lists global, active, non-private, non-unverified L2 titles/triggers/id (never content), default ≤12 entries and ≤400 characters; each entry shows at most the first 3 triggers (write order, most important first); an empty catalog returns an empty string and consumes no tokens; L1 budgets and `l1Chars()` are unaffected.
- **Automatic recall** matches global/current-project L2 on every `agent/pre-step` locally. **A candidate is recalled only when the current user message or `working.keyInfo` matches it at `recallMinScore`**; older session events/tool results only rank an already-matched candidate and never trigger a recall by themselves. `latestUserTexts` takes only the current user message by default (`working.keyInfo` can explicitly keep a cross-step topic). At most 3 items and ≤800 characters per injection (including source/match segments), at most 2 injections per turn; the block starts with `MEMEX_DATA_NOTICE`, shows source and matched fields/score, and contains only title, id, and a redacted snippet; full content still requires `memex_read(id)`.
- Only active, non-private, non-unverified L2 records with scope `global` or the current `project:<id>` are recalled; no cross-workspace access; no L1 or record writes (only the `recalls` metric is incremented).
- `memex_index({layer:"L2"})` can browse the catalog at any time and returns text with the data notice plus `catalog/total/shown/truncated`; an empty catalog shows a 0-entry message rather than an empty output. `memex_search` uses CJK bigrams, English words, IP/port terms, and trigger weighting; stopwords such as `问题` or single-character queries fall back to substring matching; pure numbers such as dates, versions, and counts no longer consume recall term slots (IP/URL ports and hints such as `端口 8080`/`port: 443` are still kept); `memex_cleanup` reports L2 records without triggers/tags.
- `memex_metrics` includes `自动召回=recalls` (auto-recall count).
- Both features can be disabled independently with `l2CatalogEnabled:false` and `recallEnabled:false`; `recallSkipChild:true` skips sub-agent auto-recall.

### Context reliability (0.3.0)

- **Post-compaction restore**: after a successful `compaction/end` session event, only that session is marked and its "project directory shown" record is cleared; if the session has non-empty `working.key_info`, its next `agent/pre-step` injects one restore notice (with the data notice and "current user request wins" reminder) and clears the mark; if the project still matches, the project context directory is **re-injected in the same step** (`projectContextIndex`, even with `compactionRestore:false`). `key_info` is redacted and clipped to `compactionRestoreMaxChars` (default 600 chars); empty `key_info`, sub-agents, and `compactionRestore:false` skip the restore injection; at most once per successful compaction event (each compaction in the same session gets its own restore; duplicate `seq` events are ignored). This is **single-session short-term context**: it never reads or writes L1/L2/L3 and never crosses sessions. If DSH restarts between the compaction and the next pre-step, the in-memory mark is lost (`working` remains on disk and can be read via `memex_working get`).
- **Pinned session scope**: the first parent pre-step stores the workspace/project in the dedicated `store.sessionScopes[sessionId]` map (`workspacePath`/`projectId`/`pinnedAt`/`updatedAt`), so working's 30-day TTL or max-session pruning cannot drop it; the map keeps the newest 1000 pins by `pinnedAt` (`scopePinMaxSessions`), and legacy working pin fields are read as a fallback. If the current working directory later differs from the pinned project, auto-recall uses only global L2, project context is not injected, the mismatch notice is sent once, `memex_project` and project-scoped writes raise `WORKSPACE_SCOPE_CHANGED`, and global reads/writes keep working; open a new session to switch project memory. Set `scopeGuard:false` to restore the old "follow the current directory" behavior (and refresh the pin). **Boundaries**: explicit `memex_search({scope:"project:<id>"})` and `memex_read(id)` are deliberate read escape hatches and remain available after a directory change; default search still hides project records. Scope resolution currently follows only the local `workingDirectory.get(session)`; DSH remote execution hosts (`workingDirectory.host(session)`) are not yet included.
- **Project context directory**: the first parent pre-step with project L1 rules/L3 SOPs injects one notice of at most `projectContextIndexMaxChars` (default 600 chars) listing L1 rule summaries and L3 SOP titles/triggers/ids without SOP bodies (plus the data notice); private/unverified/archived records are excluded; nothing is injected when the project has no such records, and sub-agents never receive it. A successful compaction clears the shown record so the next pre-step re-injects it (still skipped while `scopeGuard` reports a mismatch, until the session returns to its pinned project). The directory is navigation only — read full content with `memex_read(id)` or search with `memex_search({scope:"project:<id>"})`.
- **Matched snippets**: `memex_search` and auto-recall snippets no longer always take the record opening; they locate the original query or matched term in the body and take a window around the first hit (roughly 2/3 before, 1/3 after), falling back to the opening for title/trigger-only matches. Snippets are secret-redacted, collapsed to one line, and bounded by `searchSnippetChars` (default 240) or `recallSnippetChars`.
- **Local-only gate**: `node scripts/check-local-only.mjs` (also part of `npm test`) **recursively** scans `index.js`, `lib/**`, `mcp/**`, and `scripts/**` (including nested directories) for `fetch`/`WebSocket`/network modules (`undici`/`axios`/`ws`, …)/`process.getBuiltinModule` network builtins/external URLs; runtime must report 0 hits. The browser panel's same-origin `/memex/api` `fetch` in `client.js` is the only allowlisted exception. This gate guards against accidental network use; it is not a security sandbox and does not cover model/LLM service calls made by the host.

### Provenance display and Dreaming consolidation

- **Recall source/match**: each line looks like `- Title（id｜来源: 会话提纯·证据2·sess a1b2/t3｜命中: 触发词GitHub+标题代理·分=12）：snippet`; source and match can be disabled independently with `recallShowSource`/`recallShowWhy`; evidence quotes are absent from prompts by default (`recallEvidenceQuote:false`).
- **Tool output**: `memex_read` returns `source/sourceLabel/evidenceStatus/evidence/triggers/tags/createdAt/updatedAt/editedBy/status/provenance`; `memex_search` returns `matched/fields/byField/source/sourceLabel/evidenceStatus`; evidence quotes are redacted and truncated (`sourceEvidenceChars`).
- **Recall log**: every actual injection writes to `meta.recallLog` (bounded by `recallLogLimit`) with id/score/matched terms/field counts/session/turn/step plus `priorityTerms` (request terms from the current user message + `working.keyInfo`, ≤16) and the `minScore` threshold — never raw context, record content, or evidence quotes; the panel's **Sources** tab shows recent recalls, request terms/threshold, and Dreaming runs.
- **Recall trace (for tuning)**: every recall evaluation that yields at least one candidate with `priorityScore > 0` (actual injections, below-threshold near misses, `no_context`/`no_selection`/`empty_block`, etc.) appends one JSON line to `dataDir/recall-trace.jsonl` with `v/id/ts/sessionId/turn/step/child/outcome/injected`, a `threshold` snapshot (`minScore/maxItems/maxPerTurn/maxChars/contextChars`), `terms` (`user/working/priority`: current user terms, `working.keyInfo` terms, and the combined request terms), `candidates` (`priorityScore/priorityMatched/priorityFields/priorityByField`, `score/matched/fields/byField`, `excluded/selected`), `injectedIds`, `turnInjectedBefore/After`, `truncated`, etc. Zero-overlap steps are not written. It stores only record ids, redacted/clipped request/matched terms (≤48 chars), and scores — never raw prompts, context, record content, or evidence quotes. The file is capped by `recallTraceMaxBytes` (default 10 MiB, rotates to `recall-trace.jsonl.1`); set `recallTraceEnabled:false` to disable. After running for a while, aggregate by `outcome`, `priorityScore`, `minScore`, `priorityByField`, etc. to choose thresholds.
- **Dreaming scope**: only `L2 + global + active + non-private + non-unverified`. In `safe` mode it automatically:
  1. merges exact duplicates by `normalizeContent`: keeps the canonical record, archives duplicates with `mergedInto`/`archivedBy:'dreaming'`, and leaves content/title/source unchanged;
  2. fills `triggers=[]` with 1–3 high-discrimination terms (TF-IDF threshold, disable with `dreamingAutoEnrich`).
  Near-duplicates, conflicts, stale records, and L1 promotion are suggestions only; it never deletes, calls a model, or writes L1/L3/project.
- **Triggers**: idle `dreamingIdleMinutes` after `turn/end` (default 10 min) plus `dreamingCooldownMinutes` cooldown (default 6 h); startup catch-up; manual `memex_dream` (default `dry_run:true`) or panel **Dry run / Run now** buttons; disable everything with `dreamingEnabled:false`.

### Memory formation flow (0.2.3)

1. Write a single explicit marker line in the reply: `事实: ...` (Fact), `规则: ...` (Rule), `决定: ...` (Decision), `注意: ...` (Note), `SOP: ...`, or `结论: ...` (Conclusion).
2. Call `memex_distill`. It only reads explicit marker lines from assistant messages that come after a successful tool result. Each candidate includes:
   - `evidence` (session/turn/step/eventIndex/toolCallId/quote/quoteHash);
   - suggested `triggers` (generic high-discrimination tokens from the content);
   - a commit-ready candidates JSON payload.
3. Review/edit title, triggers, and tags, then call `memex_commit({candidates:[...]})`. Candidates failing evidence/content checks are not written.
4. Ignore the reminder when nothing is reusable; **reminders and dirty hints are prompts only and never write memory automatically**.

## GA memory import and JSON export

### `memex_import`: migrate memory from GenericAgent

If you have used GenericAgent (GA), its `memory/` directory usually contains:

- `global_mem_insight.txt`: L1 index/rules;
- `global_mem.txt`: L2 facts;
- `*_sop.md`: scenario SOPs.

`memex_import` parses these files into Memex candidate records:

- **`dry_run=true` by default**: preview what would be imported without writing anything;
- confirm with `dry_run=false` to actually write;
- lines that look like secrets are skipped automatically, and `.py` tools are not imported;
- L4 raw sessions, scheduler tasks, and goal state are not imported.

Example:

```text
memex_import path="<GA memory directory>" dry_run=true
```

### `memex_export`: JSON backup

`memex_export` writes current active Memex records and the user profile to a JSON file, by default:

```text
<dataDir>/exports/memex-export-<timestamp>.json
```

It is suitable for backup, audit, or migration to another machine. It does not export chat history, only memories owned by Memex.

## Data and privacy

- Memory is stored locally, default `~/.dsh/memex/store.json`.
- No network access and no external memory service.
- Long-term memory `content/title/reason/tags/triggers/evidence` and profile writes are scanned for secrets before writing.
- Secret-scan hits reject long-term memory writes; known secret patterns in `working` are replaced with `[REDACTED]`.
- Long-term memory writes go through versioning, evidence (for distill sources), budgets, and audit; working/reminder settings/exports have their own limits and audit coverage.
- `memex_commit` re-verifies evidence (`eventIndex`/`toolCallId`/`quoteHash`/`quote`) against current session events and checks that candidate content is supported by the referenced message; failures do not increase metrics; unverified candidates are never injected into L1/SOP.
- Assistant raw text is not stored by default; audit entries are redacted before writing and bounded by `auditRetention`.
- Sub-agents cannot write long-term memory by default (tool restrictions + kernel write-path checks).
- `private` records never enter prompt/search/skills; project-scoped L1/SOP records are not injected into the global prompt/skills, but appear in the owning project's first parent-session **project context directory** (titles/triggers/ids and L1 rule summaries only, never SOP bodies).
- Back up at any time with `memex_export`.

## Compatibility and limitations

- The Web panel is only available inside DSH Web sessions; for headless/CLI scenarios use tools or MCP.
- Local JSON single-file storage, not a database; writes use an owner-token file lock, three-way merge, field-level working merge, and conflict errors (`STORE_CONFLICT`/`VERSION_CONFLICT`); alternating cross-process access is supported, high-concurrency simultaneous writes are not recommended.
- `memex_search` is keyword search, not semantic search.
- `memex_distill` is based on explicit markers (`规则:`/`决定:`/`事实:`/`注意:`/`SOP:`/`结论:`), not LLM summarization.
- MCP does not provide `memex_distill` / `memex_commit`; `memex-mcp` shares the local JSON store with the DSH plugin.
- `profileApproval` defaults to `host` and requires host approval support; `arg` only requires `approved=true`, which is not real approval.
- Real parent-agent batch commits, high-concurrency simultaneous writes, and session fork/replay have not been verified end-to-end; 0.3.0 compaction restore, project directory re-injection, project pinning, and directory-change fallback have passed live validation in an isolated real DSH profile and on the enabled desktop profile/host itself (isolated by a temporary test data directory and a test driver plugin) on 2026-12-27.

## Version

Candidate version **0.3.0** (real-DSH live validation passed in an isolated profile and on the enabled desktop profile/host; not yet pushed/published; includes 0.1.1 A1–A9, 0.1.2 B1–B9, 0.1.3 audit fixes, 0.1.4 panel/migration fixes, 0.1.5 per-question reminders, 0.1.6/0.2.0 L2 catalog and automatic recall, 0.2.1 provenance display and Dreaming, 0.2.2 output-schema hotfix, 0.2.3 memory-formation improvements, 0.2.4 fixes for recall match display, recall-log clipping, trigger quality, and Dreaming planning, 0.2.5 on-demand recall gate, 0.2.6 recall diagnostics and related-term logging, and 0.3.0 context reliability):

- Host, Web Client, and MCP components;
- profile/L1 prompt sections and an L3 SOP skill provider;
- 15 DSH memory tools; 13 MCP tools;
- Verifiable evidence (`eventIndex`/`quoteHash`/candidate-content association), approval/source trust model, and sub-agent tool + kernel dual write protection;
- Owner-token lock + three-way merge/conflict detection + atomic writes, batched metrics flush, working state with no raw-assistant capture by default and startup migration;
- private/scope visibility filtering, L1/L2/project budgets, and project lifecycle;
- Full-field secret scanning, audit redaction and retention, reminder-count fixes, and immediate invalidation when a SOP is deleted;
- GA memory import and JSON export, plus the session-header memory panel;
- `memex-mcp` stdio MCP adapter (schema validation and config passthrough);
- L2 catalog section, `memex_index({layer:"L2"})`, enhanced Chinese/term search, and local pre-step auto-recall (catalog/recall inject only titles + summaries + data notice).
- Provenance model and recall log, source/match display, safe Dreaming consolidation with background scheduling, `memex_dream`, and the panel **Sources** tab.
- Distilled candidates carry evidence/triggers plus commit-ready JSON; reminders spell out the marker → distill → commit flow.
- Related terms and threshold stored in `meta.recallLog`; `recall-trace.jsonl` records every candidate-hit recall decision, candidate scores, and near misses for later threshold tuning.
- Matched snippets for search/auto-recall, post-compaction restore (single session, at most once per compaction), pinned session scope with project write protection, first-turn project L1/L3 SOP directory, strengthened `memex-memory` skill discipline, and a local-only runtime network gate.

See [CHANGELOG.md](CHANGELOG.md) for the full history (Chinese).

## Docs and feedback

- Installation and runtime: [INSTALL.md](INSTALL.md) (Chinese)
- Issues: <https://github.com/Wanaki-Ame/dsh-memex/issues>
- Releases: <https://github.com/Wanaki-Ame/dsh-memex/releases>

## License

MIT © 2026 Wanaki-Ame
