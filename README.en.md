# Memex

[简体中文](README.md) | **English**

> A long-term memory and self-evolution plugin for DeepSeek Harness

**Current version: v0.3.2** · Compatible with DSH `>=0.3.0-rc.2 <0.4.0-0 || ^0.4.0-rc.1` · MIT License

Memex keeps DSH agents from starting from zero. It distills genuinely reusable experience from a task, persists it as long-term memory when verifiable evidence supports it, and brings it back in later sessions. It is not a chat transcript: it is a layered memory system with budgets and auditing.

> **0.3.0 theme: context reliability.** Adds post-compaction restore, pinned session scope, a project L1/SOP directory, matched snippets, skill discipline, and a local-only gate, and fixes on-demand recall for real DSH message shapes. It has passed 31 isolated test files, isolated real-DSH live validation, and live validation on the desktop host.

> **0.3.1 threshold update:** based on 0.3.0's `recall-trace.jsonl` (67 records), the default `recallMinScore` changed from 3 to **14**, filtering generic-word false recalls (such as “测试”) while keeping relevant ones; see [CHANGELOG.md](CHANGELOG.md) and [docs/RECALL_AND_DREAMING.en.md](docs/RECALL_AND_DREAMING.en.md).

> **0.3.2 compatibility update:** supports DSH 0.4.0-rc.1 while retaining DSH 0.3.x support. Memory recall, writes, and runtime behavior are unchanged. See [CHANGELOG.md](CHANGELOG.md).

## Why Memex

DSH session logs remember one conversation, but experience across sessions needs curation. Memex handles that:

- **Remember what matters**: rules, facts, SOPs, tool usage, and project conventions.
- **Forget what should be forgotten**: one-off events, temporary paths, model guesses, and secrets.
- **Keep memory reusable**: a resident L1 index plus on-demand L2/L3, without filling the context window.
- **Make writes auditable**: long-term memory carries source, version, and audit entries; candidates that fail evidence verification are not injected into L1/SOP.
- **Let agents evolve**: extract candidates from real tool results, review them, and write them back to memory.

## What's new in 0.3.0

| Capability | Problem solved | Current behavior |
|---|---|---|
| **Post-compaction restore** | Long sessions lose task constraints after automatic compaction | After a successful `compaction/end`, the next pre-step restores the current session's `working.key_info` once (redacted, default ≤600 chars) and re-injects the project L1/SOP directory |
| **Pinned session scope** | Mid-session directory changes mix project memory; working TTL expiry loses the project binding | The first parent pre-step pins the workspace/project in the dedicated `sessionScopes` map (newest 1000, independent of working); after a directory change, only global L2 is recalled, project context pauses, and project writes raise `WORKSPACE_SCOPE_CHANGED` |
| **Project context directory** | Project L1/SOP records are not in the global prompt/skills | The first parent pre-step injects project L1 rule summaries plus L3 SOP titles/triggers/ids (no bodies, default ≤600 chars); re-injected after compaction; sub-agents excluded |
| **Matched snippets** | Deep body matches in long documents show only the opening | `memex_search` and auto-recall snippets center on the matched term (roughly 2/3 before, 1/3 after); defaults `searchSnippetChars=240`, `recallSnippetChars=100` |
| **Skill discipline** | Over-searching, copying stale memory, persisting one-off instructions | The `memex-memory` skill states the instruction precedence chain, live-code/test verification, on-demand search, and save/update/forget rules |
| **Local-only gate** | Prevent accidental runtime network dependencies | `check-local-only.mjs` recursively scans 22 runtime files (0 hits); the panel's same-origin API in `client.js` is the only allowlisted exception |

> 0.3.0 also fixes on-demand recall for real DSH shapes: only real user messages (`source.kind === 'user'`) count as the user request, excluding DSH-injected runtime-context/skill-catalog/time-context/memex user-role messages; `eventMessage()` supports both real `event.data` and test fixtures. See [docs/CONTEXT_RELIABILITY.en.md](docs/CONTEXT_RELIABILITY.en.md) for full behavior and boundaries.

## Core capabilities

- **Complete local memory stack**: local JSON storage with no external memory service/network; writes use file locking, three-way merge, versions, budgets, and auditing.
- **Profile + L1 hot memory**: the user profile and core rules are injected as prompt sections in every session.
- **L2/L3 tiers**: facts and documents are retrieved on demand; SOPs appear dynamically as DSH skills; tool references point to registered DSH tools.
- **15 memory tools**: status, index, read, search, write, distill, working memory, project memory, cleanup, metrics, Dreaming, import, and export.
- **On-demand automatic recall**: injects only when the current user message or `working.keyInfo` matches a candidate at the threshold; older context only ranks already-matched candidates; blocks carry provenance/match details, with a recall log and `recall-trace.jsonl` diagnostics.
- **Evidence and guards**: verifies session events, quoteHash, and candidate-content association; unverified records never enter L1/SOP; secret scanning, optimistic versions, and sub-agent tool + kernel dual write protection.
- **Memory formation and Dreaming**: explicit markers → `memex_distill` → `memex_commit`; deterministic local Dreaming merges exact duplicates, enriches empty triggers, and only suggests the rest.
- **Observability and migration**: provenance display, recall log/diagnostics, visual panel, GenericAgent memory import, JSON export, and a `memex-mcp` stdio MCP adapter.

