import path from 'node:path'
import { normalizePathKey, projectIdForPath } from './util.js'

export const DEFAULT_REMINDER = {
  enabled: true,
  onTurnEnd: true,
  oncePerConversation: true,
  everySteps: 15,
  minSteps: 10,
  projects: [],
}

function clampInt(value, min, max, fallback) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.max(min, Math.min(max, Math.trunc(n)))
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
  if (typeof raw.oncePerConversation === 'boolean') out.oncePerConversation = raw.oncePerConversation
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
    oncePerConversation: input.oncePerConversation !== false,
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
    oncePerConversation: settings.oncePerConversation,
    everySteps: settings.everySteps,
    minSteps: settings.minSteps,
  }
  const match = (settings.projects ?? []).find(item => (
    (project?.projectId && item.projectId === project.projectId)
    || (project?.workspacePath && item.workspacePath && normalizePathKey(item.workspacePath) === normalizePathKey(project.workspacePath))
  ))
  if (!match) return { ...base, matched: false, projectId: project?.projectId ?? '', workspacePath: project?.workspacePath ?? '' }
  const merged = { ...base }
  for (const key of ['enabled', 'onTurnEnd', 'oncePerConversation', 'everySteps', 'minSteps']) {
    if (match[key] !== undefined) merged[key] = match[key]
  }
  return { ...merged, matched: true, projectId: project?.projectId ?? '', workspacePath: project?.workspacePath ?? '' }
}

export function shouldRemindOnTurnEnd(state, effective, currentTurn) {
  if (!effective.enabled || !effective.onTurnEnd) return false
  if (effective.oncePerConversation && state?.remindedOnce) return false
  if (!state || state.pendingTurnEnd) return false
  if (state.lastReminderTurn && state.lastReminderTurn === currentTurn) return false
  if (state.lastReminderAt && state.turnStartedAt && state.lastReminderAt >= state.turnStartedAt) return false
  if ((state.turnSteps ?? 0) < effective.minSteps) return false
  if (!state.turnHadToolResult) return false
  if (state.lastMemoryAt && state.turnStartedAt && state.lastMemoryAt >= state.turnStartedAt) return false
  return true
}

export function shouldRemindBySteps(state, effective) {
  if (!effective.enabled || effective.everySteps <= 0) return false
  if (effective.oncePerConversation && state?.remindedOnce) return false
  const threshold = Math.max(effective.everySteps, effective.minSteps)
  return (state?.stepsSinceReminder ?? 0) >= threshold
}

export function buildReminderText({ reason, steps = 0, turnSteps = 0 }) {
  const prefix = reason === 'turn-end'
    ? `任务已完成（本轮 ${turnSteps} 个步骤）`
    : `本任务已进行 ${steps} 个步骤`
  return `[Memex] ${prefix}。请检查是否产生了可复用、已验证的知识：\n1. 调用 memex_distill 提取候选；\n2. 审阅后调用 memex_commit 提交 L2/L3，或用 memex_patch 直接写入；\n3. 没有可复用内容就忽略本提醒，不要为了满足提醒而写记忆。`
}
