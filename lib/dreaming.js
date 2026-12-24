import crypto from 'node:crypto'
import { redactSecrets } from './util.js'
import { extractTerms, triggerCandidates } from './recall.js'

const DAY_MS = 24 * 60 * 60 * 1000
const MAX_SUGGESTIONS = 50

export function normalizeContent(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\s.,;:!?，。；：！？、]+$/u, '')
}

export function normalizeTitle(text) {
  return normalizeContent(text)
}

function trimText(value, max = 160) {
  const text = redactSecrets(String(value ?? '')).replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, Math.max(0, max - 1))}…` : text
}

export function isDreamEligible(record) {
  return Boolean(record)
    && record.layer === 'L2'
    && (record.scope ?? 'global') === 'global'
    && (record.status ?? 'active') === 'active'
    && (record.sensitivity ?? 'normal') !== 'private'
    && record.evidenceStatus !== 'unverified'
    && (record.evidenceStatus ?? 'not_required') !== 'unverified'
}

function evidenceKey(item) {
  return [
    item?.sessionId ?? '', item?.turn ?? '', item?.step ?? '', item?.eventIndex ?? '',
    item?.toolCallId ?? '', item?.quoteHash ?? '', item?.quote ?? '',
  ].join('|')
}

function uniqueList(values) {
  const out = []
  const seen = new Set()
  for (const value of values ?? []) {
    const key = typeof value === 'string' ? value.trim() : JSON.stringify(value)
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push(value)
  }
  return out
}

function mergeEvidence(base, extra) {
  const out = []
  const seen = new Set()
  for (const item of [...(base ?? []), ...(extra ?? [])]) {
    const key = evidenceKey(item)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(item)
  }
  return out
}

function termSet(text) {
  return new Set(extractTerms(text, { maxTerms: 80 }))
}

function jaccard(a, b) {
  if (a.size === 0 && b.size === 0) return 1
  if (a.size === 0 || b.size === 0) return 0
  let overlap = 0
  for (const term of a) if (b.has(term)) overlap += 1
  return overlap / (a.size + b.size - overlap)
}

function occurrences(text, term) {
  if (!text || !term) return 0
  let count = 0
  let at = 0
  while (true) {
    const found = text.indexOf(term, at)
    if (found < 0) break
    count += 1
    at = found + term.length
  }
  return count
}

export function extractIdfTriggers(records, record, { max = 3, maxDfRatio = 0.3 } = {}) {
  if (!record?.content) return []
  const pool = (Array.isArray(records) ? records : []).filter(isDreamEligible)
  const others = pool.filter(item => item.id !== record.id)
  const title = normalizeTitle(record.title)
  const candidates = triggerCandidates(record.content).filter(term => {
    if (term.length < 2 || term.length > 32) return false
    if (/^[a-z0-9]+$/.test(term) && term.length < 3) return false
    if (/^[\d_-]+$/.test(term)) return false
    if (title && (title.includes(term) || term.includes(title))) return false
    return true
  })
  const otherTerms = others.map(item => new Set(triggerCandidates(item.content)))
  const total = pool.length
  const scored = []
  for (const term of new Set(candidates)) {
    const tf = occurrences(normalizeContent(record.content), term)
    if (tf <= 0) continue
    const dfOther = otherTerms.reduce((count, set) => count + (set.has(term) ? 1 : 0), 0)
    const ratio = others.length > 0 ? dfOther / others.length : 0
    if (ratio > maxDfRatio) continue
    const idf = Math.log((total + 1) / (dfOther + 1)) + 1
    scored.push({ term, score: Number((tf * idf).toFixed(4)), tf, df: dfOther, dfRatio: Number(ratio.toFixed(4)) })
  }
  scored.sort((a, b) => b.score - a.score
    || b.term.length - a.term.length
    || (Number(/^[a-z0-9_.\-]+$/.test(b.term)) - Number(/^[a-z0-9_.\-]+$/.test(a.term)))
    || a.term.localeCompare(b.term))
  return scored.slice(0, Math.max(1, Number(max) || 3))
}

function canonicalRank(a, b) {
  const verifiedA = a.evidenceStatus === 'verified' ? 1 : 0
  const verifiedB = b.evidenceStatus === 'verified' ? 1 : 0
  if (verifiedA !== verifiedB) return verifiedB - verifiedA
  const evidenceA = (a.evidence ?? []).length
  const evidenceB = (b.evidence ?? []).length
  if (evidenceA !== evidenceB) return evidenceB - evidenceA
  const metaA = (a.triggers ?? []).length + (a.tags ?? []).length
  const metaB = (b.triggers ?? []).length + (b.tags ?? []).length
  if (metaA !== metaB) return metaB - metaA
  const createdA = Number(a.createdAt) || 0
  const createdB = Number(b.createdAt) || 0
  if (createdA !== createdB) return createdA - createdB
  return String(a.id).localeCompare(String(b.id))
}

function recallStats(recallLog) {
  const counts = new Map()
  const last = new Map()
  for (const entry of Array.isArray(recallLog) ? recallLog : []) {
    const ts = Number(entry?.ts) || 0
    for (const item of entry?.items ?? []) {
      const id = String(item?.id ?? '')
      if (!id) continue
      counts.set(id, (counts.get(id) ?? 0) + 1)
      if (ts > (last.get(id) ?? 0)) last.set(id, ts)
    }
  }
  return { counts, last }
}

function planId(nowMs) {
  return `d-${nowMs}-${crypto.randomBytes(4).toString('hex')}`
}

function pushSuggestion(suggestions, item) {
  if (suggestions.length < MAX_SUGGESTIONS) suggestions.push(item)
}

export function buildDreamPlan({
  store,
  config,
  nowMs = Date.now(),
  mode = config?.dreamingMode === 'suggest' ? 'suggest' : 'safe',
  maxOps = config?.dreamingMaxOps ?? 20,
  trigger = 'manual',
} = {}) {
  const effectiveMode = mode === 'suggest' ? 'suggest' : 'safe'
  const opLimit = Math.max(1, Math.min(200, Number(maxOps) || 20))
  const recordLimit = Math.max(10, Math.min(5000, Number(config?.dreamingMaxRecords) || 500))
  const active = (store?.activeRecords?.('L2') ?? [])
    .map(record => {
      const full = store.getRecord(record.id) ?? record
      return full
    })
    .filter(isDreamEligible)
    .sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0) || String(a.id).localeCompare(String(b.id)))
    .slice(0, recordLimit)
  const meta = store?.data?.meta ?? {}
  const recallLog = meta.recallLog ?? []
  const { counts: recallCounts, last: lastRecalledAt } = recallStats(recallLog)
  const ops = []
  const suggestions = []
  const plannedIds = new Set()
  const autoArchiveIds = new Set()
  const addSafe = op => {
    if (ops.length < opLimit) ops.push(op)
    else pushSuggestion(suggestions, { op: op.op, ids: op.id ? [op.id] : [op.canonicalId, ...(op.archiveIds ?? [])], detail: '未在本次 maxOps 内执行' })
  }

  // 1. Exact duplicate groups.
  const groups = new Map()
  for (const record of active) {
    const key = `${record.kind}|${normalizeContent(record.content)}`
    if (!key.endsWith('|')) {
      const list = groups.get(key) ?? []
      list.push(record)
      groups.set(key, list)
    }
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue
    const ordered = group.slice().sort(canonicalRank)
    const canonical = ordered[0]
    const duplicates = ordered.slice(1)
    const merged = {
      triggers: uniqueList([...(canonical.triggers ?? []), ...duplicates.flatMap(item => item.triggers ?? [])]),
      tags: uniqueList([...(canonical.tags ?? []), ...duplicates.flatMap(item => item.tags ?? [])]),
      evidence: mergeEvidence(canonical.evidence, duplicates.flatMap(item => item.evidence ?? [])),
    }
    if (effectiveMode === 'suggest') {
      pushSuggestion(suggestions, {
        op: 'merge-duplicates',
        ids: [canonical.id, ...duplicates.map(item => item.id)],
        detail: `内容重复 ${group.length} 条，可合并到 ${canonical.id}`,
      })
    } else {
      addSafe({
        op: 'merge-duplicates',
        canonicalId: canonical.id,
        archiveIds: duplicates.map(item => item.id),
        merged,
        expectedVersions: Object.fromEntries(group.map(item => [item.id, Number(item.version) || 0])),
      })
      plannedIds.add(canonical.id)
      for (const item of duplicates) {
        plannedIds.add(item.id)
        autoArchiveIds.add(item.id)
      }
    }
  }

  // 2. Empty trigger enrichment.
  for (const record of active) {
    if ((record.triggers ?? []).length > 0) continue
    if (plannedIds.has(record.id)) continue
    const candidates = extractIdfTriggers(active, record, { max: 3, maxDfRatio: 0.3 })
    if (candidates.length === 0) continue
    const triggers = candidates.map(item => item.term)
    if (effectiveMode === 'safe' && config?.dreamingAutoEnrich !== false) {
      addSafe({
        op: 'enrich-triggers',
        id: record.id,
        triggers,
        candidates,
        expectedVersions: { [record.id]: Number(record.version) || 0 },
      })
      plannedIds.add(record.id)
    } else {
      pushSuggestion(suggestions, {
        op: 'enrich-triggers',
        ids: [record.id],
        triggers,
        detail: `无 triggers，可补：${triggers.join('、')}`,
      })
    }
  }

  // 3. Near-duplicate suggestions (never auto-merged).
  const terms = new Map(active.map(record => [record.id, termSet(record.content)]))
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i]
      const b = active[j]
      if (autoArchiveIds.has(a.id) || autoArchiveIds.has(b.id)) continue
      if (a.kind !== b.kind || normalizeContent(a.content) === normalizeContent(b.content)) continue
      const titleA = normalizeTitle(a.title)
      const titleB = normalizeTitle(b.title)
      const titleSimilar = titleA && titleB && (titleA === titleB || titleA.includes(titleB) || titleB.includes(titleA)
        || jaccard(termSet(titleA), termSet(titleB)) >= 0.5)
      if (!titleSimilar) continue
      const similarity = jaccard(terms.get(a.id), terms.get(b.id))
      if (similarity < 0.75) continue
      pushSuggestion(suggestions, {
        op: 'near-duplicate',
        ids: [a.id, b.id],
        detail: `内容相似度 ${similarity.toFixed(2)}，请人工确认是否合并`,
      })
    }
  }

  // 4. Conflict suggestions: same title or overlapping triggers, different content.
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i]
      const b = active[j]
      if (autoArchiveIds.has(a.id) || autoArchiveIds.has(b.id)) continue
      if (normalizeContent(a.content) === normalizeContent(b.content)) continue
      const titleSame = normalizeTitle(a.title) && normalizeTitle(a.title) === normalizeTitle(b.title)
      const triggerOverlap = (a.triggers ?? []).filter(trigger => (b.triggers ?? []).includes(trigger)).length
      if (!titleSame && triggerOverlap < 2) continue
      pushSuggestion(suggestions, {
        op: 'conflict',
        ids: [a.id, b.id],
        detail: `${titleSame ? '标题相同' : `触发词重叠 ${triggerOverlap} 个`}但正文不同，需确认采用哪个版本`,
      })
    }
  }

  // 5. Stale suggestions/optional archive.
  const staleDays = Math.max(1, Number(config?.dreamingStaleDays) || Number(config?.staleDays) || 90)
  const cutoff = nowMs - staleDays * DAY_MS
  for (const record of active) {
    if (autoArchiveIds.has(record.id) || plannedIds.has(record.id)) continue
    const updatedAt = Number(record.updatedAt) || 0
    if (!updatedAt || updatedAt > cutoff) continue
    if ((recallCounts.get(record.id) ?? 0) > 0) continue
    const ageDays = Math.floor((nowMs - updatedAt) / DAY_MS)
    const base = {
      op: 'stale',
      ids: [record.id],
      detail: `${ageDays} 天未更新且最近召回日志 0 次（非“从未有用”结论）`,
      ageDays,
      lastRecalledAt: lastRecalledAt.get(record.id) ?? 0,
    }
    if (effectiveMode === 'safe' && config?.dreamingAutoArchiveStale === true) {
      addSafe({
        op: 'archive-stale',
        id: record.id,
        expectedVersions: { [record.id]: Number(record.version) || 0 },
      })
      plannedIds.add(record.id)
      autoArchiveIds.add(record.id)
    } else {
      pushSuggestion(suggestions, base)
    }
  }

  // 6. Promotion suggestions based on recall frequency.
  const promoteMin = Math.max(1, Number(config?.dreamingPromoteMinRecalls) || 3)
  for (const record of active) {
    if (autoArchiveIds.has(record.id)) continue
    const recalled = recallCounts.get(record.id) ?? 0
    if (recalled < promoteMin) continue
    if (record.evidenceStatus !== 'verified') continue
    if (String(record.content ?? '').length > 200) continue
    pushSuggestion(suggestions, {
      op: 'promote',
      ids: [record.id],
      detail: `最近召回 ${recalled} 次，内容较短，可考虑提升为 L1 规则/索引或 L3`,
      recalls: recalled,
    })
  }

  const summary = effectiveMode === 'suggest'
    ? `建议模式：${suggestions.length} 条建议，0 个自动操作`
    : `计划 ${ops.length} 个安全操作、${suggestions.length} 条建议`
  return {
    id: planId(nowMs),
    generatedAt: nowMs,
    trigger,
    mode: effectiveMode,
    basis: {
      records: store?.data?.records?.length ?? 0,
      l2Eligible: active.length,
      recallEvents: recallLog.length,
      indexVersion: Number(meta.indexVersion) || 0,
    },
    ops,
    suggestions: suggestions.slice(0, MAX_SUGGESTIONS),
    skipped: [],
    stats: {
      eligible: active.length,
      duplicateGroups: [...groups.values()].filter(group => group.length > 1).length,
      suggestions: suggestions.length,
    },
    summary,
  }
}

function errorReason(error) {
  const message = String(error?.message ?? error)
  const match = message.match(/^([A-Z][A-Z0-9_]+):/)
  return match ? match[1] : 'ERROR'
}

export function applyDreamPlan({
  store,
  kernel,
  config,
  plan,
  actor = 'plugin:dreaming',
  nowMs = Date.now(),
} = {}) {
  const applied = []
  const skipped = []
  const limit = Math.max(1, Math.min(200, Number(config?.dreamingMaxOps) || 20))
  const ops = (plan?.ops ?? []).slice(0, limit)
  for (const op of ops) {
    try {
      if (op.op === 'merge-duplicates') {
        const canonical = store.getRecord(op.canonicalId)
        if (!canonical || !isDreamEligible(canonical)) throw new Error('NOT_ELIGIBLE: canonical record is not an active global L2')
        for (const [id, version] of Object.entries(op.expectedVersions ?? {})) {
          const record = store.getRecord(id)
          if (!record || !isDreamEligible(record)) throw new Error(`NOT_ELIGIBLE: ${id}`)
          if (Number(record.version || 0) !== Number(version || 0)) throw new Error(`VERSION_CONFLICT: ${id}`)
        }
        const before = canonical.checksum ?? ''
        const patched = kernel.dreamPatch(op.canonicalId, {
          triggers: op.merged?.triggers ?? [],
          tags: op.merged?.tags ?? [],
          evidence: op.merged?.evidence ?? [],
        }, {
          expectedVersion: op.expectedVersions?.[op.canonicalId],
          op: op.op,
          actor,
          reason: `合并重复 L2 到 ${op.canonicalId}`,
        })
        for (const id of op.archiveIds ?? []) {
          kernel.dreamArchive(id, {
            expectedVersion: op.expectedVersions?.[id],
            mergedInto: op.canonicalId,
            by: 'dreaming',
            at: nowMs,
            actor,
            reason: `合并到 ${op.canonicalId}`,
          })
        }
        const appliedItem = {
          op: 'merge-duplicates',
          id: op.canonicalId,
          ids: [op.canonicalId, ...(op.archiveIds ?? [])],
          archived: op.archiveIds ?? [],
          mergedTriggers: (op.merged?.triggers ?? []).length,
          mergedEvidence: (op.merged?.evidence ?? []).length,
          before,
          after: patched.after,
        }
        applied.push(appliedItem)
        store.audit({
          action: 'dream', layer: 'L2', op: op.op, id: op.canonicalId, ids: appliedItem.ids,
          result: 'ok', reason: `合并 ${op.archiveIds?.length ?? 0} 条重复项到 ${op.canonicalId}`,
          before, after: patched.after, actor, trigger: plan.trigger,
        })
      } else if (op.op === 'enrich-triggers') {
        const record = store.getRecord(op.id)
        if (!record || !isDreamEligible(record)) throw new Error(`NOT_ELIGIBLE: ${op.id}`)
        const expected = op.expectedVersions?.[op.id]
        if (expected !== undefined && Number(record.version || 0) !== Number(expected || 0)) {
          throw new Error(`VERSION_CONFLICT: ${op.id}`)
        }
        const before = record.checksum ?? ''
        const beforeTriggers = (record.triggers ?? []).length
        const patched = kernel.dreamPatch(op.id, { triggers: op.triggers }, {
          expectedVersion: expected,
          op: op.op,
          actor,
          reason: '为空 triggers 的 global L2 补高区分度触发词',
        })
        const appliedItem = {
          op: 'enrich-triggers', id: op.id, triggers: op.triggers,
          beforeTriggers, afterTriggers: op.triggers.length, before, after: patched.after,
        }
        applied.push(appliedItem)
        store.audit({
          action: 'dream', layer: 'L2', op: op.op, id: op.id, ids: [op.id],
          result: 'ok', reason: `补齐 triggers：${op.triggers.join(', ')}`,
          before, after: patched.after, actor, trigger: plan.trigger,
        })
      } else if (op.op === 'archive-stale') {
        const record = store.getRecord(op.id)
        if (!record || !isDreamEligible(record)) throw new Error(`NOT_ELIGIBLE: ${op.id}`)
        const expected = op.expectedVersions?.[op.id]
        if (expected !== undefined && Number(record.version || 0) !== Number(expected || 0)) {
          throw new Error(`VERSION_CONFLICT: ${op.id}`)
        }
        kernel.dreamArchive(op.id, {
          expectedVersion: expected,
          by: 'dreaming',
          at: nowMs,
          actor,
          reason: '过期未召回 L2 归档（dreamingAutoArchiveStale）',
        })
        const appliedItem = { op: 'archive-stale', id: op.id, ids: [op.id], before: record.checksum ?? '', after: '' }
        applied.push(appliedItem)
        store.audit({
          action: 'dream', layer: 'L2', op: op.op, id: op.id, ids: [op.id],
          result: 'ok', reason: op.reason ?? '过期未召回 L2 归档',
          before: appliedItem.before, after: '', actor, trigger: plan.trigger,
        })
      }
    } catch (error) {
      skipped.push({
        op: op.op,
        id: op.id ?? op.canonicalId ?? '',
        ids: op.ids ?? (op.id ? [op.id] : [op.canonicalId, ...(op.archiveIds ?? [])]),
        reason: errorReason(error),
        detail: trimText(error?.message ?? error, 200),
      })
    }
  }
  return { applied, skipped, suggestions: plan.suggestions ?? [] }
}

export function runDreaming({
  store,
  kernel,
  config,
  trigger = 'manual',
  dryRun = true,
  nowMs = Date.now(),
  mode = config?.dreamingMode === 'suggest' ? 'suggest' : 'safe',
  maxOps = config?.dreamingMaxOps ?? 20,
} = {}) {
  if (config?.dreamingEnabled === false) {
    return {
      ok: true,
      disabled: true,
      dryRun: dryRun !== false,
      runId: '',
      trigger,
      mode,
      planned: [],
      applied: [],
      suggestions: [],
      skipped: [],
      summary: 'Dreaming 已关闭',
    }
  }
  const plan = buildDreamPlan({ store, config, nowMs, mode, maxOps, trigger })
  if (dryRun !== false) {
    const planned = plan.ops.map(op => ({
      op: op.op,
      id: op.id ?? op.canonicalId,
      ids: op.ids ?? (op.id ? [op.id] : [op.canonicalId, ...(op.archiveIds ?? [])]),
      detail: op.op === 'merge-duplicates'
        ? `合并 ${op.archiveIds?.length ?? 0} 条重复项`
        : op.op === 'enrich-triggers' ? `补 triggers：${(op.triggers ?? []).join(', ')}` : op.op,
    }))
    return {
      ok: true,
      disabled: false,
      dryRun: true,
      runId: plan.id,
      trigger,
      mode: plan.mode,
      planned,
      applied: [],
      suggestions: plan.suggestions,
      skipped: plan.skipped,
      summary: `试运行：计划 ${planned.length} 个安全操作、${plan.suggestions.length} 条建议`,
    }
  }
  const result = applyDreamPlan({ store, kernel, config, plan, actor: 'plugin:dreaming', nowMs })
  const skipped = [...(plan.skipped ?? []), ...result.skipped]
  const summary = [
    result.applied.length > 0 ? `已应用 ${result.applied.length} 个操作` : '无自动操作',
    `${plan.suggestions.length} 条建议`,
    skipped.length > 0 ? `${skipped.length} 项跳过` : '',
  ].filter(Boolean).join('；')
  const entry = {
    id: plan.id,
    ts: nowMs,
    trigger,
    mode: plan.mode,
    dryRun: false,
    basis: plan.basis,
    applied: result.applied,
    suggestions: plan.suggestions,
    skipped,
    summary,
    error: null,
  }
  store.recordDream(entry)
  store.bumpMetric('dreams')
  if (result.applied.length > 0) store.bumpMetric('dreamOps', result.applied.length)
  store.audit({
    action: 'dream', layer: 'multi', op: 'run', result: 'ok', reason: `Dreaming ${trigger}：${summary}`,
    after: `${result.applied.length} applied / ${plan.suggestions.length} suggestions`,
    actor: 'plugin:dreaming', trigger,
  })
  return {
    ok: true,
    disabled: false,
    dryRun: false,
    runId: entry.id,
    trigger,
    mode: plan.mode,
    planned: [],
    applied: result.applied,
    suggestions: plan.suggestions,
    skipped,
    summary,
  }
}

export function dreamIsDue({
  meta,
  config,
  nowMs = Date.now(),
  indexVersion,
  trigger = 'auto',
} = {}) {
  if (config?.dreamingEnabled === false || config?.dreamingAutoRun === false) return false
  if (trigger === 'manual') return true
  const cooldown = Math.max(5, Number(config?.dreamingCooldownMinutes) || 360) * 60 * 1000
  const lastDreamAt = Number(meta?.lastDreamAt) || 0
  if (lastDreamAt > 0 && nowMs - lastDreamAt < cooldown) return false
  const log = Array.isArray(meta?.dreamLog) ? meta.dreamLog : []
  const last = log[log.length - 1]
  const lastVersion = Number(meta?.lastDreamIndexVersion) || 0
  const changed = Number(indexVersion ?? meta?.indexVersion ?? 0) !== lastVersion
  return lastDreamAt === 0 || changed || last?.mode === 'suggest'
}
