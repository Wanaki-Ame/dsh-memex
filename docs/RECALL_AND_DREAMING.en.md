# Automatic recall, search, provenance, and Dreaming

> Back to [README](../README.en.md) · Full configuration in [INSTALL.md](../INSTALL.md) (Chinese) · Verification and benchmarks in [VERIFICATION.en.md](VERIFICATION.en.md)

## L2 catalog

A separate prompt section, `memex-l2-catalog`: lists global, active, non-private, non-unverified L2 titles/triggers/id (never content), default ≤12 entries and ≤400 characters; each entry shows at most the first 3 triggers (write order, most important first); an empty catalog returns an empty string and consumes no tokens; L1 budgets and `l1Chars()` are unaffected. Settings: `l2CatalogEnabled`/`l2CatalogMaxItems`/`l2CatalogMaxChars`/`l2CatalogSectionOrder`/`l2CatalogIncludeId`.

`memex_index({layer:"L2"})` can browse the catalog at any time and returns text with the data notice plus `catalog/total/shown/truncated`; an empty catalog shows a 0-entry message rather than an empty output.

## Automatic recall

- Matches global/current-project L2 locally on every `agent/pre-step`.
- **On-demand gate**: only the **current user message or `working.keyInfo`** matching a candidate at `recallMinScore` triggers a recall; older session events/tool results only rank already-matched candidates and never trigger a recall by themselves.
- `latestUserTexts` takes only the current real user message by default (`source.kind === 'user'`, or a source-less compatibility fixture; runtime-context/skill-catalog/time-context/memex injections are excluded); `working.keyInfo` can explicitly keep a cross-step topic. `extractRecallTerms` takes the same single current user message.
- At most `recallMaxItems=3` items and ≤`recallMaxChars=800` characters per block (including source/match segments), at most `recallMaxPerTurn=2` injections per turn; already-injected ids are excluded within the turn.
- Recalls only active, non-private, non-unverified L2 with scope `global` or the current `project:<id>`; no cross-workspace access; no L1 or record writes (only the `recalls` metric is incremented).
- Blocks carry `MEMEX_DATA_NOTICE`, source and matched fields/score (toggle with `recallShowSource`/`recallShowWhy`), and only title + id + redacted snippet; full content still requires `memex_read(id)`; evidence quotes are absent by default (`recallEvidenceQuote:false`).
- Recall snippets use matched snippets (see [CONTEXT_RELIABILITY.en.md](CONTEXT_RELIABILITY.en.md)); default `recallSnippetChars=100`.
- `memex_metrics` includes `自动召回=recalls`. Disable independently with `l2CatalogEnabled:false` / `recallEnabled:false`; `recallSkipChild:true` skips sub-agent auto-recall.

## Search (`memex_search`)

- Keyword search, not semantic; uses CJK bigrams, English words, IP/port terms, and trigger weighting; stopwords such as `问题` or single-character queries fall back to substring matching.
- Pure numbers such as dates, versions, and counts do not consume recall term slots; IP/URL ports and hints such as `端口 8080`/`port: 443` are still kept.
- Deep body matches return a window around the matched term (roughly 2/3 before, 1/3 after), default `searchSnippetChars=240`; title/trigger-only matches fall back to the opening.
- Default search never returns private records; project records are hidden by default and can be searched explicitly with `memex_search({scope:"project:<id>"})` (still available after a directory change as deliberate evidence access).
- `memex_cleanup` reports L2 records without triggers/tags.

## Provenance display

- Each recall line looks like:
  `- Title（id｜来源: 会话提纯·证据2·sess a1b2/t3｜命中: 触发词GitHub+标题代理·分=12）：snippet`
- `memex_read` returns `source/sourceLabel/evidenceStatus/evidence/triggers/tags/createdAt/updatedAt/editedBy/status/provenance`.
- `memex_search` returns `matched/fields/byField/source/sourceLabel/evidenceStatus`.
- The panel's **Sources** tab shows recent automatic recalls (request terms, threshold, and match details), Dreaming status / dry run / run now / history, and the recall log.

## Recall log and diagnostic trace

### `meta.recallLog` (recent actual recalls)

- Every actual injection writes to `meta.recallLog` (bounded by `recallLogLimit=100`) with `id/score/matched/fields/byField/session/turn/step` plus `priorityTerms` (request terms from the current user message + `working.keyInfo`, ≤16) and the `minScore` threshold.
- Only redacted, clipped terms and record ids are stored — never raw prompts, context, record content, or evidence quotes. Entries merge across stores and can be paged from `/state`.

### `dataDir/recall-trace.jsonl` (for tuning)

