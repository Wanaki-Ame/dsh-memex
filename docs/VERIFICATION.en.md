# Verification, benchmarks, and compatibility limits (0.3.0, including the 0.3.2 compatibility update)

> Back to [README](../README.en.md) · 0.3.0 behavior details in [CONTEXT_RELIABILITY.en.md](CONTEXT_RELIABILITY.en.md) · Recall/sources/Dreaming in [RECALL_AND_DREAMING.en.md](RECALL_AND_DREAMING.en.md)

## 1. Isolated tests and runtime checks

- Local development environment (test scripts are not distributed with the repository/package) runs `node test/run-tests.mjs`: **31/31** test files pass (about 4.3 s), covering `recall`, `recall-trace`, `snippet`, `reliability`, `local-only`, `index-integration`, and more; tests use isolated temporary `dataDir`s and never touch the production `~/.dsh/memex/store.json`.
- `npm run check`: `Memex runtime OK: dsh-memex@0.3.2, Node 22.19.0, DSH >=0.3.0-rc.2 <0.4.0-0 || ^0.4.0-rc.1`; checks required runtime files, `cordis.patch.yml`, and peer dependencies.
- `node scripts/check-local-only.mjs`: recursively scans 22 runtime files (`index.js`, `lib/**`, `mcp/**`, `scripts/**`) with **0 network references**; the panel's same-origin `/memex/api` request in `client.js` is the only allowlist exception.
- **CI** (`.github/workflows/ci.yml`) runs `verify-runtime` and `check-local-only`; it does not depend on undistributed test scripts, so public CI still passes independently.
- **0.3.1 threshold update**: based on 67 `recall-trace.jsonl` records, the default `recallMinScore` changed from 3 to 14 (see [RECALL_AND_DREAMING.en.md](RECALL_AND_DREAMING.en.md)); local tests and `verify-runtime` were re-run.
- **0.3.2 DSH 0.4 compatibility update**: `engines.dsh` and the host peer ranges expand to `>=0.3.0-rc.2 <0.4.0-0 || ^0.4.0-rc.1`, retaining 0.3.x and supporting 0.4.0-rc.1; runtime logic is unchanged. `verify-runtime`, `check-local-only`, and all 31 isolated test files pass again.
- New coverage: A1 compaction restore (successful/failed compaction, duplicate seq, once per compaction, empty keyInfo, sub-agents, disabled setting, project directory re-injection); A2 scope pinning (first pin, persistence, mismatch rejection, returning to project, pin surviving working pruning, `scopeGuard:false`); A3 matched snippets (CJK/English/metadata-only/secrets/length/recall block); A4 project directory (filters, budget, no bodies, first parent pre-step only, re-injection after compaction); A5 skill document; A6 local-only positive and negative samples; real-entry integration tests and real DSH event shape (`event.data`).

## 2. Real DSH live validation

- **Isolated profile live (2026-12-27 19:40–19:58)**: temporary `DSH_HOME` + temporary profile + separate Web host; two real `/compact` runs succeeded, and the next pre-step injected both the compaction restore notice (`working.key_info`) and the project context directory (no SOP bodies); after `workingDirectory.set` to wsB, only global L2 was recalled and `memex_project` raised `WORKSPACE_SCOPE_CHANGED`; returning to wsA restored the project directory and global+project recall.
- **Desktop host live (2026-12-27 20:54)**: on the enabled real desktop profile/host, 14 checks passed with a temporary `dataDir` and test driver session: `compactionSuccess`, `restoreNoticeAfterCompaction`, `projectDirectoryAfterCompaction`, `restoreAndProjectSamePreStep`, `projectDirectoryNeverContainsSopBody`, `workspaceRootChangeToWsB`, `scopeMismatchNoticeAfterWsB`, `relatedRecallAfterWsB`, `relatedRecallHasGlobal`, `relatedRecallExcludesProject`, `workspaceScopeChangedToolError`, `returnedWorkspaceRootToWsA`, `workingKeyInfoPersisted`, `sessionScopePinned`. After testing, the helper, profile patch, and production `dataDir` were restored.
- **DSH 0.4.0-rc.1 desktop profile live (2026-12-29)**: after reloading `dsh-memex@0.3.2` in the running desktop profile, `list_plugins` reported `include:memex` as `active`; `memex_status` returned the current store state normally, the `memex-memory` skill appeared in the available skills catalog, and the automatic recall block resumed injection. This 0.4 run covered loading, a tool call, and recall injection; it did not re-run the full compaction/directory-switch chain (the latest complete live results for that chain remain the 0.3.0 run on 2026-12-27).
- The isolated live run found and fixed `54f5b83`: real DSH `user/message` events place the message directly in `event.data` and put injected context after the user prompt; the old `latestUserTexts` read injected text or missed the message, so on-demand recall did not fire. After the fix, 31/31 tests pass.

