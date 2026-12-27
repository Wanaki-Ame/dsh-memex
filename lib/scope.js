import path from 'node:path'
import { normalizePathKey, projectIdForPath } from './util.js'

export function resolveProjectIdentity(ctx, session) {
  const wd = ctx?.get?.('workingDirectory') ?? ctx?.workingDirectory
  const workspacePath = (wd && typeof wd.get === 'function' && session ? wd.get(session) : undefined)
    || session?.header?.cwd
    || ''
  if (!workspacePath) return { workspacePath: '', projectId: '' }
  const resolved = path.resolve(String(workspacePath))
  return { workspacePath: resolved, projectId: projectIdForPath(resolved) }
}

export function sameProjectIdentity(a, b) {
  const aPath = a?.workspacePath ? normalizePathKey(a.workspacePath) : ''
  const bPath = b?.workspacePath ? normalizePathKey(b.workspacePath) : ''
  if (aPath && bPath) return aPath === bPath
  if (a?.projectId && b?.projectId) return a.projectId === b.projectId
  return false
}

export function scopeMismatchNotice() {
  return '[Memex] 当前工作目录已与会话绑定的项目不一致；项目级记忆已暂停，请新开会话切换项目（global 记忆不受影响）。'
}

/**
 * Resolve the current project identity and keep the first one seen in a
 * session pinned in store.sessionScopes (independent of working TTL/capacity).
 * With scopeGuard disabled, follow the current workspace and refresh the pin so
 * re-enabling the guard later pins the then-current project.
 */
export function resolveSessionScope({
  store,
  ctx,
  session,
  scopeGuard = true,
  pin = true,
} = {}) {
  const current = resolveProjectIdentity(ctx, session)
  const sessionId = session?.id
  if (scopeGuard === false) {
    let refreshed = null
    if (pin && sessionId && current.workspacePath && typeof store?.pinScope === 'function') {
      refreshed = store.pinScope(sessionId, current)
    }
    const resolved = refreshed ?? current
    return {
      current,
      pinned: resolved,
      match: true,
      mismatch: false,
      bound: Boolean(resolved?.workspacePath || resolved?.projectId),
      notice: '',
    }
  }

  let pinned = sessionId && typeof store?.getPinnedScope === 'function'
    ? store.getPinnedScope(sessionId)
    : null
  if (!pinned || (!pinned.workspacePath && !pinned.projectId)) {
    if (pin && sessionId && current.workspacePath && typeof store?.pinScope === 'function') {
      pinned = store.pinScope(sessionId, current)
    } else {
      pinned = current
    }
  }
  const mismatch = Boolean(
    pinned?.workspacePath
    && current.workspacePath
    && !sameProjectIdentity(pinned, current),
  )
  return {
    current,
    pinned,
    match: !mismatch,
    mismatch,
    bound: Boolean(pinned?.workspacePath || pinned?.projectId),
    notice: mismatch ? scopeMismatchNotice() : '',
  }
}
