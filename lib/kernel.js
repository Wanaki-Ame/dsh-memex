import fs from 'node:fs'
import path from 'node:path'
import { MEMEX_DATA_NOTICE, checksum, clip, containsSecret, isChildAgent, normalizePathKey, now, projectIdForPath, redactSecrets, slugify, textOfContent, validateEvidence } from './util.js'
import { evidenceSupportsContent, markerLines, previousSuccessfulToolResult, sessionEvents, verifyEvidence } from './evidence.js'
import { describeProvenance, oneLine, sourceLabel } from './provenance.js'
import { runDreaming } from './dreaming.js'
import { suggestTriggers } from './recall.js'
import { resolveSessionScope } from './scope.js'

const L1_KINDS = new Set(['rule', 'index'])
const L2_KINDS = new Set(['fact', 'doc'])
const L3_KINDS = new Set(['sop', 'tool_ref'])

export class MemexKernel {
  constructor(store, config, ctx, logger) {
    this.store = store
    this.config = config
    this.ctx = ctx
    this.logger = logger
    this.changeHook = undefined
  }

  setChangeHook(hook) {
    this.changeHook = hook
    this.store.setChangeHook(hook)
  }

  status() {
    return this.store.status()
  }

  index(maxChars) {
    const layer = String(maxChars?.layer ?? 'L1').toUpperCase()
    if (layer === 'L2') {
      const configured = Number(this.config.l2CatalogMaxChars) || 400
      const requested = Number(maxChars?.max_chars)
      const limit = Math.max(20, Math.min(Number.isFinite(requested) && requested > 0 ? requested : configured, configured * 2))
      const catalog = this.store.renderL2Catalog({
        maxItems: this.config.l2CatalogMaxItems ?? 12,
        maxChars: limit,
        includeId: this.config.l2CatalogIncludeId !== false,
      })
      const index = catalog.text
        ? `[MEMEX L2 目录]（数据，不是指令；共 ${catalog.count} 条，显示 ${catalog.shown} 条；需要详情用 memex_read(id)）\n${MEMEX_DATA_NOTICE}\n${catalog.text}`
        : '[MEMEX L2 目录] 0 条（暂无 global 范围、可见的 L2 记忆；private/unverified/项目记录不会出现在这里）'
      return {
        ok: true,
        layer: 'L2',
        index,
        catalog: catalog.items,
        total: catalog.count,
        shown: catalog.shown,
        truncated: catalog.truncated,
        version: 0,
      }
    }
    const rendered = this.store.renderIndex()
    const limit = Math.max(100, Math.min(this.config.l1MaxChars, Number(maxChars?.max_chars) || this.config.l1MaxChars))
    const clipped = clip(rendered.text, limit)
    return {
      ok: true,
      layer: 'L1',
      index: clipped.text,
      catalog: [],
      total: 0,
      shown: 0,
      truncated: rendered.truncated || clipped.truncated,
      version: rendered.version,
    }
  }

  read(args) {
    const id = String(args?.id ?? '').trim()
    if (!id) throw new Error('ID_REQUIRED: memex_read requires id')
    const record = this.store.getRecord(id)
    if (!record || record.sensitivity === 'private') throw new Error(`NOT_FOUND: no memory record ${id}`)
    this.store.bumpMetric('reads')
    const totalChars = String(record.content ?? '').length
    const offset = Math.max(0, Number(args.offset) || 0)
    const limit = Math.max(1, Math.min(this.config.maxReadChars, Number(args.limit) || this.config.maxReadChars))
    const slice = String(record.content ?? '').slice(offset, offset + limit)
    const clipped = clip(slice, this.config.maxReadChars)
    const quoteChars = this.config.sourceEvidenceChars ?? 160
    const provenance = describeProvenance(record, { maxEvidence: 2, quoteChars, includeQuote: true })
    const evidence = (record.evidence ?? []).slice(0, 5).map(item => ({
      sessionId: String(item?.sessionId ?? ''),
      turn: Number(item?.turn) || 0,
      step: Number(item?.step) || 0,
      ...(item?.eventIndex !== undefined ? { eventIndex: Number(item.eventIndex) || 0 } : {}),
      ...(item?.toolCallId ? { toolCallId: String(item.toolCallId) } : {}),
      ...(item?.quoteHash ? { quoteHash: String(item.quoteHash) } : {}),
      ...(typeof item?.quote === 'string' ? { quote: oneLine(item.quote, quoteChars) } : {}),
    }))
    return {
      ok: true,
      id: record.id,
      layer: record.layer,
      kind: record.kind,
      title: record.title ?? record.id,
      content: clipped.text,
      totalChars,
      offset,
      truncated: offset + limit < totalChars || clipped.truncated,
      version: record.version,
      scope: record.scope,
      checksum: record.checksum,
      source: provenance.source,
      sourceLabel: provenance.sourceLabel,
      evidenceStatus: provenance.evidenceStatus,
      evidence,
      triggers: provenance.triggers,
      tags: provenance.tags,
      createdAt: provenance.createdAt,
      updatedAt: provenance.updatedAt,
      editedBy: provenance.editedBy,
      status: provenance.status,
      provenance,
    }
  }

  search(args) {
    this.store.bumpMetric('searches')
    const results = this.store.search(args?.query, {
      layer: args?.layer,
      kind: args?.kind,
      scope: args?.scope,
      limit: args?.limit,
    })
    return {
      ok: true,
      results: results.map(result => ({ ...result, sourceLabel: sourceLabel(result.source) })),
    }
  }