## 3. LoCoMo full retrieval benchmark (n=1,976)

- Dataset: full LoCoMo 10 conversations; per mode, 1,986 QA items with 10 skipped (4 empty evidence, 6 unparseable evidence) → **1,976** items per mode; plain/auto/idf use the same questions; local research data only, not distributed with the plugin.
- Final 0.3.0 vs 0.2.6: `autoIds`, `searchTop` (session and score), autoHit/rank, and searchHit/rank are **identical per question**; all aggregate metrics are identical. 0.3.0 changes neither ranking nor the capability boundary.

| Mode | auto hit@3 | search hit@10 |
|---|---:|---:|
| plain | 0.6275 | 0.8451 |
| auto | 0.6093 | 0.8462 |
| idf | 0.6387 | 0.8512 |

- **Matched snippet (A3) benefit**: actual query-term coverage for search top-10 and the first evidence hit rises from 0.9978 / 0.9968 to **1.0000 / 1.0000**; average search snippet length drops from 252.00 to **240.00** characters (single-line, no `\n[truncated]` suffix); coverage under the old "first 240 characters" measure is unchanged (0.9977 / 0.9962), so the gain comes from the matched window rather than ranking changes.
- **Weak spots unchanged**: lexical retrieval remains weak on open-domain (0.3820) and multi-hop (0.5107) questions; 0.3.0 does not add semantic retrieval.
- The earlier auto hit@3 +0.1–0.3pp gain on `97f75a4` came from shorter snippets fitting a third record in some questions (plain 6 / auto 35 / idf 10 questions; new hits 2/6/2; rank regressions 0); after F5 fixed the snippet window to roughly 2/3 before and 1/3 after with a 240-character cap, the side effect disappeared. **Do not cite the old gain numbers.**

## 4. Compatibility and limitations

- The Web panel is only available inside DSH Web sessions; for headless/CLI scenarios use tools or MCP.
- Local JSON single-file storage, not a database; writes use an owner-token file lock, three-way merge, field-level working merge, and conflict errors (`STORE_CONFLICT`/`VERSION_CONFLICT`); alternating cross-process access is supported, high-concurrency simultaneous writes are not recommended.
- `memex_search` is keyword search, not semantic search; open-domain and multi-hop questions remain weak spots.
- `memex_distill` is based on explicit markers (`规则:`/`决定:`/`事实:`/`注意:`/`SOP:`/`结论:`), not LLM summarization.
- MCP does not provide `memex_distill` / `memex_commit`; `memex-mcp` shares the local JSON store with the DSH plugin.
- `profileApproval` defaults to `host` and requires host approval support; `arg` only requires `approved=true`, which is not real approval.
- Real parent-agent batch commits, high-concurrency simultaneous writes, and session fork/replay have not been verified end-to-end.
- **0.3.0 boundaries**:
  - The pending compaction-restore mark is held in process memory; a DSH restart between compaction and the next pre-step loses it (`working` remains on disk and can be read with `memex_working get`); `compaction/prune` does not trigger a restore (see [CONTEXT_RELIABILITY.en.md](CONTEXT_RELIABILITY.en.md)).
  - Scope resolution follows only the local `workingDirectory.get(session)`; DSH remote execution host cwd is not yet covered (open a new session or set `scopeGuard:false`); explicit `memex_search({scope:"project:<id>"})` / `memex_read(id)` remain available as deliberate evidence access after a directory change (see [CONTEXT_RELIABILITY.en.md](CONTEXT_RELIABILITY.en.md)).
  - The project context directory contains navigation only (titles/triggers/ids and L1 rule summaries), never SOP bodies; full SOPs require `memex_read(id)` or explicit project-scope search; it is shown once per session, and later additions/changes do not refresh the shown version.
  - `check-local-only.mjs` is a regression gate against accidental network calls, not a security sandbox, and does not cover model/LLM service calls made by the host.
  - Repo Memory is not part of 0.3.0 (a 0.4.0 candidate, pending a pilot).

## 5. Test and environment notes

- Test environment: Windows · Node `v22.19.0` (isolated tests) and DSH's bundled Node `24.22.3` (desktop profile); DSH baseline `0.3.0-rc.2`, with the compatibility update verified on `0.4.0-rc.1`.
- Isolated live and desktop live runs used temporary test `dataDir`s / driver sessions and did not write production memory; test artifacts were cleaned up.
- Benchmarks used isolated temporary `dataDir`s removed after each sample; raw LoCoMo data and internal test records are not distributed in the plugin package.
