import { normalizeReminderSettings, resolveReminderSettings } from './reminder.js'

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

function statePayload(store, config) {
  const data = store.data
  const records = store.records().map(record => ({ ...record }))
  const working = Object.entries(data.working ?? {}).map(([sessionId, state]) => ({ sessionId, ...state }))
  const projects = Object.entries(data.projects ?? {}).map(([projectId, state]) => ({ projectId, ...state }))
  return {
    ok: true,
    status: store.status(),
    profile: {
      content: String(data.profile?.content ?? ''),
      version: data.profile?.version ?? 0,
      updatedAt: data.profile?.updatedAt ?? null,
    },
    records,
    working,
    projects,
    audit: store.recentAudit(50).slice().reverse(),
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
        writeJson(res, 200, statePayload(store, config))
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
        }, exec, { trustedSource })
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