- Every recall evaluation that yields at least one candidate with `priorityScore > 0` (actual injections, below-threshold near misses, `no_context`/`no_ranking_terms`/`no_selection`/`empty_block`, etc.) appends one JSON line:
  - `v/id/ts/sessionId/turn/step/child/outcome/injected`
  - threshold snapshot `threshold`: `minScore/maxItems/maxPerTurn/maxChars/contextChars`
  - `terms`: `user/working/priority` (current user terms, `working.keyInfo` terms, combined request terms)
  - `candidates`: `priorityScore/priorityMatched/priorityFields/priorityByField`, `score/matched/fields/byField`, `excluded/selected`
  - `injectedIds`, `turnInjectedBefore/After`, `turnRecallCountBefore/After`, `truncated`, etc.
- Zero-overlap steps are not written; only record ids, redacted/clipped (≤48 chars) request/matched terms, and scores are stored — never raw prompts, context, record content, or evidence quotes.
- File size is capped at 10 MiB by default (`recallTraceMaxBytes=10485760`), rotating to `recall-trace.jsonl.1`; set `recallTraceEnabled:false` to disable.
- After running for a while, aggregate by `outcome`, `priorityScore`, `minScore`, `priorityByField`, etc. to choose thresholds.

### Threshold update (0.3.1)

- **Data**: 67 records in `recall-trace.jsonl` from 2026-12-27 16:00 to 2026-12-28 19:35 (`injected` 9, `below_threshold` 7, `no_selection` 51); all snapshots had `minScore=3`, `maxItems=3`, `maxPerTurn=2`, `maxChars=600`, `contextChars=2000`.
- **Score distribution**: below-threshold near misses scored 1–2. Among selected hits, the generic term “测试” (user messages “测试” or “不是测试脚本不上传的吗”) scored only 7–13 (A1 memory 7, LoCoMo memory 13); confirmed relevant hits scored at least 16 (“locomo 复跑” 16; “/compact …” 19/22; “recall-trace…” 41/45/51/95). No samples scored 3–5 or 14–15.
- **Change**: default `recallMinScore` changed from 3 to **14** (both `lib/config.js` DEFAULTS and `index.js` Config schema); `recallMaxItems`/`recallMaxPerTurn`/`recallMaxChars`/`recallContextChars` unchanged.
- **Replay on recorded trace**: injection events 9→**4**, injected items 13→**7**; all five removed events were generic “测试” false hits; the four relevant events (`/compact`, `locomo 复跑`, `recall-trace` query) remain.
- **Trade-offs and limits**: only 3 sessions and 5 distinct user requests, including test/long-loop sessions. A single technical term such as “schema” (13) no longer triggers auto-recall by itself, while strong terms such as `MemoraX`/`LoCoMo`/`dsh-memex` still score 14–16. Keep collecting trace and revisit; override the default with `recallMinScore`.

## Dreaming consolidation

- **Scope**: only `L2 + global + active + non-private + non-unverified`. In `safe` mode it automatically:
  1. merges exact duplicates by `normalizeContent`: keeps the canonical record, archives duplicates with `mergedInto`/`archivedBy:'dreaming'`, and leaves content/title/source unchanged;
  2. fills `triggers=[]` with 1–3 high-discrimination terms (TF-IDF threshold, disable with `dreamingAutoEnrich`).
- Near-duplicates, conflicts, stale records, and L1 promotion are suggestions only; it never deletes, calls a model, or writes L1/L3/project. `buildDreamPlan` is a read-only plan; `applyDreamPlan`/`runDreaming` write; `expectedVersion` mismatches skip conflicting items.
- **Triggers**: idle `dreamingIdleMinutes` after `turn/end` (default 10 min) plus `dreamingCooldownMinutes` cooldown (default 6 h); startup catch-up; manual `memex_dream` (default `dry_run:true`) or panel **Dry run / Run now** buttons; disable everything with `dreamingEnabled:false`.
- Runs write `meta.dreamLog` (default `dreamLogLimit=20`), `lastDreamAt`, `lastDreamIndexVersion`, and audit entries; see the panel's **Sources** tab for history.

## Related settings

See [INSTALL.md](../INSTALL.md#4-配置) for the full configuration table (Chinese); common settings:

| Key | Default | Description |
|---|---|---|
| `l2CatalogEnabled` | `true` | Inject the L2 catalog into the prompt |
| `recallEnabled` | `true` | Enable automatic recall at pre-step |
| `recallMaxItems` | `3` | Max items per recall |
| `recallMaxChars` | `800` | Character budget per recall block |
| `recallSnippetChars` | `100` | Max characters per recall snippet |
| `recallMinScore` | `14` | Recall score threshold (default 14 since 0.3.1) |
| `recallContextChars` | `2000` | Max characters of recent context used for recall |
| `recallMaxPerTurn` | `2` | Max injections per user question |
| `recallLogEnabled` / `recallLogLimit` | `true` / `100` | Recall log switch / limit |
| `recallTraceEnabled` / `recallTraceMaxBytes` | `true` / `10485760` | Diagnostic trace switch / size limit |
| `searchSnippetChars` | `240` | Max characters per `memex_search` snippet |

> Note: older context participates in ranking and match explanations (`recallContextChars`), but cannot trigger a recall by itself; `recallMinScore` applies to the current-request gate.
