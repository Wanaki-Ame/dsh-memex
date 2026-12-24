import { normalizeReminderSettings, resolveReminderSettings } from './reminder.js'
import { describeProvenance } from './provenance.js'

const MAX_BODY_BYTES = 1024 * 1024
const TOO_LARGE = Symbol('too-large')

function writeJson(res, status, payload) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(payload))
}

async function readJson(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buffer.length
    if (size > MAX_BODY_BYTES) return TOO_LARGE
    chunks.push(buffer)
  }
  if (size === 0) return {}
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return parsed
  } catch {
    return null
  }
}

function statePayload(store, config, params = {}) {
  const recallLogAll = Array.isArray(store.data?.meta?.recallLog) ? store.data.meta.recallLog : []
  const recallCounts = new Map()
  const recallLast = new Map()
  for (const entry of recallLogAll) {
    const ts = Number(entry?.ts) || 0
    for (const item of entry?.items ?? []) {
      const id = String(item?.id ?? '')
      if (!id) continue
      recallCounts.set(id, (recallCounts.get(id) ?? 0) + 1)
      if (ts > (recallLast.get(id) ?? 0)) recallLast.set(id, ts)
    }
  }
  const allRecords = store.records().map(record => {
    const provenance = describeProvenance(record, {
      maxEvidence: 2,
      quoteChars: config.sourceEvidenceChars ?? 160,
      includeQuote: true,
    })
    return {
      ...record,
      provenance,
      source: provenance.source,
      sourceLabel: provenance.sourceLabel,
      evidenceStatus: provenance.evidenceStatus,
      recallCount: recallCounts.get(record.id) ?? 0,
      lastRecalledAt: recallLast.get(record.id) ?? 0,
    }
  })
  const data = store.data
  const allWorking = Object.entries(data.working ?? {})
    .map(([sessionId, state]) => ({ sessionId, ...state }))
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
  const allAudit = (data.audit ?? []).slice().reverse()
  const intParam = (value, fallback, max) => {
    const n = Number(value)
    if (!Number.isFinite(n)) return fallback
    return Math.max(0, Math.min(max, Math.trunc(n)))
  }
  const recordOffset = intParam(params.recordOffset, 0, Number.MAX_SAFE_INTEGER)
  const recordLimit = params.recordLimit === undefined
    ? Math.max(1, allRecords.length)
    : Math.max(1, intParam(params.recordLimit, config.stateRecordLimit, Math.max(1000, config.stateRecordLimit)))
  const workingOffset = intParam(params.workingOffset, 0, Number.MAX_SAFE_INTEGER)
  const workingLimit = params.workingLimit === undefined
    ? Math.max(1, allWorking.length)
    : Math.max(1, intParam(params.workingLimit, config.stateWorkingLimit, Math.max(1000, config.stateWorkingLimit)))
  const auditOffset = intParam(params.auditOffset, 0, Number.MAX_SAFE_INTEGER)
  const auditLimit = params.auditLimit === undefined
    ? Math.max(1, allAudit.length)
    : Math.max(1, intParam(params.auditLimit, config.stateAuditLimit, Math.max(1000, config.stateAuditLimit)))
  const recallOffset = intParam(params.recallOffset, 0, Number.MAX_SAFE_INTEGER)
  const recallLimit = params.recallLimit === undefined
    ? Math.max(1, config.stateRecallLimit ?? 20)
    : Math.max(1, intParam(params.recallLimit, config.stateRecallLimit ?? 20, 200))
  const records = allRecords.slice(recordOffset, recordOffset + recordLimit)
  const working = allWorking.slice(workingOffset, workingOffset + workingLimit)
  const audit = allAudit.slice(auditOffset, auditOffset + auditLimit)
  const projects = Object.entries(data.projects ?? {}).map(([projectId, state]) => ({ projectId, ...state }))
  const recallPage = store.getRecallLog({ offset: recallOffset, limit: recallLimit })
  const dreamLog = [...(data.meta?.dreamLog ?? [])].sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0))
  const lastDream = dreamLog[0] ?? null
  return {
    ok: true,
    status: store.status(),
    profile: {
      content: String(data.profile?.content ?? ''),
      version: data.profile?.version ?? 0,
      updatedAt: data.profile?.updatedAt ?? null,
    },
    records,
    recordTotal: allRecords.length,
    recordOffset,
    recordLimit,
    working,
    workingTotal: allWorking.length,
    workingOffset,
    workingLimit,
    projects,
    audit,
    auditTotal: allAudit.length,
    auditOffset,
    auditLimit,
    recallLog: recallPage.entries,
    recallTotal: recallPage.total,
    recallOffset,
    recallLimit,
    dream: {
      enabled: config.dreamingEnabled !== false,
      autoRun: config.dreamingAutoRun !== false,
      mode: config.dreamingMode === 'suggest' ? 'suggest' : 'safe',
      lastDreamAt: Number(data.meta?.lastDreamAt) || 0,
      lastRun: lastDream,
      logTotal: dreamLog.length,
      logLimit: config.dreamLogLimit ?? 20,
    },
    dreamLog: dreamLog.slice(0, Math.max(1, config.dreamLogLimit ?? 20)),
    metrics: store.metrics(),
    reminder: {
      settings: resolveReminderSettings(config, store),
      defaults: normalizeReminderSettings(config.reminder),
      source: store.getReminderOverride() ? 'store' : 'config',
    },
    config: {
      dataDir: config.dataDir,
      profileMaxChars: config.profileMaxChars,
      l1MaxChars: config.l1MaxChars,
      staleDays: config.staleDays,
      dreamingEnabled: config.dreamingEnabled !== false,
      dreamingAutoRun: config.dreamingAutoRun !== false,
      dreamingMode: config.dreamingMode === 'suggest' ? 'suggest' : 'safe',
      dreamingAutoEnrich: config.dreamingAutoEnrich !== false,
      dreamingAutoArchiveStale: config.dreamingAutoArchiveStale === true,
    },
  }
}

