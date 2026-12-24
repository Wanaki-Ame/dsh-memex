import path from 'node:path'
import { normalizePathKey, projectIdForPath } from './util.js'

export const DEFAULT_REMINDER = {
  enabled: true,
  onTurnEnd: true,
  remindersPerTurn: 1,
  everySteps: 15,
  minSteps: 10,
  projects: [],
}

function clampInt(value, min, max, fallback) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.max(min, Math.min(max, Math.trunc(n)))
}

function normalizePerTurn(raw, fallback = 1) {
  if (raw?.remindersPerTurn !== undefined && raw?.remindersPerTurn !== null && raw?.remindersPerTurn !== '') {
    return clampInt(raw.remindersPerTurn, 0, 100, fallback)
  }
  // Backward compatibility: old oncePerConversation=true => 1 per user turn; false => unlimited.
  if (typeof raw?.oncePerConversation === 'boolean') return raw.oncePerConversation ? 1 : 0
  return fallback
}

function normalizeProject(raw) {
  if (!raw || typeof raw !== 'object') return null
  const workspacePath = typeof raw.workspacePath === 'string' && raw.workspacePath.trim()
    ? path.resolve(raw.workspacePath.trim())
    : ''
  const projectId = typeof raw.projectId === 'string' ? raw.projectId.trim() : ''
  if (!workspacePath && !projectId) return null
  const out = {}
  if (workspacePath) out.workspacePath = workspacePath
  if (projectId) out.projectId = projectId
  if (typeof raw.enabled === 'boolean') out.enabled = raw.enabled
  if (typeof raw.onTurnEnd === 'boolean') out.onTurnEnd = raw.onTurnEnd
  if (raw.remindersPerTurn !== undefined || typeof raw.oncePerConversation === 'boolean') {
    out.remindersPerTurn = normalizePerTurn(raw)
  }
  if (raw.everySteps !== undefined && raw.everySteps !== null && raw.everySteps !== '') {
    out.everySteps = clampInt(raw.everySteps, 0, 1000, DEFAULT_REMINDER.everySteps)
  }
  if (raw.minSteps !== undefined && raw.minSteps !== null && raw.minSteps !== '') {
    out.minSteps = clampInt(raw.minSteps, 0, 1000, DEFAULT_REMINDER.minSteps)
  }
  return out
}

export function normalizeReminderSettings(raw) {
  const input = raw && typeof raw === 'object' ? raw : {}
  const projects = Array.isArray(input.projects)
    ? input.projects.map(normalizeProject).filter(Boolean)
    : []
  return {
    enabled: input.enabled !== false,
    onTurnEnd: input.onTurnEnd !== false,
    remindersPerTurn: normalizePerTurn(input),
    everySteps: clampInt(input.everySteps, 0, 1000, DEFAULT_REMINDER.everySteps),
    minSteps: clampInt(input.minSteps, 0, 1000, DEFAULT_REMINDER.minSteps),
    projects,
  }
}

export function resolveReminderSettings(config, store) {
  const override = store?.getReminderOverride?.()
  return normalizeReminderSettings(override ?? config?.reminder)
}

export function resolveProjectIdentity(ctx, session) {
  const wd = ctx?.get?.('workingDirectory') ?? ctx?.workingDirectory
  const workspacePath = (wd && typeof wd.get === 'function' && session ? wd.get(session) : undefined)
    || session?.header?.cwd
    || ''
  if (!workspacePath) return { workspacePath: '', projectId: '' }
  const resolved = path.resolve(String(workspacePath))
  return { workspacePath: resolved, projectId: projectIdForPath(resolved) }
}

export function resolveEffectiveReminder(settings, project) {
  const base = {
    enabled: settings.enabled,
    onTurnEnd: settings.onTurnEnd,
    remindersPerTurn: settings.remindersPerTurn,
    everySteps: settings.everySteps,
    minSteps: settings.minSteps,
  }
  const match = (settings.projects ?? []).find(item => (
    (project?.projectId && item.projectId === project.projectId)
    || (project?.workspacePath && item.workspacePath && normalizePathKey(item.workspacePath) === normalizePathKey(project.workspacePath))
  ))
  if (!match) return { ...base, matched: false, projectId: project?.projectId ?? '', workspacePath: project?.workspacePath ?? '' }
  const merged = { ...base }
  for (const key of ['enabled', 'onTurnEnd', 'remindersPerTurn', 'everySteps', 'minSteps']) {
    if (match[key] !== undefined) merged[key] = match[key]
  }
  return { ...merged, matched: true, projectId: project?.projectId ?? '', workspacePath: project?.workspacePath ?? '' }
}

export function shouldRemindOnTurnEnd(state, effective, currentTurn) {
  if (!effective.enabled || !effective.onTurnEnd) return false
  if (limitReached(state, effective)) return false
  if (!state || state.pendingTurnEnd) return false
  if ((state.turnSteps ?? 0) < effective.minSteps) return false
  if (!state.turnHadToolResult) return false
  if (state.lastMemoryAt && state.turnStartedAt && state.lastMemoryAt >= state.turnStartedAt) return false
  return true
}

export function shouldRemindBySteps(state, effective) {
  if (!effective.enabled || effective.everySteps <= 0) return false
  if (limitReached(state, effective)) return false
  const threshold = Math.max(effective.everySteps, effective.minSteps)
  return (state?.stepsSinceReminder ?? 0) >= threshold
}

function limitReached(state, effective) {
  const limit = Number(effective?.remindersPerTurn ?? 1)
  if (limit <= 0) return false
  return Number(state?.remindersThisTurn ?? 0) >= limit
}

export function buildReminderText({ reason, steps = 0, turnSteps = 0 }) {
  const prefix = reason === 'turn-end'
    ? `任务已完成（本轮 ${turnSteps} 个步骤）`
    : `本任务已进行 ${steps} 个步骤`
  return `[Memex] ${prefix}。请检查是否产生了可复用、已验证的知识：\n`
    + `1. 若本轮有可复用结论，先在回复中单独写一行显式标记：\`事实: ...\`（规则/决定/SOP/注意/结论 同理）；没有标记 memex_distill 不会提取；\n`
    + `2. 调用 memex_distill 提取候选；返回内容包含 evidence 和可直接传入 memex_commit 的 candidates JSON（triggers 可按需修改）；\n`
    + `3. 审阅后调用 memex_commit 提交 L2/L3；没有可复用内容就忽略本提醒，不要为了满足提醒而写记忆。\n`
    + `提醒本身不会自动写入记忆。`
}
