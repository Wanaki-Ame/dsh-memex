# Context reliability (0.3.0)

> Back to [README](../README.en.md) · Full configuration in [INSTALL.md](../INSTALL.md) (Chinese) · Verification and benchmarks in [VERIFICATION.en.md](VERIFICATION.en.md)

The six 0.3.0 enhancements (A1–A6) focus on context reliability: restore task constraints after compaction, pin the session's project scope, make project L1/SOPs visible, make deep body matches readable, strengthen skill discipline, and keep runtime network-free with a local-only gate. 0.3.0 also fixes on-demand recall for real DSH message shapes.

## Post-compaction restore (A1)

- Listens to `session/event` `compaction/end`; only a successful compaction (object event data with `error === undefined`) marks the **parent session** and clears its "project directory shown" record.
- At the next `agent/pre-step`, if the session has non-empty `working.key_info`, one restore notice is injected (with the data notice and a "current user request wins" reminder), then the mark is cleared; if the project still matches, the project context directory is **re-injected in the same step** (`projectContextIndex`, even with `compactionRestore:false`).
- `key_info` is passed through `redactSecrets` and clipped to `compactionRestoreMaxChars` (default 600 chars); empty `key_info`, sub-agents, and `compactionRestore:false` skip the restore notice.
- At most once per successful compaction event; multiple compactions in the same session each get a restore; duplicate `seq` events are ignored; `compaction/prune` (model-free pruning without a summary) does not trigger a restore.
- This is **single-session short-term context**: it never reads or writes L1/L2/L3, never crosses sessions, and does not change persisted `working` content.
- **Boundary**: the pending restore mark lives in process memory; a DSH restart after compaction and before the next pre-step loses it (`working` remains on disk and can be read with `memex_working get`).

## Pinned session scope (A2)

- On the first parent pre-step, the workspace/project is stored in the dedicated `store.sessionScopes[sessionId]` map (`workspacePath`/`projectId`/`pinnedAt`/`updatedAt`), so working's 30-day TTL or max-session pruning cannot drop it; the map keeps the newest 1000 pins by `pinnedAt` (`scopePinMaxSessions`), evicting the oldest. Legacy working pin fields are read as a fallback.
- When the current working directory differs from the pinned project: auto-recall uses only global L2, project context is not injected, a mismatch notice is sent once; `memex_project` and project-scope writes raise `WORKSPACE_SCOPE_CHANGED`; global reads/writes keep working. Open a new session to switch project memory.
- `scopeGuard:false` restores the old "follow the current directory" behavior (and refreshes the pin).
- **Boundaries**:
  - Explicit `memex_search({scope:"project:<id>"})` and `memex_read(id)` are deliberate evidence access and remain available after a directory change; default search still hides project records.
  - Scope resolution currently follows only the local `workingDirectory.get(session)`; DSH remote execution hosts (`workingDirectory.host(session)`) are not yet included; remote-host scenarios need a new session or `scopeGuard:false`.

## Project context directory (A4)

- On the first parent pre-step with project L1 rules / L3 SOPs, one notice of at most `projectContextIndexMaxChars` (default 600 chars) lists project L1 rule summaries plus L3 SOP titles/triggers/ids with the data notice and **no SOP bodies**.
- private/unverified/archived records are excluded; nothing is injected without project records; sub-agents never receive it.
- A successful compaction clears the shown record so the next pre-step re-injects it (still skipped while `scopeGuard` reports a mismatch, until the session returns to its pinned project); the project directory is shown once per session, and later record additions/changes do not refresh the shown version — a new session regenerates it.
- The directory is navigation only: read full content via `memex_read(id)` or search with `memex_search({scope:"project:<id>"})`.

## Matched snippets (A3)

- `memex_search` and auto-recall snippets no longer always take the record opening: they locate the original query or matched term in the body and take a window around the first hit (roughly 2/3 before, 1/3 after), falling back to the opening for title/trigger-only matches.
- Snippets are secret-redacted, collapsed to one line, and bounded by `searchSnippetChars` (default 240) or `recallSnippetChars` (default 100).
- Only display text changes; search/recall ranking is unaffected.

## Skill discipline (A5)

- The `memex-memory` skill states the instruction precedence chain (system/developer > AGENTS.md > current user > stored memory), live-code/test verification, on-demand search, save/update/forget rules, and how to use compaction restore and the project context directory; avoid over-searching, persisting one-off instructions, or copying stale memory.
- See [skills/memex-memory.md](../skills/memex-memory.md).

## Local-only gate (A6)

- `node scripts/check-local-only.mjs` (also part of `npm test`) **recursively** scans `index.js`, `lib/**`, `mcp/**`, and `scripts/**` (including nested directories) for `fetch`/`WebSocket`/network modules (`undici`/`axios`/`ws`, …)/`process.getBuiltinModule` network builtins/external URLs; runtime must report 0 hits.
- The browser panel's same-origin `/memex/api` `fetch` in `client.js` is the only allowlisted exception.
- **Boundary**: this is a regression gate against accidental network calls, not a security sandbox, and it does not cover model/LLM service calls made by the host.

## Real user message recognition fix

Real DSH `user/message` events put the message directly in `event.data`, and injected messages such as `runtime-context`, `skill-catalog`, `time-context`, and `memex` are also user-role messages placed after the user prompt. The old implementation either mistook those injected texts for the "current user message" or could not read `event.data.message`, so the on-demand recall gate did not fire. 0.3.0 fixes this:

- `latestUserTexts` / `buildRecallContext` treat only real user messages (`source.kind === 'user'`, or source-less compatibility fixtures) as the user request, excluding DSH-injected user-role messages.
- `eventMessage()` supports both real `event.data` and the test fixture shape `event.data.message`.

## Related settings

| Key | Default | Description |
|---|---|---|
| `compactionRestore` | `true` | Restore the current session's `working.key_info` once at the next pre-step after a successful compaction |
| `compactionRestoreMaxChars` | `600` | Max characters of `key_info` injected by the compaction restore |
| `scopeGuard` | `true` | Pin the first workspace/project seen in a session; pause project memory and reject project writes after a directory change |
| `scopePinMaxSessions` | `1000` | Max session scope pins kept (independent of working TTL; oldest by `pinnedAt` evicted first) |
| `projectContextIndex` | `true` | Inject a directory of the current project's L1 rules / L3 SOPs on the first parent pre-step (no SOP bodies) |
| `projectContextIndexMaxChars` | `600` | Character budget of the project context directory |
| `searchSnippetChars` | `240` | Max characters per `memex_search` snippet; shows a window around a deep body match |
| `recallSnippetChars` | `100` | Max characters per recall snippet |

See [INSTALL.md](../INSTALL.md) for the full configuration table (Chinese). See [VERIFICATION.en.md](VERIFICATION.en.md) for verification and benchmarks.