## Memory layers

| Layer | Content | When visible |
|---|---|---|
| `profile` | User identity, preferences, long-term collaboration conventions | `memex-profile` prompt section in every session |
| `L1` | Short rules, pointers | `memex-index` prompt section in every session |
| `L2` | Environment facts, decisions, long documents | On demand via `memex_read` / `memex_search`; automatic recall when matched |
| `L3` | Scenario SOPs (skills), tool references (`tool_ref`) | On demand as skills/tools; project SOPs appear in the project context directory (no bodies) |
| `L4` | Session history | Stored in the DSH session log; Memex does not copy full L4 and does not store raw assistant text by default |
| `working` | Current task constraints, progress, summary | Short-lived session state; default per-field limit ≤2000 chars, max 50 sessions, 30-day TTL; may restore `key_info` once after compaction |
| Session scope pin | Workspace/project pinned on first use (internal `store.sessionScopes`) | Independent of working TTL/capacity; keeps the newest 1000 pins (`scopePinMaxSessions`) |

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

- DSH `>=0.3.0-rc.2 <0.4.0-0 || ^0.4.0-rc.1` (tested with `0.3.0-rc.2` and `0.4.0-rc.1`)
- Node.js `>=22.19.0` (provided by the DSH runtime)
- No external memory service or network required

### Installation