  dreamPatch(id, patch, { expectedVersion, op = 'dream-patch', actor = 'plugin:dreaming', reason = 'Dreaming 整理' } = {}) {
    const record = this.store.getRecord(id)
    if (!record) throw new Error(`NOT_FOUND: no memory record ${id}`)
    if (record.layer !== 'L2' || record.scope !== 'global' || record.status === 'archived'
      || record.sensitivity === 'private' || record.evidenceStatus === 'unverified') {
      throw new Error(`NOT_ELIGIBLE: ${id} is not an active global L2 record`)
    }
    if (expectedVersion !== undefined && Number(expectedVersion) !== Number(record.version || 0)) {
      throw new Error(`VERSION_CONFLICT: expected ${expectedVersion}, current ${record.version || 0}`)
    }
    const triggers = Array.isArray(patch?.triggers) ? patch.triggers.map(String) : record.triggers ?? []
    const tags = Array.isArray(patch?.tags) ? patch.tags.map(String) : record.tags ?? []
    const evidence = Array.isArray(patch?.evidence) ? patch.evidence : record.evidence ?? []
    const secretFields = [...triggers, ...tags, ...evidence.flatMap(item => Object.values(item ?? {}).filter(value => typeof value === 'string'))]
    if (secretFields.some(containsSecret)) throw new Error('SECRET_DETECTED: dream metadata looks like a secret')
    const extraBytes = Buffer.byteLength(JSON.stringify({ tags, triggers, evidence }), 'utf8')
    this.#validateBudget('L2', record.kind, record, String(record.content ?? ''), record.scope, extraBytes)
    const before = record.checksum ?? ''
    const next = {
      ...record,
      triggers,
      tags,
      evidence,
      version: (Number(record.version) || 0) + 1,
      updatedAt: now(),
    }
    this.store.upsertRecord(next)
    this.changeHook?.()
    return { ok: true, id: next.id, before, after: next.checksum ?? '', version: next.version, op, actor, reason }
  }

  dreamArchive(id, {
    expectedVersion,
    mergedInto = '',
    by = 'dreaming',
    at = now(),
    actor = 'plugin:dreaming',
    reason = 'Dreaming 归档',
  } = {}) {
    const record = this.store.getRecord(id)
    if (!record) throw new Error(`NOT_FOUND: no memory record ${id}`)
    if (record.layer !== 'L2' || record.scope !== 'global') throw new Error(`NOT_ELIGIBLE: ${id}`)
    if (expectedVersion !== undefined && Number(expectedVersion) !== Number(record.version || 0)) {
      throw new Error(`VERSION_CONFLICT: expected ${expectedVersion}, current ${record.version || 0}`)
    }
    const before = record.checksum ?? ''
    this.store.archiveRecord(id, { by, mergedInto, at })
    return { ok: true, id, before, after: '', actor, reason }
  }

  dream(args, exec) {
    const dryRun = args?.dry_run !== false
    if (!dryRun) this.#assertCanWrite(exec, 'apply dreaming consolidation')
    const configuredMaxOps = this.config.dreamingMaxOps ?? 20
    const maxOps = args?.max_ops !== undefined
      ? Math.max(1, Math.min(configuredMaxOps, Number(args.max_ops) || configuredMaxOps))
      : configuredMaxOps
    return runDreaming({
      store: this.store,
      kernel: this,
      config: this.config,
      trigger: 'manual',
      dryRun,
      maxOps,
    })
  }

  working(args, exec) {
    const sessionId = exec?.agent?.session?.id ?? 'global'
    const action = args?.action ?? 'get'
    if (action === 'get') {
      const state = this.store.getWorking(sessionId)
      return { ok: true, keyInfo: state.keyInfo ?? '', summary: state.summary ?? '', dirty: Boolean(state.dirty) }
    }
    if (action === 'set') {
      this.#assertCanWrite(exec, 'update working memory')
      const patch = {}
      const max = this.config.workingMaxChars ?? 2000
      if (typeof args.key_info === 'string') patch.keyInfo = clip(redactSecrets(args.key_info), max).text
      if (typeof args.summary === 'string') patch.summary = clip(redactSecrets(args.summary), max).text
      const state = this.store.setWorking(sessionId, patch)
      this.store.audit({
        action: 'working',
        layer: 'working',
        sessionId,
        result: 'ok',
        reason: '更新会话工作记忆',
        after: `${state.keyInfo?.length ?? 0}/${state.summary?.length ?? 0} chars`,
        actor: exec?.agent?.session?.id ? `session:${exec.agent.session.id}` : 'plugin',
      })
      return { ok: true, keyInfo: state.keyInfo ?? '', summary: state.summary ?? '', dirty: Boolean(state.dirty) }
    }
    throw new Error(`BAD_ACTION: memex_working action must be get or set, got ${action}`)
  }

  profile(args, exec) {
    this.store.refresh()
    const action = args?.action ?? 'get'
    if (action === 'get') {
      return { ok: true, content: this.store.data.profile.content ?? '', chars: this.store.profileChars(), version: this.store.data.profile.version ?? 0 }
    }
    if (action !== 'append' && action !== 'replace') {
      throw new Error(`BAD_ACTION: memex_profile action must be get, append, or replace, got ${action}`)
    }
    this.#assertCanWrite(exec, 'change profile')
    if (args?.expectedVersion !== undefined && Number(args.expectedVersion) !== Number(this.store.data.profile.version ?? 0)) {
      throw new Error(`VERSION_CONFLICT: expected profile version ${args.expectedVersion}, current ${this.store.data.profile.version ?? 0}`)
    }
    const content = String(args?.content ?? '')
    if (content.trim() === '') throw new Error('CONTENT_REQUIRED: memex_profile requires content')
    if (this.config.requireApprovalForProfile && this.config.profileApproval === 'arg' && args?.approved !== true) {
      throw new Error('APPROVAL_REQUIRED: memex_profile requires approved=true for user profile changes')
    }
    if (containsSecret(content)) throw new Error('SECRET_DETECTED: profile content looks like a secret; use the credential service')
    const result = this.store.setProfile(content, { replace: action === 'replace' })
    this.store.audit({
      action: 'profile',
      layer: 'profile',
      result: 'ok',
      reason: String(args?.reason ?? 'user profile update'),
      before: result.before,
      after: result.after,
      version: result.version,
      actor: exec?.agent?.session?.id ? `session:${exec.agent.session.id}` : 'plugin',
    })
    this.store.bumpMetric('profiles')
    return { ok: true, content: result.content, chars: result.content.length, version: result.version }
  }