function uiExec() {
  return { agent: { session: { id: 'memex-ui' } } }
}

export function createWebApiHandler({ store, kernel, config, logger }) {
  const exec = uiExec()
  return async function handle(req, res) {
    try {
      const [rawPath, search = ''] = (req.url ?? '/').split('?')
      const path = rawPath.replace(/\/+$/, '') || '/'
      const method = req.method ?? 'GET'

      if (path.endsWith('/state')) {
        if (method !== 'GET') {
          writeJson(res, 405, { ok: false, error: { code: 'method-not-allowed', message: `${method} is not supported` } })
          return
        }
        writeJson(res, 200, statePayload(store, config, Object.fromEntries(new URLSearchParams(search))))
        return
      }

      if (path.endsWith('/dream')) {
        if (method !== 'POST') {
          writeJson(res, 405, { ok: false, error: { code: 'method-not-allowed', message: `${method} is not supported` } })
          return
        }
        const body = await readJson(req)
        if (body === TOO_LARGE) {
          writeJson(res, 413, { ok: false, error: { code: 'payload-too-large', message: '请求体过大' } })
          return
        }
        if (body === null || typeof body !== 'object' || Array.isArray(body)) {
          writeJson(res, 400, { ok: false, error: { code: 'bad-request', message: '请求体必须是 JSON 对象' } })
          return
        }
        writeJson(res, 200, kernel.dream({
          dry_run: body.dryRun !== false,
          ...(body.max_ops !== undefined ? { max_ops: body.max_ops } : {}),
        }, exec))
        return
      }

      if (path.endsWith('/profile')) {
        if (method === 'DELETE') {
          writeJson(res, 200, kernel.clearProfile(exec))
          return
        }
        if (method !== 'POST') {
          writeJson(res, 405, { ok: false, error: { code: 'method-not-allowed', message: `${method} is not supported` } })
          return
        }
        const body = await readJson(req)
        if (body === TOO_LARGE) {
          writeJson(res, 413, { ok: false, error: { code: 'payload-too-large', message: '请求体过大' } })
          return
        }
        if (body === null || typeof body !== 'object' || Array.isArray(body)) {
          writeJson(res, 400, { ok: false, error: { code: 'bad-request', message: '请求体必须是 JSON 对象' } })
          return
        }
        const content = String(body.content ?? '')
        const result = content.trim() === ''
          ? kernel.clearProfile(exec)
          : kernel.profile({
              action: 'replace',
              content,
              reason: typeof body.reason === 'string' && body.reason.trim() ? body.reason : '用户在 Memex 面板手动编辑用户画像',
              approved: true,
              ...(typeof body.expectedVersion === 'number' ? { expectedVersion: body.expectedVersion } : {}),
            }, exec)
        writeJson(res, 200, result)
        return
      }

      if (path.endsWith('/reminder')) {
        if (method === 'GET') {
          writeJson(res, 200, {
            ok: true,
            settings: resolveReminderSettings(config, store),
            defaults: normalizeReminderSettings(config.reminder),
            source: store.getReminderOverride() ? 'store' : 'config',
          })
          return
        }
        if (method === 'DELETE') {
          store.clearReminderOverride()
          store.audit({
            action: 'reminder',
            layer: 'config',
            result: 'ok',
            reason: '恢复插件默认提醒设置',
            actor: 'session:memex-ui',
          })
          writeJson(res, 200, {
            ok: true,
            settings: resolveReminderSettings(config, store),
            defaults: normalizeReminderSettings(config.reminder),
            source: 'config',
          })
          return
        }
        if (method !== 'POST') {
          writeJson(res, 405, { ok: false, error: { code: 'method-not-allowed', message: `${method} is not supported` } })
          return
        }
        const body = await readJson(req)
        if (body === TOO_LARGE) {
          writeJson(res, 413, { ok: false, error: { code: 'payload-too-large', message: '请求体过大' } })
          return
        }
        if (body === null || typeof body !== 'object' || Array.isArray(body)) {
          writeJson(res, 400, { ok: false, error: { code: 'bad-request', message: '请求体必须是 JSON 对象' } })
          return
        }
        const settings = normalizeReminderSettings(body.settings ?? body)
        store.setReminderOverride(settings)
        store.audit({
          action: 'reminder',
          layer: 'config',
          result: 'ok',
          reason: '更新提醒设置',
          after: JSON.stringify({ enabled: settings.enabled, onTurnEnd: settings.onTurnEnd, remindersPerTurn: settings.remindersPerTurn, everySteps: settings.everySteps, minSteps: settings.minSteps, projects: settings.projects.length }),
          actor: 'session:memex-ui',
        })
        writeJson(res, 200, {
          ok: true,
          settings: resolveReminderSettings(config, store),
          defaults: normalizeReminderSettings(config.reminder),
          source: 'store',
        })
        return
      }

      if (path.endsWith('/records')) {
        if (method !== 'POST') {
          writeJson(res, 405, { ok: false, error: { code: 'method-not-allowed', message: `${method} is not supported` } })
          return
        }
        const body = await readJson(req)
        if (body === TOO_LARGE) {
          writeJson(res, 413, { ok: false, error: { code: 'payload-too-large', message: '请求体过大' } })
          return
        }
        if (body === null || typeof body !== 'object' || Array.isArray(body)) {
          writeJson(res, 400, { ok: false, error: { code: 'bad-request', message: '请求体必须是 JSON 对象' } })
          return
        }
        const id = typeof body.id === 'string' ? body.id.trim() : ''
        const existing = id ? store.getRecord(id) : undefined
        if (id && !existing) {
          writeJson(res, 404, { ok: false, error: { code: 'not-found', message: `没有这条记忆：${id}` } })
          return
        }
        const content = String(body.content ?? '')
        if (content.trim() === '') {
          writeJson(res, 400, { ok: false, error: { code: 'content-required', message: '记忆内容不能为空' } })
          return
        }
        const layer = existing?.layer ?? body.layer
        const kind = existing?.kind ?? body.kind
        const source = existing
          ? (['user', 'import', 'distill'].includes(existing.source) ? existing.source : 'user')
          : 'user'
        const trustedSource = source === 'user' || source === 'import' ? source : undefined
        const result = kernel.patch({
          ...(existing ? { id: existing.id, evidence: existing.evidence ?? [] } : {}),
          editedBy: 'memex-ui',
          layer,
          kind,
          title: typeof body.title === 'string' ? body.title : existing?.title,
          content,
          reason: typeof body.reason === 'string' && body.reason.trim() ? body.reason : '用户在 Memex 面板手动编辑',
          source,
          dry_run: false,
        }, exec, { trustedSource, allowProject: existing?.layer === 'project' })
        writeJson(res, 200, result)
        return
      }

      const recordMatch = path.match(/\/records\/([^/]+)$/)
      if (recordMatch) {
        if (method !== 'DELETE') {
          writeJson(res, 405, { ok: false, error: { code: 'method-not-allowed', message: `${method} is not supported` } })
          return
        }
        const id = decodeURIComponent(recordMatch[1])
        writeJson(res, 200, kernel.deleteRecord(id, exec))
        return
      }

      writeJson(res, 404, { ok: false, error: { code: 'not-found', message: `未知路由：${path}` } })
    } catch (error) {
      const message = error?.message ?? String(error)
      logger?.warn?.(`memex web api: ${message}`)
      writeJson(res, 400, { ok: false, error: { code: 'request-failed', message } })
    }
  }
}

export function registerWebApi(ctx, deps) {
  const webServer = deps.webServer ?? ctx.webServer ?? ctx.get?.('webServer')
  if (!webServer || typeof webServer.register !== 'function') return false
  const handler = createWebApiHandler(deps)
  ctx.effect(() => webServer.register({
    kind: 'prefix',
    path: '/memex/api',
    auth: 'required',
    handler,
  }))
  return true
}