1. Get the install directory: download and extract a release from [Releases](https://github.com/Wanaki-Ame/dsh-memex/releases), or build from source as described in [INSTALL.md](INSTALL.md) (`npm run pack:local`).
2. In DSH, open **Plugins → Add plugin** and select the extracted directory.
3. Confirm the `memex` plugin row is enabled.
4. Start a new session and call `memex_status`, `memex_metrics` to verify.

> If other memory plugins are enabled, disable them first so two memory systems do not inject at the same time. See [INSTALL.md](INSTALL.md) for installation, configuration, data directory, panel, and MCP details (Chinese).

### Verification (optional)

```bash
npm run check     # runtime/dependency checks
node scripts/check-local-only.mjs   # recursive runtime network scan (0 hits)
```

> Test scripts are not distributed with the repository or package; maintainers run the 31 isolated test files locally.

## Tools

| Category | Tool | Purpose |
|---|---|---|
| Status | `memex_status` | Storage, budgets, record counts, and recent audits |
| Status | `memex_metrics` | Usage counters for reads, searches, writes, distillation, recall, Dreaming, etc. |
| Index | `memex_index` | L1 index; `layer:"L2"` shows the L2 catalog (titles/triggers/ids, no content) |
| Read | `memex_read` | Read a record by id with offset/limit |
| Search | `memex_search` | Keyword search (lexical, not semantic); deep body matches return a window around the match |
| Write | `memex_patch` | Create/update L1/L2/L3/project records with guards |
| Write | `memex_profile` | Read/update the user profile (user request or approval) |
| Distill | `memex_distill` | Extract candidates from recent session events (read-only) |
| Distill | `memex_commit` | Commit distilled candidates in a batch |
| Consolidate | `memex_dream` | Local consolidation of global L2 (duplicates, triggers, suggestions); preview by default |
| Working | `memex_working` | Read/update short-term state for the current session |
| Project | `memex_project` | Read/set/clear project memory for the current workspace |
| Maintenance | `memex_cleanup` | Find duplicates, stale records, and ghost tool references (no auto-deletion) |
| Migration | `memex_import` | Preview/import GenericAgent memory files |
| Backup | `memex_export` | Export current records and the user profile as JSON |

## Memory formation and skill discipline

1. Write a single explicit marker line in the reply: `事实:` (Fact), `规则:` (Rule), `决定:` (Decision), `注意:` (Note), `SOP:`, or `结论:` (Conclusion).
2. Call `memex_distill`. It only reads explicit marker lines from assistant messages that come after a successful tool result, and returns candidates with `evidence`, suggested `triggers`, and a commit-ready candidates JSON payload.
3. Review/edit title, triggers, and tags, then call `memex_commit({candidates:[...]})`. Candidates failing evidence/content checks are not written.
4. Ignore the reminder when nothing is reusable; **reminders and dirty hints are prompts only and never write memory automatically**.

The `memex-memory` skill states: system/developer > AGENTS.md > current user request > stored memory; verify memory with live code/tests; search on demand; save only reusable, verifiable facts/SOPs; never persist one-off instructions, and update or forget stale memory. See [skills/memex-memory.md](skills/memex-memory.md).

## Common settings

See [INSTALL.md §4](INSTALL.md#4-配置) for the full grouped configuration table, reminder YAML, Dreaming, and state pagination (Chinese). Common settings:

| Key | Default | Description |
|---|---|---|
| `dataDir` | `~/.dsh/memex` | Local JSON storage directory |
| `profileMaxChars` / `l1MaxChars` | `1500` / `3000` | Profile / L1 index budgets (L1 hard limit 5000) |
| `recallEnabled` / `recallMinScore` | `true` / `14` | Auto-recall switch / score threshold (default 14 since 0.3.1) |
| `recallMaxItems` / `recallMaxChars` | `3` / `800` | Max recall items / block character budget |
| `compactionRestore` / `compactionRestoreMaxChars` | `true` / `600` | Post-compaction restore switch / `key_info` cap |
| `scopeGuard` / `scopePinMaxSessions` | `true` / `1000` | Session scope pin switch / max pins kept |
| `projectContextIndex` / `projectContextIndexMaxChars` | `true` / `600` | Project L1/SOP directory switch / character budget |
| `recallLogEnabled` / `recallTraceEnabled` | `true` / `true` | Recent recall log / diagnostic trace switches |
| `dreamingEnabled` / `dreamingMode` | `true` / `safe` | Dreaming switch / mode |
| `searchSnippetChars` | `240` | Max characters per `memex_search` snippet |

## Verification and benchmark summary

- **Isolated tests**: 31/31 test files pass in the local development environment (test scripts are not distributed with the repository/package); `npm run check` passes; the local-only gate scans 22 runtime files with 0 hits.
- **Real DSH live**: passed in an isolated profile and on the desktop host (14/14 checks: real `/compact` restores `key_info` and re-injects the project directory; after a directory change only global L2 is recalled and `memex_project` raises `WORKSPACE_SCOPE_CHANGED`; returning restores project memory).
- **LoCoMo full (n=1,976 per mode)**: final 0.3.0 and 0.2.6 are per-question identical for retrieval/auto-recall (auto hit@3 `0.6275/0.6093/0.6387`, search hit@10 `0.8451/0.8462/0.8512`); matched snippets raise actual query-term coverage to `1.0000` and lower average snippet length from 252 to `240.00` characters.
- See [docs/VERIFICATION.en.md](docs/VERIFICATION.en.md) for full numbers, weak spots, and 0.3.0 boundaries.

## Documentation map

| Document | Contents |
|---|---|
| [INSTALL.md](INSTALL.md) | Installation, requirements, full configuration tables, reminder YAML, data/backup/GA import-export, visual panel, MCP adapter, FAQ, known limitations (Chinese) |
| [docs/CONTEXT_RELIABILITY.en.md](docs/CONTEXT_RELIABILITY.en.md) | 0.3.0 compaction restore, scope pinning, project directory, matched snippets, skill discipline, local-only gate, and boundaries |
| [docs/RECALL_AND_DREAMING.en.md](docs/RECALL_AND_DREAMING.en.md) | L2 catalog, on-demand recall, search/snippets, provenance, recall log and diagnostic trace, Dreaming |
| [docs/VERIFICATION.en.md](docs/VERIFICATION.en.md) | Isolated tests, real DSH live, full LoCoMo benchmark, compatibility and limitations |
| [CHANGELOG.md](CHANGELOG.md) | Full change history (Chinese) |
| [skills/memex-memory.md](skills/memex-memory.md) | L0 memory discipline skill |

## Version

Current version **0.3.2**. 0.3.2 extends DSH compatibility to 0.4.0-rc.1 while retaining 0.3.x support. 0.3.1 changes the default `recallMinScore` from 3 to 14 based on 0.3.0's recall diagnostics; compared with 0.2.6, 0.3.0 focuses on context reliability (A1–A6) and fixes on-demand recall for real DSH user message shapes; 0.2.x already provides the L2 catalog, on-demand automatic recall, provenance/recall log and diagnostic trace, Dreaming consolidation, evidence/guards, the memory panel, reminders, MCP, and GA import/export. See [CHANGELOG.md](CHANGELOG.md) for earlier history (Chinese).

## Docs and feedback

- Installation and runtime: [INSTALL.md](INSTALL.md) (Chinese)
- Changelog: [CHANGELOG.md](CHANGELOG.md)
- Issues: <https://github.com/Wanaki-Ame/dsh-memex/issues>
- Releases: <https://github.com/Wanaki-Ame/dsh-memex/releases>

## License

MIT © 2026 Wanaki-Ame