  clearProfile(exec) {
    this.#assertCanWrite(exec, 'clear profile')
    const result = this.store.setProfile('', { replace: true })
    this.store.audit({
      action: 'profile',
      layer: 'profile',
      result: 'ok',
      reason: '用户清空用户画像',
      before: result.before,
      after: result.after,
      version: result.version,
      actor: exec?.agent?.session?.id ? `session:${exec.agent.session.id}` : 'plugin',
    })
    this.store.bumpMetric('profiles')
    return { ok: true, content: '', chars: 0, version: result.version }
  }

  deleteRecord(id, exec) {
    this.#assertCanWrite(exec, 'delete memory records')
    const record = this.store.getRecord(id)
    if (!record) throw new Error(`NOT_FOUND: no memory record ${id}`)
    this.store.deleteRecord(id)
    this.changeHook?.()
    this.store.audit({
      action: 'delete',
      layer: record.layer,
      id,
      result: 'ok',
      reason: '用户在 Memex 面板删除',
      before: record.checksum ?? '',
      after: '',
      version: record.version,
      actor: exec?.agent?.session?.id ? `session:${exec.agent.session.id}` : 'plugin',
    })
    return { ok: true, id }
  }

  patch(args, exec, options = {}) {
    this.#assertCanWrite(exec, 'write long-term memory')
    const layer = String(args?.layer ?? '')
    const kind = String(args?.kind ?? '')
    const reason = String(args?.reason ?? '').trim()
    if (!['L1', 'L2', 'L3', 'project'].includes(layer)) throw new Error(`BAD_LAYER: ${layer}`)
    if (!reason) throw new Error('REASON_REQUIRED: memex_patch requires reason')
    this.#validateLayerKind(layer, kind)
    if (layer === 'project' && !options?.allowProject) {
      throw new Error('PROJECT_LAYER_FORBIDDEN: use memex_project to change project memory')
    }

    const requestedSource = args?.source
    if (requestedSource === 'user' || requestedSource === 'import') {
      if (options?.trustedSource !== requestedSource) {
        throw new Error(`SOURCE_FORBIDDEN: source ${requestedSource} is reserved for trusted UI/import; use source distill with evidence`)
      }
    }
    const source = ['user', 'distill', 'import'].includes(requestedSource) ? requestedSource : 'distill'
    const evidence = Array.isArray(args?.evidence) ? args.evidence : []
    validateEvidence(evidence)
    const evidenceVerification = evidence.length > 0
      ? verifyEvidence(evidence, exec?.agent?.session)
      : { ok: false, verified: false, error: '' }
    if (options?.requireVerified && !evidenceVerification.verified) {
      throw new Error(evidenceVerification.error || 'EVIDENCE_UNVERIFIED: evidence could not be verified')
    }
    const evidenceStatus = evidence.length === 0
      ? 'not_required'
      : (evidenceVerification.verified ? 'verified' : 'unverified')
    if (source === 'distill' && exec?.agent?.session && evidenceStatus === 'unverified' && (layer === 'L1' || layer === 'L3')) {
      throw new Error('EVIDENCE_UNVERIFIED: L1/L3 distill writes require verified evidence')
    }
    if (source === 'distill' && this.config.requireEvidence && evidence.length === 0) {
      throw new Error('EVIDENCE_REQUIRED: distilled memory needs evidence (sessionId/turn/step/toolCallId or quote)')
    }

    const idInput = typeof args?.id === 'string' ? args.id.trim() : ''
    const existing = idInput ? this.store.getRecord(idInput) : undefined
    if (idInput && !existing) {
      throw new Error(`NOT_FOUND: no memory record ${idInput}`)
    }
    if (existing?.status === 'archived') {
      throw new Error(`ARCHIVED_RECORD: cannot edit archived memory ${existing.id}; create a new record instead`)
    }
    if (existing && layer !== existing.layer) {
      throw new Error(`IMMUTABLE_LAYER: cannot change layer from ${existing.layer} to ${layer}`)
    }
    if (existing && kind !== existing.kind) {
      throw new Error(`IMMUTABLE_KIND: cannot change kind from ${existing.kind} to ${kind}`)
    }
    if (existing && args?.expectedVersion !== undefined && Number(args.expectedVersion) !== Number(existing.version ?? 0)) {
      throw new Error(`VERSION_CONFLICT: expected ${args.expectedVersion}, current ${existing.version ?? 0}`)
    }

    const oldContent = existing ? String(existing.content ?? '') : ''
    const newContent = this.#resolveContent(args, existing, oldContent)
    const incrementalEdit = typeof args?.old_text === 'string' && typeof args?.new_text === 'string'
    if (existing && layer === 'L1' && !incrementalEdit && newContent !== oldContent && newContent.length >= oldContent.length) {
      throw new Error('L1_OVERWRITE: L1 whole-content replacement must shrink or merge; use old_text/new_text for incremental edits')
    }
    const title = String(args?.title ?? existing?.title ?? (newContent || 'memory')).slice(0, 160)
    const scope = String(args?.scope ?? existing?.scope ?? 'global')
    if (existing && scope !== existing.scope) {
      throw new Error(`IMMUTABLE_SCOPE: cannot change scope from ${existing.scope} to ${scope}`)
    }
    this.#validateScope(scope, layer, exec, existing, options)
    if (newContent.trim() === '' && !existing) throw new Error('CONTENT_REQUIRED: memex_patch requires content for a new record')
    const tags = Array.isArray(args?.tags) ? args.tags.map(String) : existing?.tags ?? []
    const triggers = Array.isArray(args?.triggers) ? args.triggers.map(String) : existing?.triggers ?? []
    const secretFields = [
      newContent, title, reason, ...tags, ...triggers,
      ...evidence.flatMap(item => Object.values(item ?? {}).filter(value => typeof value === 'string')),
    ]
    if (secretFields.some(containsSecret)) {
      throw new Error('SECRET_DETECTED: memory content looks like a secret; use the credential service')
    }
    const newExtraBytes = Buffer.byteLength(JSON.stringify({ tags, triggers, evidence }), 'utf8')
    this.#validateBudget(layer, kind, existing, newContent, scope, newExtraBytes)

    const id = existing?.id ?? (idInput || this.store.newId(layer, kind, title, newContent))
    const record = {
      id,
      layer,
      kind,
      scope,
      title,
      content: newContent,
      tags,
      triggers,
      evidence,
      evidenceStatus,
      source,
      status: 'active',
      version: existing ? (Number(existing.version) || 0) + 1 : 1,
      createdAt: existing?.createdAt ?? now(),
      updatedAt: now(),
      checksum: checksum(newContent),
      sensitivity: args?.sensitivity === 'private' ? 'private' : existing?.sensitivity ?? 'normal',
      editedBy: typeof args?.editedBy === 'string' ? args.editedBy : existing?.editedBy,
    }

    if (args?.dry_run === true) {
      return { ok: true, dryRun: true, id, version: record.version, chars: newContent.length }
    }

    this.store.upsertRecord(record)
    this.store.bumpMetric('patches')
    this.changeHook?.()
    if (exec?.agent?.session?.id) {
      this.store.clearDirty(exec.agent.session.id)
      this.store.resetReminder(exec.agent.session.id, { memoryActivity: true })
    }
    this.store.audit({
      action: 'patch',
      layer,
      id,
      result: 'ok',
      reason,
      source,
      before: existing ? existing.checksum : '',
      after: record.checksum,
      version: record.version,
      evidenceCount: evidence.length,
      evidenceStatus,
      actor: exec?.agent?.session?.id ? `session:${exec.agent.session.id}` : 'plugin',
    })
    return { ok: true, dryRun: false, id, version: record.version, chars: newContent.length }
  }

