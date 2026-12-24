import os from 'node:os'
import path from 'node:path'
import { DEFAULT_REMINDER, normalizeReminderSettings } from './reminder.js'

export const DEFAULTS = {
  dataDir: '',
  profileMaxChars: 1500,
  l1MaxChars: 3000,
  l1MaxGrowth: 20,
  l2MaxBytes: 30720,
  projectMaxChars: 8000,
  l3MaxLines: 100,
  l3MaxChars: 10240,
  maxDocChars: 200000,
  importMaxBytes: 2 * 1024 * 1024,
  maxReadChars: 12000,
  searchMaxResults: 20,
  staleDays: 90,
  reminder: DEFAULT_REMINDER,
  injectDirtyHint: true,
  requireEvidence: true,
  requireApprovalForProfile: true,
  profileApproval: 'host',
  subagentWrites: false,
  auditRetention: 10000,
  workingMaxChars: 2000,
  workingMaxSessions: 50,
  workingTtlDays: 30,
  workingCaptureSummary: false,
  stateRecordLimit: 200,
  stateWorkingLimit: 20,
  stateAuditLimit: 50,
  lockTimeoutMs: 3000,
  lockStaleMs: 600000,
  allowExternalExport: false,
  l2CatalogEnabled: true,
  l2CatalogMaxItems: 12,
  l2CatalogMaxChars: 400,
  l2CatalogSectionOrder: 0,
  l2CatalogIncludeId: true,
  recallEnabled: true,
  recallMaxItems: 3,
  recallMaxChars: 600,
  recallSnippetChars: 120,
  recallMinScore: 3,
  recallContextChars: 2000,
  recallMaxPerTurn: 2,
  recallSkipChild: false,
  profileSectionOrder: 0,
  indexSectionOrder: 0,
  enabled: true,
}

export function resolveConfig(raw) {
  const cfg = { ...DEFAULTS, ...(raw && typeof raw === 'object' ? raw : {}) }
  const dataDir = typeof cfg.dataDir === 'string' && cfg.dataDir.trim() !== ''
    ? cfg.dataDir
    : path.join(os.homedir(), '.dsh', 'memex')
  return {
    ...cfg,
    dataDir: path.resolve(dataDir),
    profileMaxChars: clampInt(cfg.profileMaxChars, 100, 4000, DEFAULTS.profileMaxChars),
    l1MaxChars: clampInt(cfg.l1MaxChars, 200, 5000, DEFAULTS.l1MaxChars),
    l1MaxGrowth: clampInt(cfg.l1MaxGrowth, 0, 200, DEFAULTS.l1MaxGrowth),
    l2MaxBytes: clampInt(cfg.l2MaxBytes, 1024, 1024 * 1024, DEFAULTS.l2MaxBytes),
    projectMaxChars: clampInt(cfg.projectMaxChars, 200, 100000, DEFAULTS.projectMaxChars),
    l3MaxLines: clampInt(cfg.l3MaxLines, 1, 1000, DEFAULTS.l3MaxLines),
    l3MaxChars: clampInt(cfg.l3MaxChars, 200, 100000, DEFAULTS.l3MaxChars),
    maxDocChars: clampInt(cfg.maxDocChars, 1000, 2000000, DEFAULTS.maxDocChars),
    importMaxBytes: clampInt(cfg.importMaxBytes, 1024, 50 * 1024 * 1024, DEFAULTS.importMaxBytes),
    maxReadChars: clampInt(cfg.maxReadChars, 200, 100000, DEFAULTS.maxReadChars),
    searchMaxResults: clampInt(cfg.searchMaxResults, 1, 100, DEFAULTS.searchMaxResults),
    staleDays: clampInt(cfg.staleDays, 1, 3650, DEFAULTS.staleDays),
    reminder: normalizeReminderSettings(cfg.reminder),
    auditRetention: clampInt(cfg.auditRetention, 50, 100000, DEFAULTS.auditRetention),
    workingMaxChars: clampInt(cfg.workingMaxChars, 200, 20000, DEFAULTS.workingMaxChars),
    workingMaxSessions: clampInt(cfg.workingMaxSessions, 1, 1000, DEFAULTS.workingMaxSessions),
    workingTtlDays: clampInt(cfg.workingTtlDays, 0, 3650, DEFAULTS.workingTtlDays),
    workingCaptureSummary: cfg.workingCaptureSummary === true,
    stateRecordLimit: clampInt(cfg.stateRecordLimit, 20, 1000, DEFAULTS.stateRecordLimit),
    stateWorkingLimit: clampInt(cfg.stateWorkingLimit, 1, 100, DEFAULTS.stateWorkingLimit),
    stateAuditLimit: clampInt(cfg.stateAuditLimit, 1, 200, DEFAULTS.stateAuditLimit),
    lockTimeoutMs: clampInt(cfg.lockTimeoutMs, 100, 60000, DEFAULTS.lockTimeoutMs),
    lockStaleMs: clampInt(cfg.lockStaleMs, 1000, 24 * 60 * 60 * 1000, DEFAULTS.lockStaleMs),
    allowExternalExport: cfg.allowExternalExport === true,
    l2CatalogEnabled: cfg.l2CatalogEnabled !== false,
    l2CatalogMaxItems: clampInt(cfg.l2CatalogMaxItems, 1, 50, DEFAULTS.l2CatalogMaxItems),
    l2CatalogMaxChars: clampInt(cfg.l2CatalogMaxChars, 100, 5000, DEFAULTS.l2CatalogMaxChars),
    l2CatalogSectionOrder: clampInt(cfg.l2CatalogSectionOrder, 0, 100000, 0),
    l2CatalogIncludeId: cfg.l2CatalogIncludeId !== false,
    recallEnabled: cfg.recallEnabled !== false,
    recallMaxItems: clampInt(cfg.recallMaxItems, 1, 10, DEFAULTS.recallMaxItems),
    recallMaxChars: clampInt(cfg.recallMaxChars, 100, 5000, DEFAULTS.recallMaxChars),
    recallSnippetChars: clampInt(cfg.recallSnippetChars, 20, 500, DEFAULTS.recallSnippetChars),
    recallMinScore: clampInt(cfg.recallMinScore, 0, 100, DEFAULTS.recallMinScore),
    recallContextChars: clampInt(cfg.recallContextChars, 100, 20000, DEFAULTS.recallContextChars),
    recallMaxPerTurn: clampInt(cfg.recallMaxPerTurn, 1, 20, DEFAULTS.recallMaxPerTurn),
    recallSkipChild: cfg.recallSkipChild === true,
    profileApproval: cfg.profileApproval === 'host' ? 'host' : 'arg',
    profileSectionOrder: clampInt(cfg.profileSectionOrder, 0, 100000, 0),
    indexSectionOrder: clampInt(cfg.indexSectionOrder, 0, 100000, 0),
  }
}

function clampInt(value, min, max, fallback) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.max(min, Math.min(max, Math.trunc(n)))
}