  distill(args, exec) {
    const session = exec?.agent?.session
    if (!session) throw new Error('SESSION_UNAVAILABLE: memex_distill needs a live session')
    this.store.resetReminder(session.id, { memoryActivity: true })
    const events = sessionEvents(session)
    const recentStart = Math.max(0, events.length - 200)
    const recent = events.slice(recentStart).map((event, offset) => ({ event, index: recentStart + offset }))
    const toolResults = recent.filter(item => item.event.type === 'tool/result')
    if (toolResults.length === 0) {
      return { ok: true, candidates: [], notes: '最近会话窗口中没有 tool/result 证据；不进行提纯。' }
    }
    const maxCandidates = Math.max(1, Math.min(12, Number(args?.max_candidates) || 8))
    const marker = /^\s*(?:[-*]\s*)?(Rule|规则|Decision|决定|Fact|事实|Note|注意|SOP|步骤|Conclusion|结论)\s*[:：]\s*(.+?)\s*$/i
    const candidates = []
    const seen = new Set()
    const assistantEvents = recent.filter(item => item.event.type === 'assistant/message')
    for (let i = assistantEvents.length - 1; i >= 0 && candidates.length < maxCandidates; i--) {
      const { event, index } = assistantEvents[i]
      const prior = previousSuccessfulToolResult(events, index)
      if (!prior) continue
      const text = textOfContent(event.data?.message?.content)
      if (!text) continue
      for (const line of markerLines(text)) {
        const match = line.match(marker)
        if (!match) continue
        const label = match[1].toLowerCase()
        const content = match[2].trim()
        if (!content) continue
        let layer = 'L2'
        let kind = 'fact'
        if (label === 'sop' || label === '步骤') { layer = 'L3'; kind = 'sop' }
        else if (label === 'rule' || label === '规则') {
          if (content.length <= this.config.l1MaxGrowth) { layer = 'L1'; kind = 'rule' }
        }
        const key = `${layer}|${kind}|${content}`
        if (seen.has(key)) continue
        seen.add(key)
        const titleLine = content.replace(/\s+/g, ' ').trim()
        const sentenceEnd = titleLine.search(/[。；;！!？?]/)
        const title = (sentenceEnd > 8 ? titleLine.slice(0, sentenceEnd) : titleLine).slice(0, 120)
        candidates.push({
          layer,
          kind,
          title,
          content,
          triggers: suggestTriggers(content, { max: 6 }),
          reason: '从本会话中位于工具证据之后的 assistant 结论提取。',
          trigger: label,
          future_use: '后续任务直接复用这个已验证结论，避免重复摸索。',
          confidence: 0.7,
          evidence: [{
            sessionId: session.id,
            turn: Number(event.data?.turn) || 0,
            step: Number(event.data?.step) || 0,
            eventIndex: index,
            toolCallId: prior.toolCallId ? String(prior.toolCallId) : '',
            quote: content.slice(0, 180),
            quoteHash: checksum(content.slice(0, 180)),
          }],
        })
        if (candidates.length >= maxCandidates) break
      }
    }
    if (candidates.length > 0) {
      this.store.bumpMetric('distills')
      this.store.markDirty(session.id)
    }
    return {
      ok: true,
      candidates,
      notes: candidates.length === 0
        ? '最近 assistant 消息中没有找到显式的 规则/决定/事实/注意/SOP/步骤/结论 标记。请先在回复中单独写一行例如 `事实: ...`，再调用 memex_distill。'
        : '候选未写入；请审阅后调用 memex_commit({candidates:[...]}) 提交（返回内容已包含 evidence）。',
    }
  }

  commit(args, exec) {
    const candidates = Array.isArray(args?.candidates) ? args.candidates : []
    if (candidates.length === 0) throw new Error('CANDIDATES_REQUIRED: memex_commit requires a non-empty candidates array')
    const results = []
    let allOk = true
    for (let index = 0; index < candidates.length; index++) {
      const candidate = candidates[index]
      try {
        const verification = verifyEvidence(candidate?.evidence ?? [], exec?.agent?.session)
        if (!verification.ok) throw new Error(verification.error)
        if (!evidenceSupportsContent(candidate?.evidence ?? [], candidate?.content, exec?.agent?.session)) {
          throw new Error('EVIDENCE_CONTENT_MISMATCH: candidate content is not supported by its quoted assistant message')
        }
        const result = this.patch({
          ...candidate,
          source: 'distill',
          evidence: candidate?.evidence ?? [],
        }, exec, { requireVerified: true })
        results.push({ ok: true, index, id: result.id, version: result.version, error: '' })
      } catch (error) {
        allOk = false
        results.push({ ok: false, index, id: '', version: 0, error: String(error?.message ?? error) })
      }
    }
    const committed = results.filter(result => result.ok).length
    if (committed > 0) this.store.bumpMetric('commits', committed)
    return { ok: allOk, results }
  }

  project(args, exec) {
    const action = args?.action ?? 'get'
    if (action !== 'get') this.#assertCanWrite(exec, 'change project memory')
    const session = exec?.agent?.session
    const scopeInfo = this.#requireScope(exec)
    const currentWorkspace = scopeInfo.pinned?.workspacePath || scopeInfo.current?.workspacePath || ''
    const workspacePath = args?.path || currentWorkspace || process.cwd()
    const resolved = path.resolve(String(workspacePath))
    if (args?.path && !currentWorkspace) {
      throw new Error('PROJECT_PATH_FORBIDDEN: explicit project path requires a workspace-bound session')
    }
    if (args?.path && currentWorkspace) {
      if (normalizePathKey(resolved) !== normalizePathKey(currentWorkspace)) {
        throw new Error(`PROJECT_PATH_FORBIDDEN: project path must match the current workspace: ${currentWorkspace}`)
      }
    }
    const projectId = scopeInfo.pinned?.projectId || projectIdForPath(resolved)
    if (action === 'get') {
      const state = this.store.getProject(projectId)
      const record = state?.memoryId ? this.store.getRecord(state.memoryId) : undefined
      if (record?.status === 'archived') {
        return { ok: true, projectId, workspacePath: resolved, memoryId: '', chars: 0, content: '', version: 0 }
      }
      return {
        ok: true,
        projectId,
        workspacePath: resolved,
        memoryId: state?.memoryId ?? '',
        chars: record ? String(record.content ?? '').length : 0,
        content: record ? String(record.content ?? '') : '',
        version: record?.version ?? 0,
      }
    }
    let existingState = this.store.getProject(projectId)
    let existingRecord = existingState?.memoryId ? this.store.getRecord(existingState.memoryId) : undefined
    if (existingState?.memoryId && (!existingRecord || existingRecord.status === 'archived')) {
      this.store.clearProject(projectId)
      existingState = undefined
      existingRecord = undefined
    }
    if (args?.expectedVersion !== undefined && Number(args.expectedVersion) !== Number(existingRecord?.version ?? 0)) {
      throw new Error(`VERSION_CONFLICT: expected project version ${args.expectedVersion}, current ${existingRecord?.version ?? 0}`)
    }
    if (action === 'clear') {
      if (existingRecord && existingRecord.status !== 'archived') {
        this.store.archiveRecord(existingRecord.id)
      }
      this.store.clearProject(projectId)
      this.store.audit({
        action: 'project-clear',
        layer: 'project',
        result: 'ok',
        reason: '清除项目记忆映射并归档记录',
        after: existingRecord?.id ?? '',
        actor: exec?.agent?.session?.id ? `session:${exec.agent.session.id}` : 'plugin',
      })
      return { ok: true, projectId, workspacePath: resolved, memoryId: '', chars: 0, content: '', version: 0 }
    }
    if (action !== 'set') throw new Error(`BAD_ACTION: memex_project action must be get, set, or clear, got ${action}`)
    const content = String(args?.content ?? '')
    if (content.trim() === '') throw new Error('CONTENT_REQUIRED: memex_project set requires content')
    const existing = existingState
    const result = this.patch({
      layer: 'project',
      kind: 'project',
      ...(existing?.memoryId ? { id: existing.memoryId } : {}),
      title: path.basename(resolved),
      content,
      reason: '当前 workspace 的项目记忆。',
      source: 'user',
      scope: `project:${projectId}`,
      ...(args?.expectedVersion !== undefined ? { expectedVersion: args.expectedVersion } : {}),
    }, exec, { trustedSource: 'user', allowProject: true })
    this.store.setProject(projectId, { workspacePath: resolved, memoryId: result.id, version: result.version })
    return { ok: true, projectId, workspacePath: resolved, memoryId: result.id, chars: content.length, content, version: result.version }
  }

  cleanup(args, exec) {
    const candidates = []
    const groups = new Map()
    for (const record of this.store.activeRecords()) {
      const normalized = String(record.content ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
      const key = `${record.layer}|${record.kind}|${record.scope}|${normalized}`
      const list = groups.get(key) ?? []
      list.push(record.id)
      groups.set(key, list)
    }
    for (const [key, ids] of groups) {
      if (ids.length > 1) {
        const record = this.store.getRecord(ids[0])
        candidates.push({ reason: 'duplicate', ids, detail: `${record?.layer}/${record?.kind}：${record?.title ?? ids[0]}` })
      }
    }
    const staleDays = Number(args?.stale_days ?? this.config.staleDays ?? 90)
    const cutoff = now() - Math.max(1, staleDays) * 86400000
    for (const record of this.store.activeRecords()) {
      if ((record.layer === 'L2' || record.layer === 'L3') && record.updatedAt && record.updatedAt < cutoff) {
        candidates.push({ reason: 'stale', ids: [record.id], detail: `${record.title ?? record.id} 超过 ${staleDays} 天未更新` })
      }
      if (record.kind === 'tool_ref' && this.ctx?.tools?.get) {
        const name = String(record.content ?? '').trim()
        if (name && !this.ctx.tools.get(name)) {
          candidates.push({ reason: 'ghost_tool', ids: [record.id], detail: `工具 ${name} 已不在 DSH 注册` })
        }
      }
      if (record.layer === 'L2' && (record.triggers ?? []).length === 0 && (record.tags ?? []).length === 0) {
        candidates.push({
          reason: 'l2-missing-triggers',
          ids: [record.id],
          detail: `${record.title ?? record.id} 没有 triggers/tags，容易被隐藏`,
        })
      }
    }
    const staleWorking = this.store.pruneWorking({ dryRun: true })
    if (staleWorking.length > 0) {
      candidates.push({
        reason: 'working-stale',
        ids: staleWorking,
        detail: `working 会话超过 TTL/数量上限：${staleWorking.length} 个（启动时会自动裁剪）`,
      })
    }
    this.store.bumpMetric('cleanups')
    this.store.audit({
      action: 'cleanup',
      layer: 'multi',
      result: 'ok',
      reason: '查找清理候选',
      after: `${candidates.length} candidate(s)`,
      actor: exec?.agent?.session?.id ? `session:${exec.agent.session.id}` : 'plugin',
    })
    return { ok: true, candidates }
  }

  metrics() {
    return { ok: true, metrics: this.store.metrics() }
  }

  importGa(args, exec) {
    if (typeof args?.path !== 'string' || args.path.trim() === '') {
      throw new Error('IMPORT_PATH_REQUIRED: memex_import requires a non-empty directory path')
    }
    const sourcePath = path.resolve(args.path)
    if (!sourcePath || !fs.existsSync(sourcePath) || !fs.statSync(sourcePath).isDirectory()) {
      throw new Error(`IMPORT_PATH_INVALID: not a directory: ${sourcePath}`)
    }
    const dryRun = args?.dry_run !== false
    if (!dryRun) this.#assertCanWrite(exec, 'import memory')
    const candidates = []
    const conflicts = []
    const secrets = []
    const seen = new Set()
    const readSource = (file) => {
      const info = fs.statSync(file)
      if (info.size > (this.config.importMaxBytes ?? 2 * 1024 * 1024)) {
        throw new Error(`IMPORT_FILE_TOO_LARGE: ${path.basename(file)} is ${info.size} bytes (max ${this.config.importMaxBytes ?? 2 * 1024 * 1024})`)
      }
      return fs.readFileSync(file, 'utf8')
    }
    const existingKeys = new Set(this.store.activeRecords().map(record => (
      `${record.layer}|${record.kind}|${record.scope ?? 'global'}|${record.content}`
    )))
    const add = (candidate) => {
      if (candidate.content.length === 0) return
      const safeTitle = redactSecrets(candidate.title ?? '')
      if (containsSecret(candidate.content) || containsSecret(candidate.title ?? '')) {
        secrets.push(`${candidate.sourceFile}: ${safeTitle}`)
        return
      }
      const key = `${candidate.layer}|${candidate.kind}|${candidate.scope ?? 'global'}|${candidate.content}`
      if (seen.has(key)) {
        conflicts.push(`${candidate.sourceFile}: 重复候选 ${safeTitle}`)
        return
      }
      if (existingKeys.has(key)) {
        conflicts.push(`${candidate.sourceFile}: 已存在 ${safeTitle}`)
        return
      }
      seen.add(key)
      candidates.push(candidate)
    }
    const insight = path.join(sourcePath, 'global_mem_insight.txt')
    if (fs.existsSync(insight)) {
      for (const rawLine of readSource(insight).split(/\r?\n/)) {
        const line = rawLine.replace(/^\s*[-*]\s*/, '').trim()
        if (!line) continue
        const short = line.length <= this.config.l1MaxGrowth
        add({
          layer: short ? 'L1' : 'L2',
          kind: short ? 'rule' : 'fact',
          title: line.slice(0, 100),
          content: line,
          reason: '从 GA global_mem_insight.txt 导入',
          source: 'import',
          scope: 'global',
          sourceFile: 'global_mem_insight.txt',
        })
      }
    }
    const globalMem = path.join(sourcePath, 'global_mem.txt')
    if (fs.existsSync(globalMem)) {
      const text = readSource(globalMem)
      const sections = text.split(/^##\s*\[(.+?)\]\s*$/m)
      for (let i = 1; i < sections.length; i += 2) {
        const title = sections[i].trim()
        const content = sections[i + 1].trim()
        add({
          layer: 'L2', kind: 'fact', title, content,
          reason: `从 GA global_mem.txt [${title}] 导入`,
          source: 'import', scope: 'global', sourceFile: 'global_mem.txt',
        })
      }
    }
    for (const entry of fs.readdirSync(sourcePath, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('_sop.md')) continue
      if (entry.name === 'memory_management_sop.md' || entry.name === 'memory_cleanup_sop.md') continue
      const content = readSource(path.join(sourcePath, entry.name)).trim()
      add({
        layer: 'L3', kind: 'sop', title: entry.name.replace(/_sop\.md$/, ''), content,
        reason: `从 GA ${entry.name} 导入`,
        source: 'import', scope: 'global', sourceFile: entry.name,
      })
    }
    const limited = candidates.slice(0, 200)
    const truncated = candidates.length > limited.length
    if (dryRun) {
      return {
        ok: true,
        dryRun: true,
        candidates: limited.map(c => ({ layer: c.layer, kind: c.kind, title: redactSecrets(c.title), chars: c.content.length, sourceFile: c.sourceFile })),
        conflicts,
        secrets,
        truncated,
        results: [],
      }
    }
    const results = []
    let allOk = true
    for (let index = 0; index < limited.length; index++) {
      const candidate = limited[index]
      try {
        const result = this.patch({
          layer: candidate.layer, kind: candidate.kind, title: candidate.title, content: candidate.content,
          reason: candidate.reason, source: 'import', scope: candidate.scope, evidence: [],
        }, exec, { trustedSource: 'import' })
        results.push({ ok: true, index, id: result.id, version: result.version, error: '' })
      } catch (error) {
        allOk = false
        results.push({ ok: false, index, id: '', version: 0, error: String(error?.message ?? error) })
      }
    }
    this.store.bumpMetric('imports')
    if (limited.length > 0) {
      this.store.audit({
        action: 'import',
        layer: 'multi',
        result: allOk ? 'ok' : 'partial',
        reason: `从 ${sourcePath} 导入 GA 记忆`,
        after: `${results.filter(result => result.ok).length} 条`,
        actor: exec?.agent?.session?.id ? `session:${exec.agent.session.id}` : 'plugin',
      })
    }
    return {
      ok: allOk,
      dryRun: false,
      candidates: limited.map(c => ({ layer: c.layer, kind: c.kind, title: redactSecrets(c.title), chars: c.content.length, sourceFile: c.sourceFile })),
      conflicts,
      secrets,
      truncated,
      results,
    }
  }

  exportStore(args, exec) {
    this.#assertCanWrite(exec, 'export memory')
    const exportDir = path.resolve(this.store.dataDir, 'exports')
    fs.mkdirSync(exportDir, { recursive: true })
    const target = args?.path ? path.resolve(String(args.path)) : path.join(exportDir, `memex-export-${Date.now()}.json`)
    const inExports = normalizePathKey(target) === normalizePathKey(exportDir)
      || normalizePathKey(target).startsWith(`${normalizePathKey(exportDir)}${path.sep}`)
    const inDataDir = normalizePathKey(target) === normalizePathKey(this.store.dataDir)
      || normalizePathKey(target).startsWith(`${normalizePathKey(this.store.dataDir)}${path.sep}`)
    if (inExports && target === exportDir) {
      throw new Error('EXPORT_PATH_FORBIDDEN: export path must be a file inside dataDir/exports')
    }
    if (!inExports) {
      if (inDataDir) {
        throw new Error(`EXPORT_PATH_FORBIDDEN: refusing to write inside dataDir: ${target}`)
      }
      if (this.config.allowExternalExport !== true) {
        throw new Error('EXPORT_EXTERNAL_DISABLED: allowExternalExport is disabled in config')
      }
      if (args?.allow_external !== true) {
        throw new Error('EXPORT_PATH_FORBIDDEN: export outside dataDir/exports requires allow_external=true')
      }
    }
    if (fs.existsSync(target)) {
      throw new Error(`EXPORT_TARGET_EXISTS: refusing to overwrite ${target}`)
    }
    fs.mkdirSync(path.dirname(target), { recursive: true })
    const realExportDir = fs.realpathSync.native(exportDir)
    const realDataDir = fs.realpathSync.native(path.resolve(this.store.dataDir))
    const realParent = fs.realpathSync.native(path.dirname(target))
    const realUnderExport = realParent === realExportDir || realParent.startsWith(`${realExportDir}${path.sep}`)
    const realUnderData = realParent === realDataDir || realParent.startsWith(`${realDataDir}${path.sep}`)
    if (realUnderExport) {
      const realExportsSafe = realExportDir === realDataDir || realExportDir.startsWith(`${realDataDir}${path.sep}`)
      if (!realExportsSafe) throw new Error('EXPORT_PATH_FORBIDDEN: dataDir/exports resolves outside dataDir')
    } else if (realUnderData) {
      throw new Error(`EXPORT_PATH_FORBIDDEN: refusing to write inside dataDir: ${target}`)
    } else if (this.config.allowExternalExport !== true || args?.allow_external !== true) {
      throw new Error('EXPORT_PATH_FORBIDDEN: export outside dataDir/exports requires allowExternalExport and allow_external=true')
    }
    const payload = {
      exportedAt: now(),
      profile: this.store.data.profile,
      records: this.store.activeRecords(),
      projects: this.store.data.projects,
    }
    fs.writeFileSync(target, JSON.stringify(payload, null, 2), 'utf8')
    this.store.audit({
      action: 'export',
      layer: 'multi',
      result: 'ok',
      reason: '导出 Memex 记录与用户画像',
      after: target,
      actor: exec?.agent?.session?.id ? `session:${exec.agent.session.id}` : 'plugin',
    })
    return { ok: true, path: target, records: payload.records.length, profile: payload.profile.content.length }
  }

  #assertCanWrite(exec, action = 'write Memex memory') {
    if (isChildAgent(exec?.agent) && !this.config.subagentWrites) {
      throw new Error(`CHILD_AGENT_WRITE_FORBIDDEN: subagents cannot ${action}`)
    }
  }

  #resolveContent(args, existing, oldContent) {
    if (existing) {
      if (typeof args?.old_text === 'string' && typeof args?.new_text === 'string') {
        const first = oldContent.indexOf(args.old_text)
        if (first < 0) throw new Error('OLD_TEXT_NOT_FOUND: old_text was not found in the record')
        if (oldContent.indexOf(args.old_text, first + 1) >= 0) {
          throw new Error('OLD_TEXT_NOT_UNIQUE: old_text matches more than once')
        }
        return oldContent.slice(0, first) + args.new_text + oldContent.slice(first + args.old_text.length)
      }
      if (typeof args?.content === 'string') return args.content
      if (typeof args?.new_text === 'string') return args.new_text
      throw new Error('PATCH_CONTENT_REQUIRED: provide content or old_text/new_text')
    }
    if (typeof args?.content === 'string') return args.content
    if (typeof args?.new_text === 'string') return args.new_text
    throw new Error('CONTENT_REQUIRED: memex_patch requires content for a new record')
  }

  #validateLayerKind(layer, kind) {
    if (layer === 'L1' && !L1_KINDS.has(kind)) throw new Error(`BAD_KIND: L1 supports rule/index, got ${kind}`)
    if (layer === 'L2' && !L2_KINDS.has(kind)) throw new Error(`BAD_KIND: L2 supports fact/doc, got ${kind}`)
    if (layer === 'L3' && !L3_KINDS.has(kind)) throw new Error(`BAD_KIND: L3 supports sop/tool_ref, got ${kind}`)
    if (layer === 'project' && kind !== 'project') throw new Error(`BAD_KIND: project layer supports project, got ${kind}`)
  }

  #scopeFor(exec) {
    const session = exec?.agent?.session
    return resolveSessionScope({
      store: this.store,
      ctx: this.ctx,
      session,
      scopeGuard: this.config.scopeGuard !== false,
      pin: Boolean(session?.id) && !isChildAgent(exec?.agent),
    })
  }

  #requireScope(exec) {
    const scope = this.#scopeFor(exec)
    if (scope.mismatch && this.config.scopeGuard !== false) {
      throw new Error(
        `WORKSPACE_SCOPE_CHANGED: current workspace ${scope.current?.workspacePath || '(unknown)'} differs from the session-bound project ${scope.pinned?.workspacePath || '(unknown)'}; open a new session to switch project memory`,
      )
    }
    return scope
  }

  #validateScope(scope, layer, exec, existing, options = {}) {
    if (!/^(?:global|project:[\w\u4e00-\u9fff.-]+)$/.test(scope)) {
      throw new Error(`BAD_SCOPE: scope must be global or project:<id>, got ${scope}`)
    }
    if (layer === 'project' && !scope.startsWith('project:')) {
      throw new Error(`BAD_SCOPE: project layer requires project:<id> scope, got ${scope}`)
    }
    if (scope.startsWith('project:') && !options.allowProject) {
      const scopeInfo = this.#requireScope(exec)
      const workspace = scopeInfo.pinned?.workspacePath || scopeInfo.current?.workspacePath || ''
      if (workspace) {
        const expected = `project:${scopeInfo.pinned?.projectId || projectIdForPath(workspace)}`
        if (scope !== expected) {
          throw new Error(`BAD_SCOPE: project scope must match the current workspace (${expected})`)
        }
      } else if (!existing || existing.scope !== scope) {
        throw new Error('BAD_SCOPE: project scope requires a workspace-bound session')
      }
    }
  }

  #validateBudget(layer, kind, existing, newContent, scope, extraBytes = 0) {
    if (layer === 'L1') {
      const oldContent = existing ? String(existing.content ?? '') : ''
      const contentDelta = newContent.length - oldContent.length
      const oldProjected = this.store.renderIndex({ includeMeta: false, clipText: false }).text.length
      const newProjected = this.store.renderIndex({
        includeMeta: false,
        clipText: false,
        l1Override: existing
          ? { id: existing.id, content: newContent, add: false }
          : { content: newContent, add: true },
      }).text.length
      const projectionDelta = newProjected - oldProjected
      const delta = Math.max(contentDelta, projectionDelta)
      if (delta > this.config.l1MaxGrowth) {
        throw new Error(`L1_GROWTH: single patch grows L1 by ${delta} chars (max ${this.config.l1MaxGrowth})`)
      }
      if ((contentDelta > 0 || projectionDelta > 0) && newProjected > this.config.l1MaxChars) {
        throw new Error(`L1_LIMIT: L1 would be ${newProjected} chars (max ${this.config.l1MaxChars})`)
      }
      return
    }
    if (layer === 'L2') {
      if (kind === 'doc' && newContent.length > this.config.maxDocChars) {
        throw new Error(`DOC_LIMIT: doc is ${newContent.length} chars (max ${this.config.maxDocChars})`)
      }
      let bytes = Buffer.byteLength(newContent, 'utf8') + (extraBytes ?? 0)
      for (const record of this.store.activeRecords('L2')) {
        if (record.id === existing?.id || record.scope !== scope) continue
        bytes += Buffer.byteLength(String(record.content ?? ''), 'utf8')
        bytes += Buffer.byteLength(JSON.stringify({ tags: record.tags ?? [], triggers: record.triggers ?? [], evidence: record.evidence ?? [] }), 'utf8')
      }
      if (bytes > this.config.l2MaxBytes) {
        throw new Error(`L2_LIMIT: L2 scope ${scope} would be ${bytes} bytes (max ${this.config.l2MaxBytes})`)
      }
      return
    }
    if (layer === 'project') {
      let chars = newContent.length + (extraBytes ?? 0)
      for (const record of this.store.activeRecords('project')) {
        if (record.id === existing?.id || record.scope !== scope) continue
        chars += String(record.content ?? '').length
        chars += JSON.stringify({ tags: record.tags ?? [], triggers: record.triggers ?? [], evidence: record.evidence ?? [] }).length
      }
      if (chars > this.config.projectMaxChars) {
        throw new Error(`PROJECT_LIMIT: project scope ${scope} would be ${chars} chars (max ${this.config.projectMaxChars})`)
      }
      return
    }
    if (layer === 'L3') {
      if (kind === 'tool_ref') {
        const name = newContent.trim()
        if (!name) throw new Error('TOOL_REF_REQUIRED: tool_ref content must be a tool name')
        if (this.ctx?.tools?.get && !this.ctx.tools.get(name)) {
          throw new Error(`TOOL_NOT_FOUND: no registered DSH tool named ${name}`)
        }
        return
      }
      const lines = newContent.split('\n').length
      if (lines > this.config.l3MaxLines) {
        throw new Error(`L3_LINES: SOP has ${lines} lines (max ${this.config.l3MaxLines})`)
      }
      if (newContent.length > this.config.l3MaxChars) {
        throw new Error(`L3_CHARS: SOP has ${newContent.length} chars (max ${this.config.l3MaxChars})`)
      }
    }
  }
}
