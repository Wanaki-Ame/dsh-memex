import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { MEMEX_DATA_NOTICE, checksum, clip, normalizePathKey, now, projectIdForPath, redactSecrets, skillNameForRecord, slugify } from './util.js'
import { extractTerms, scoreRecord } from './recall.js'
import { oneLine } from './provenance.js'
import { matchedSnippet } from './snippet.js'

const EMPTY_STORE = () => ({
  schemaVersion: 1,
  profile: { content: '', version: 0, updatedAt: 0 },
  records: [],
  working: {},
  sessionScopes: {},
  projects: {},
  audit: [],
  meta: {
    indexVersion: 1,
    reminder: null,
    lastDistill: 0,
    lastCleanup: 0,
    recallLog: [],
    dreamLog: [],
    lastDreamAt: 0,
    lastDreamIndexVersion: 0,
    metrics: { patches: 0, profiles: 0, reads: 0, searches: 0, distills: 0, commits: 0, imports: 0, cleanups: 0, recalls: 0, dreams: 0, dreamOps: 0 },
  },
})

const emptyReminder = () => ({
  stepsSinceReminder: 0,
  turnSteps: 0,
  turnHadToolResult: false,
  turnStartedAt: 0,
  currentTurn: 0,
  pendingTurnEnd: false,
  pendingTurnEndSteps: 0,
  remindedOnce: false,
  remindersThisTurn: 0,
  lastReminderAt: 0,
  lastReminderTurn: 0,
  lastMemoryAt: 0,
})

function isStoreShape(value) {
  return Boolean(value)
    && typeof value === 'object'
    && !Array.isArray(value)
    && (value.records === undefined || Array.isArray(value.records))
    && (value.working === undefined || (value.working && typeof value.working === 'object' && !Array.isArray(value.working)))
    && (value.sessionScopes === undefined || (value.sessionScopes && typeof value.sessionScopes === 'object' && !Array.isArray(value.sessionScopes)))
    && (value.projects === undefined || (value.projects && typeof value.projects === 'object' && !Array.isArray(value.projects)))
    && (value.audit === undefined || Array.isArray(value.audit))
    && (value.profile === undefined || (value.profile && typeof value.profile === 'object' && !Array.isArray(value.profile)))
}

const clone = (value) => structuredClone(value)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

function auditKey(entry) {
  return JSON.stringify(entry ?? null)
}

function isEmptyWorkingSession(state, nowMs) {
  if (!state || state.keyInfo || state.summary || state.dirty) return false
  const reminder = state.reminder ?? {}
  const hasActivity = Number(reminder.stepsSinceReminder) > 0
    || Number(reminder.turnSteps) > 0
    || Number(reminder.currentTurn) > 0
    || reminder.pendingTurnEnd === true
    || Number(reminder.lastReminderAt) > 0
    || Number(reminder.lastMemoryAt) > 0
    || reminder.remindedOnce === true
  if (hasActivity) return false
  return Number(state.updatedAt ?? 0) > 0 && nowMs - Number(state.updatedAt) > 10 * 60 * 1000
}

function recordMap(list) {
  return new Map((list ?? []).map(record => [record.id, record]))
}

function assertNoConflicts(base, ours, latest) {
  const baseRecords = recordMap(base.records)
  const oursRecords = recordMap(ours.records)
  const latestRecords = recordMap(latest.records)
  for (const [id, record] of oursRecords) {
    const baseRecord = baseRecords.get(id)
    const latestRecord = latestRecords.get(id)
    if (!baseRecord) {
      if (latestRecord && !same(record, latestRecord)) throw new Error(`STORE_CONFLICT: record ${id} was created concurrently`)
      continue
    }
    if (!same(record, baseRecord) && latestRecord && !same(latestRecord, baseRecord) && !same(record, latestRecord)) {
      throw new Error(`STORE_CONFLICT: record ${id} was modified concurrently`)
    }
  }
  for (const id of baseRecords.keys()) {
    if (oursRecords.has(id)) continue
    const latestRecord = latestRecords.get(id)
    const baseRecord = baseRecords.get(id)
    if (latestRecord && !same(latestRecord, baseRecord)) {
      throw new Error(`STORE_CONFLICT: record ${id} was modified while being deleted`)
    }
  }
  if (!same(ours.profile, base.profile) && !same(latest.profile, base.profile)) {
    if (Number(latest.profile?.version ?? 0) !== Number(base.profile?.version ?? 0)) {
      throw new Error('STORE_CONFLICT: profile was modified concurrently')
    }
  }
}

function redactAuditValue(value, depth = 0) {
  if (depth > 6) return value
  if (typeof value === 'string') return redactSecrets(value)
  if (Array.isArray(value)) return value.map(item => redactAuditValue(item, depth + 1))
  if (value && typeof value === 'object') {
    const out = {}
    for (const [key, item] of Object.entries(value)) out[key] = redactAuditValue(item, depth + 1)
    return out
  }
  return value
}

function mergeLogList(items, limit = 100) {
  const byId = new Map()
  for (const item of Array.isArray(items) ? items : []) {
    if (item && typeof item === 'object' && item.id !== undefined) byId.set(String(item.id), clone(item))
  }
  const list = [...byId.values()].sort((a, b) => (Number(a.ts) || 0) - (Number(b.ts) || 0) || String(a.id).localeCompare(String(b.id)))
  const bound = Math.max(0, Number(limit) || 0)
  return bound === 0 ? [] : list.slice(-bound)
}

const RECALL_TRACE_FIELDS = ['triggers', 'title', 'tags', 'content']
const RECALL_TRACE_CANDIDATE_LIMIT = 20

function cleanRecallTermList(list, limit = 16, maxChars = 48) {
  return (Array.isArray(list) ? list : [])
    .slice(0, Math.max(0, Number(limit) || 0))
    .map(term => oneLine(redactSecrets(String(term ?? '')), maxChars))
    .filter(Boolean)
}

function cleanRecallFieldCounts(fields) {
  const out = {}
  for (const key of RECALL_TRACE_FIELDS) {
    if (Number.isFinite(Number(fields?.[key]))) out[key] = Number(fields[key])
  }
  return out
}

function cleanRecallByField(byField, maxValues = 4, maxChars = 48) {
  const out = {}
  for (const key of RECALL_TRACE_FIELDS) {
    out[key] = cleanRecallTermList(byField?.[key], maxValues, maxChars)
  }
  return out
}

function mergeStoreStates(base, ours, latest, auditRetention = 10000, limits = {}) {
  const out = clone(latest ?? EMPTY_STORE())
  out.schemaVersion = Math.max(Number(latest?.schemaVersion) || 1, Number(ours?.schemaVersion) || 1)
  if (!same(ours.profile, base.profile)) out.profile = clone(ours.profile)

  const baseRecords = new Map((base.records ?? []).map(record => [record.id, record]))
  const oursRecords = new Map((ours.records ?? []).map(record => [record.id, record]))
  const records = Array.isArray(out.records) ? out.records.slice() : []
  for (const [id, record] of oursRecords) {
    if (!baseRecords.has(id) || !same(record, baseRecords.get(id))) {
      const index = records.findIndex(item => item.id === id)
      if (index >= 0) records[index] = clone(record)
      else records.push(clone(record))
    }
  }
  for (const id of baseRecords.keys()) {
    if (oursRecords.has(id)) continue
    const index = records.findIndex(item => item.id === id)
    if (index >= 0) records.splice(index, 1)
  }
  out.records = records

  const baseWork = base.working ?? {}
  const oursWork = ours.working ?? {}
  const work = { ...(out.working ?? {}) }
  for (const [id, state] of Object.entries(oursWork)) {
    const baseState = baseWork[id]
    const latestState = latest.working?.[id]
    if (!baseState) {
      work[id] = clone(state)
      continue
    }
    if (same(state, baseState)) continue
    const merged = { ...(latestState ?? {}) }
    for (const key of Object.keys(state)) {
      if (!same(state[key], baseState[key])) merged[key] = clone(state[key])
    }
    for (const key of Object.keys(baseState)) {
      if (!Object.prototype.hasOwnProperty.call(state, key)) delete merged[key]
    }
    if (state.reminder || baseState.reminder) {
      const baseReminder = baseState.reminder ?? {}
      const latestReminder = latestState?.reminder ?? {}
      const oursReminder = state.reminder ?? {}
      const reminder = { ...latestReminder }
      for (const key of Object.keys(oursReminder)) {
        if (!same(oursReminder[key], baseReminder[key])) reminder[key] = clone(oursReminder[key])
      }
      for (const key of Object.keys(baseReminder)) {
        if (!Object.prototype.hasOwnProperty.call(oursReminder, key)) delete reminder[key]
      }
      merged.reminder = reminder
    }
    merged.updatedAt = Math.max(Number(latestState?.updatedAt) || 0, Number(state.updatedAt) || 0)
    work[id] = merged
  }
  for (const id of Object.keys(baseWork)) {
    if (!Object.prototype.hasOwnProperty.call(oursWork, id)) delete work[id]
  }
  out.working = work

  const baseProjects = base.projects ?? {}
  const oursProjects = ours.projects ?? {}
  const projects = { ...(out.projects ?? {}) }
  for (const [id, value] of Object.entries(oursProjects)) {
    if (!Object.prototype.hasOwnProperty.call(baseProjects, id) || !same(value, baseProjects[id])) projects[id] = clone(value)
  }
  for (const id of Object.keys(baseProjects)) {
    if (!Object.prototype.hasOwnProperty.call(oursProjects, id)) delete projects[id]
  }
  out.projects = projects

  // Session scope pins live outside working state so working TTL/capacity
  // pruning cannot silently drop a session's bound project. Keep the same
  // per-entry conflict rule as projects: ours wins only when it changed.
  const baseScopes = base.sessionScopes ?? {}
  const oursScopes = ours.sessionScopes ?? {}
  const sessionScopes = { ...(out.sessionScopes ?? {}) }
  for (const [id, value] of Object.entries(oursScopes)) {
    if (!Object.prototype.hasOwnProperty.call(baseScopes, id) || !same(value, baseScopes[id])) sessionScopes[id] = clone(value)
  }
  for (const id of Object.keys(baseScopes)) {
    if (!Object.prototype.hasOwnProperty.call(oursScopes, id)) delete sessionScopes[id]
  }
  out.sessionScopes = sessionScopes

  const latestMetrics = out.meta?.metrics ?? {}
  const baseMetrics = base.meta?.metrics ?? {}
  const oursMetrics = ours.meta?.metrics ?? {}
  const metrics = { ...latestMetrics }
  for (const [name, value] of Object.entries(oursMetrics)) {
    const delta = (Number(value) || 0) - (Number(baseMetrics[name]) || 0)
    if (delta !== 0) metrics[name] = (Number(metrics[name]) || 0) + delta
  }
  const meta = { ...(out.meta ?? {}), metrics }
  for (const key of ['indexVersion', 'lastDistill', 'lastCleanup', 'dirtyHintVersion']) {
    if (ours.meta?.[key] !== base.meta?.[key]) {
      meta[key] = key === 'indexVersion' ? Math.max(Number(meta[key]) || 0, Number(ours.meta?.[key]) || 0) : ours.meta?.[key]
    }
  }
  if (!same(ours.meta?.reminder, base.meta?.reminder)) meta.reminder = clone(ours.meta?.reminder ?? null)
  meta.recallLog = mergeLogList([
    ...(latest.meta?.recallLog ?? []),
    ...(ours.meta?.recallLog ?? []),
  ], limits.recallLogLimit ?? 100)
  meta.dreamLog = mergeLogList([
    ...(latest.meta?.dreamLog ?? []),
    ...(ours.meta?.dreamLog ?? []),
  ], limits.dreamLogLimit ?? 20)
  meta.lastDreamAt = Math.max(
    Number(latest.meta?.lastDreamAt) || 0,
    Number(ours.meta?.lastDreamAt) || 0,
    Number(base.meta?.lastDreamAt) || 0,
  )
  meta.lastDreamIndexVersion = Math.max(
    Number(latest.meta?.lastDreamIndexVersion) || 0,
    Number(ours.meta?.lastDreamIndexVersion) || 0,
  )
  out.meta = meta

  const baseAudit = new Set((base.audit ?? []).map(auditKey))
  const latestAudit = new Set((out.audit ?? []).map(auditKey))
  for (const entry of ours.audit ?? []) {
    const key = auditKey(entry)
    if (!baseAudit.has(key) && !latestAudit.has(key)) {
      out.audit.push(clone(entry))
      latestAudit.add(key)
    }
  }
  if (Array.isArray(out.audit) && out.audit.length > auditRetention) {
    out.audit = out.audit.slice(-auditRetention)
  }
  return out
}

export class MemexStore {
  constructor(config, logger) {
    this.config = config
    this.logger = logger
    this.dataDir = config.dataDir
    this.file = path.join(this.dataDir, 'store.json')
    this.fileExisted = fs.existsSync(this.file)
    this.data = this.#load()
    this.base = clone(this.data)
    this.pendingMetrics = {}
    this.metricsDirty = false
    this.migrationNeeded = false
    this.metricsTimer = null
    this.changeHook = undefined
    this.lastStat = null
    try { this.lastStat = fs.statSync(this.file) } catch {}
  }

  migrate() {
    let changed = false
    // v2 dirty hint: only memex_distill candidates mark a session dirty.
    // Clear stale dirty flags left by the old per-turn reminder.
    if (this.data.meta.dirtyHintVersion !== 2) {
      for (const state of Object.values(this.data.working ?? {})) {
        state.dirty = false
        state.hintShown = true
      }
      this.data.meta.dirtyHintVersion = 2
      changed = true
    }
    for (const state of Object.values(this.data.working ?? {})) {
      const keyInfo = String(state.keyInfo ?? '')
      const summary = String(state.summary ?? '')
      const nextKeyInfo = clip(redactSecrets(keyInfo), this.config.workingMaxChars ?? 2000).text
      const nextSummary = clip(redactSecrets(summary), this.config.workingMaxChars ?? 2000).text
      if (nextKeyInfo !== keyInfo) { state.keyInfo = nextKeyInfo; changed = true }
      if (nextSummary !== summary) { state.summary = nextSummary; changed = true }
    }
    for (const [id, state] of Object.entries(this.data.working ?? {})) {
      if (isEmptyWorkingSession(state, now())) {
        delete this.data.working[id]
        changed = true
      }
    }
    if (Array.isArray(this.data.audit)) {
      const redacted = this.data.audit.map(entry => redactAuditValue(entry))
      if (!same(redacted, this.data.audit)) { this.data.audit = redacted; changed = true }
    }
    if ((this.data.schemaVersion ?? 1) < 2) {
      this.data.schemaVersion = 2
      changed = true
    }
    this.migrationNeeded = changed
    return this.data.meta.dirtyHintVersion
  }

  persistMigration() {
    if (!this.migrationNeeded) return false
    this.#save()
    this.migrationNeeded = false
    return true
  }

  #applyPendingMetrics(state) {
    if (!this.pendingMetrics || Object.keys(this.pendingMetrics).length === 0) return state
    if (!state.meta) state.meta = {}
    if (!state.meta.metrics) state.meta.metrics = {}
    for (const [name, value] of Object.entries(this.pendingMetrics)) {
      state.meta.metrics[name] = (Number(state.meta.metrics[name]) || 0) + (Number(value) || 0)
    }
    return state
  }

  #refreshIfChanged() {
    try {
      const exists = fs.existsSync(this.file)
      if (!exists && !this.lastStat) return
      const stat = exists ? fs.statSync(this.file) : null
      if (stat && this.lastStat && stat.mtimeMs === this.lastStat.mtimeMs && stat.size === this.lastStat.size) return
      if (!exists) return
      const disk = this.#readDiskState()
      if (!disk.state) return
      const base = clone(disk.state)
      this.data = this.#applyPendingMetrics(clone(disk.state))
      this.base = base
      this.lastStat = stat
      this.fileExisted = true
    } catch (error) {
      this.logger?.warn?.(`memex: refresh failed: ${error?.message ?? error}`)
    }
  }

  refresh() {
    this.#refreshIfChanged()
  }

  #readDiskState() {
    if (!fs.existsSync(this.file)) return { exists: false, state: null, corrupt: false }
    let raw
    try {
      raw = fs.readFileSync(this.file, 'utf8')
    } catch (error) {
      throw error
    }
    try {
      const parsed = JSON.parse(raw)
      if (!isStoreShape(parsed)) return { exists: true, state: null, corrupt: true, error: 'store schema invalid' }
      return { exists: true, state: this.#mergeStore(parsed), corrupt: false }
    } catch (error) {
      return { exists: true, state: null, corrupt: true, error: error?.message ?? String(error) }
    }
  }

  #acquireLock() {
    const lockFile = `${this.file}.lock`
    const started = Date.now()
    const timeoutMs = this.config.lockTimeoutMs ?? 3000
    const staleMs = this.config.lockStaleMs ?? 600000
    const token = crypto.randomUUID()
    const lock = { pid: process.pid, token, at: Date.now(), host: process.env.COMPUTERNAME ?? process.env.HOSTNAME ?? '' }
    while (true) {
      try {
        const fd = fs.openSync(lockFile, 'wx', 0o600)
        try {
          fs.writeFileSync(fd, JSON.stringify(lock), 'utf8')
        } finally {
          fs.closeSync(fd)
        }
        return { lockFile, token }
      } catch (error) {
        if (error?.code !== 'EEXIST') throw error
        try {
          const raw = fs.readFileSync(lockFile, 'utf8')
          const owner = JSON.parse(raw)
          let dead = false
          if (owner?.pid && Number(owner.pid) !== process.pid) {
            try {
              process.kill(Number(owner.pid), 0)
            } catch (probe) {
              dead = probe?.code === 'ESRCH'
            }
          }
          const stat = fs.statSync(lockFile)
          if (dead || Date.now() - stat.mtimeMs > staleMs) {
            fs.rmSync(lockFile, { force: true })
            continue
          }
        } catch {}
        if (Date.now() - started > timeoutMs) throw new Error('STORE_LOCK_TIMEOUT: another Memex writer is busy')
        const until = Date.now() + 5
        while (Date.now() < until) {}
      }
    }
  }

  #releaseLock(lock) {
    if (!lock?.lockFile) return
    try {
      const owner = JSON.parse(fs.readFileSync(lock.lockFile, 'utf8'))
      if (owner?.token === lock.token) fs.rmSync(lock.lockFile, { force: true })
    } catch {}
  }

  flushMetrics() {
    if (this.metricsTimer) {
      clearTimeout(this.metricsTimer)
      this.metricsTimer = null
    }
    if (!this.metricsDirty) return
    try {
      this.#save()
    } catch (error) {
      this.logger?.warn?.(`memex: metrics flush failed: ${error?.message ?? error}`)
    }
  }

  #load() {
    fs.mkdirSync(this.dataDir, { recursive: true })
    if (!fs.existsSync(this.file)) return EMPTY_STORE()
    let raw
    try {
      raw = fs.readFileSync(this.file, 'utf8')
    } catch (error) {
      this.logger?.warn?.(`memex: store read failed: ${error?.message ?? error}`)
      throw error
    }
    let parsed
    try {
      parsed = JSON.parse(raw)
    } catch (error) {
      return this.#recoverCorrupt(error)
    }
    if (!isStoreShape(parsed)) return this.#recoverCorrupt(new Error('store schema invalid'))
    return this.#mergeStore(parsed)
  }

  #mergeStore(parsed) {
    const base = EMPTY_STORE()
    const records = Array.isArray(parsed.records)
      ? parsed.records.filter(record => record && typeof record === 'object' && !Array.isArray(record) && typeof record.id === 'string')
      : []
    const working = Object.fromEntries(
      Object.entries(parsed.working && typeof parsed.working === 'object' && !Array.isArray(parsed.working) ? parsed.working : {})
        .filter(([, state]) => state && typeof state === 'object' && !Array.isArray(state)),
    )
    const projects = Object.fromEntries(
      Object.entries(parsed.projects && typeof parsed.projects === 'object' && !Array.isArray(parsed.projects) ? parsed.projects : {})
        .filter(([, state]) => state && typeof state === 'object' && !Array.isArray(state)),
    )
    const sessionScopes = Object.fromEntries(
      Object.entries(parsed.sessionScopes && typeof parsed.sessionScopes === 'object' && !Array.isArray(parsed.sessionScopes) ? parsed.sessionScopes : {})
        .filter(([, state]) => state && typeof state === 'object' && !Array.isArray(state)),
    )
    const audit = Array.isArray(parsed.audit)
      ? parsed.audit.filter(entry => entry && typeof entry === 'object' && !Array.isArray(entry))
      : []
    const parsedMeta = parsed.meta && typeof parsed.meta === 'object' && !Array.isArray(parsed.meta) ? parsed.meta : {}
    return {
      ...base,
      ...parsed,
      profile: { ...base.profile, ...(parsed.profile ?? {}) },
      records,
      working,
      sessionScopes,
      projects,
      audit,
      meta: {
        ...base.meta,
        ...parsedMeta,
        recallLog: Array.isArray(parsedMeta.recallLog) ? parsedMeta.recallLog : [],
        dreamLog: Array.isArray(parsedMeta.dreamLog) ? parsedMeta.dreamLog : [],
        lastDreamAt: Number(parsedMeta.lastDreamAt) || 0,
        lastDreamIndexVersion: Number(parsedMeta.lastDreamIndexVersion) || 0,
        metrics: { ...base.meta.metrics, ...(parsedMeta.metrics ?? {}) },
      },
    }
  }

  #recoverCorrupt(error) {
    try {
      if (fs.existsSync(this.file)) {
        const base = `${this.file}.corrupt-${Date.now()}`
        let backup = base
        let suffix = 1
        while (fs.existsSync(backup)) backup = `${base}-${suffix++}`
        fs.renameSync(this.file, backup)
        this.logger?.warn?.(`memex: store corrupt, moved to ${backup}: ${error?.message ?? error}`)
      }
    } catch (renameError) {
      this.logger?.warn?.(`memex: store corrupt and quarantine failed: ${renameError?.message ?? renameError}`)
    }
    const recovered = this.#loadBackup()
    if (recovered) {
      this.logger?.warn?.(`memex: recovered store from ${this.file}.bak`)
      return recovered
    }
    return EMPTY_STORE()
  }

  #loadBackup() {
    const backup = `${this.file}.bak`
    try {
      if (!fs.existsSync(backup)) return null
      const parsed = JSON.parse(fs.readFileSync(backup, 'utf8'))
      return isStoreShape(parsed) ? this.#mergeStore(parsed) : null
    } catch {
      return null
    }
  }

  #save() {
    let tmp = ''
    let lock = null
    try {
      fs.mkdirSync(this.dataDir, { recursive: true })
      lock = this.#acquireLock()
      const disk = this.#readDiskState()
      if (disk.corrupt) {
        throw new Error(`STORE_CORRUPT: refusing to overwrite corrupt store: ${disk.error ?? 'invalid JSON'}`)
      }
      const latest = disk.state ?? clone(this.base ?? EMPTY_STORE())
      assertNoConflicts(this.base ?? EMPTY_STORE(), this.data, latest)
      const merged = mergeStoreStates(this.base ?? EMPTY_STORE(), this.data, latest, this.config.auditRetention ?? 10000, {
        recallLogLimit: this.config.recallLogLimit ?? 100,
        dreamLogLimit: this.config.dreamLogLimit ?? 20,
      })
      this.data = merged
      const json = JSON.stringify(merged, null, 2)
      const backup = `${this.file}.bak`
      if (fs.existsSync(this.file)) {
        try {
          fs.copyFileSync(this.file, backup)
          if (process.platform !== 'win32') fs.chmodSync(backup, 0o600)
        } catch (error) {
          this.logger?.warn?.(`memex: store backup failed: ${error?.message ?? error}`)
        }
      }
      tmp = `${this.file}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`
      const fd = fs.openSync(tmp, 'w', 0o600)
      try {
        fs.writeFileSync(fd, json, 'utf8')
        fs.fsyncSync(fd)
      } finally {
        fs.closeSync(fd)
      }
      if (process.platform !== 'win32') fs.chmodSync(tmp, 0o600)
      fs.renameSync(tmp, this.file)
      if (process.platform !== 'win32') {
        try {
          const dirFd = fs.openSync(this.dataDir, 'r')
          try { fs.fsyncSync(dirFd) } finally { fs.closeSync(dirFd) }
        } catch {}
      }
      this.fileExisted = true
      this.base = clone(merged)
      this.pendingMetrics = {}
      this.metricsDirty = false
      try { this.lastStat = fs.statSync(this.file) } catch {}
    } catch (error) {
      this.data = clone(this.base ?? EMPTY_STORE())
      this.pendingMetrics = {}
      this.metricsDirty = false
      if (tmp) {
        try { fs.rmSync(tmp, { force: true }) } catch {}
      }
      this.logger?.warn?.(`memex: save failed: ${error?.message ?? error}`)
      throw error
    } finally {
      this.#releaseLock(lock)
    }
  }

  corruptFiles() {
    try {
      return fs.readdirSync(this.dataDir).filter(name => name.startsWith('store.json.corrupt-'))
    } catch {
      return []
    }
  }

  #bumpIndex() {
    this.data.meta.indexVersion = (this.data.meta.indexVersion ?? 1) + 1
  }

  records() {
    this.#refreshIfChanged()
    return this.data.records
  }

  activeRecords(layer) {
    this.#refreshIfChanged()
    return this.data.records.filter(r => r.status !== 'archived' && (layer === undefined || r.layer === layer))
  }

  getRecord(id) {
    this.#refreshIfChanged()
    return this.data.records.find(r => r.id === id)
  }

  recordCounts() {
    const counts = { profile: this.data.profile.content ? 1 : 0, L1: 0, L2: 0, L3: 0, project: 0 }
    for (const record of this.data.records) {
      if (record.status === 'archived') continue
      if (record.layer === 'L1') counts.L1++
      else if (record.layer === 'L2') counts.L2++
      else if (record.layer === 'L3') counts.L3++
      else if (record.layer === 'project') counts.project++
    }
    return counts
  }

  newId(layer, kind, title, content) {
    const base = `${String(layer).toLowerCase()}:${kind}:${slugify(title || content, 'entry')}`
    let id = base
    let n = 2
    while (this.getRecord(id)) id = `${base}-${n++}`
    return id
  }

  upsertRecord(record) {
    this.#refreshIfChanged()
    const index = this.data.records.findIndex(r => r.id === record.id)
    if (index >= 0) this.data.records[index] = record
    else this.data.records.push(record)
    this.#bumpIndex()
    this.#save()
    return record
  }

  deleteRecord(id) {
    this.#refreshIfChanged()
    const before = this.data.records.length
    this.data.records = this.data.records.filter(r => r.id !== id)
    if (this.data.records.length === before) return false
    this.#bumpIndex()
    this.#save()
    return true
  }

  archiveRecord(id, { by = 'plugin', mergedInto = '', at = now() } = {}) {
    this.#refreshIfChanged()
    const record = this.getRecord(id)
    if (!record) return false
    record.status = 'archived'
    record.archivedAt = Number(at) || now()
    record.archivedBy = String(by || 'plugin')
    if (mergedInto) record.mergedInto = String(mergedInto)
    record.updatedAt = Number(at) || now()
    record.version = (Number(record.version) || 0) + 1
    this.#bumpIndex()
    this.#save()
    this.changeHook?.()
    return true
  }

  recordRecall({
    sessionId = '',
    turn = 0,
    step = 0,
    truncated = false,
    items = [],
    priorityTerms = [],
    minScore = null,
  } = {}) {
    if (this.config.recallLogEnabled === false) return null
    const limit = Math.max(0, Number(this.config.recallLogLimit) || 0)
    if (limit === 0) return null
    this.#refreshIfChanged()
    const ts = now()
  const cleanItems = (Array.isArray(items) ? items : []).map(item => {
    const matched = (Array.isArray(item?.matched) ? item.matched : [])
      .slice(0, 8)
      .map(term => oneLine(redactSecrets(String(term ?? '')), 32))
      .filter(Boolean)
      const fields = {}
      for (const key of ['triggers', 'title', 'tags', 'content']) {
        if (item?.fields && typeof item.fields[key] === 'number') fields[key] = item.fields[key]
      }
      const byField = {}
    for (const key of ['triggers', 'title', 'tags', 'content']) {
      const list = Array.isArray(item?.byField?.[key]) ? item.byField[key] : []
      byField[key] = list.slice(0, 4).map(term => oneLine(redactSecrets(String(term ?? '')), 32)).filter(Boolean)
    }
    return {
      id: oneLine(redactSecrets(String(item?.id ?? '')), 120),
        score: Number(item?.score) || 0,
        matched,
        fields,
        byField,
      }
    }).filter(item => item.id)
    const entry = {
      id: `r-${ts}-${crypto.randomBytes(4).toString('hex')}`,
      ts,
      sessionId: clip(redactSecrets(String(sessionId ?? '')), 120).text,
      turn: Math.max(0, Number(turn) || 0),
      step: Math.max(0, Number(step) || 0),
      truncated: truncated === true,
      items: cleanItems,
      priorityTerms: cleanRecallTermList(priorityTerms, 16, 48),
      minScore: Number.isFinite(Number(minScore)) ? Number(minScore) : null,
    }
    if (!Array.isArray(this.data.meta.recallLog)) this.data.meta.recallLog = []
    this.data.meta.recallLog.push(entry)
    if (this.data.meta.recallLog.length > limit) {
      this.data.meta.recallLog = this.data.meta.recallLog.slice(-limit)
    }
    this.#save()
    return entry
  }

  // Append-only diagnostic trace (JSONL) used to tune recall thresholds over
  // time. Unlike meta.recallLog it also records below-threshold candidate hits;
  // it never stores raw prompts, context text, record content or evidence.
  recordRecallTrace(payload = {}) {
    if (this.config.recallTraceEnabled === false) return null
    const maxBytes = Math.max(64 * 1024, Number(this.config.recallTraceMaxBytes) || 10 * 1024 * 1024)
    const ts = now()
    const threshold = {}
    for (const key of ['minScore', 'maxItems', 'maxPerTurn', 'maxChars', 'contextChars']) {
      const value = Number(payload?.threshold?.[key])
      if (Number.isFinite(value)) threshold[key] = value
    }
    const terms = payload?.terms && typeof payload.terms === 'object' ? payload.terms : {}
    const candidates = (Array.isArray(payload?.candidates) ? payload.candidates : [])
      .slice(0, RECALL_TRACE_CANDIDATE_LIMIT)
      .map(item => ({
        id: oneLine(redactSecrets(String(item?.id ?? '')), 120),
        priorityScore: Number(item?.priorityScore) || 0,
        priorityMatched: cleanRecallTermList(item?.priorityMatched, 8, 48),
        priorityFields: cleanRecallFieldCounts(item?.priorityFields),
        priorityByField: cleanRecallByField(item?.priorityByField),
        score: Number(item?.score) || 0,
        matched: cleanRecallTermList(item?.matched, 8, 48),
        fields: cleanRecallFieldCounts(item?.fields),
        byField: cleanRecallByField(item?.byField),
        excluded: item?.excluded === true,
        selected: item?.selected === true,
      }))
      .filter(item => item.id)
    const entry = {
      v: 1,
      id: `rt-${ts}-${crypto.randomBytes(4).toString('hex')}`,
      ts,
      sessionId: clip(redactSecrets(String(payload?.sessionId ?? '')), 120).text,
      turn: Math.max(0, Number(payload?.turn) || 0),
      step: Math.max(0, Number(payload?.step) || 0),
      child: payload?.child === true,
      outcome: oneLine(redactSecrets(String(payload?.outcome ?? 'unknown')), 32),
      injected: payload?.injected === true,
      threshold,
      terms: {
        user: cleanRecallTermList(terms.user, 16, 48),
        working: cleanRecallTermList(terms.working, 16, 48),
        priority: cleanRecallTermList(terms.priority, 16, 48),
      },
      candidates,
      eligibleTotal: Math.max(0, Number(payload?.eligibleTotal) || 0),
      positiveTotal: Math.max(0, Number(payload?.positiveTotal) || 0),
      candidatesTruncated: payload?.candidatesTruncated === true,
      injectedIds: cleanRecallTermList(payload?.injectedIds, 10, 120),
      turnInjectedBefore: cleanRecallTermList(payload?.turnInjectedBefore, 10, 120),
      turnInjectedAfter: cleanRecallTermList(payload?.turnInjectedAfter, 10, 120),
      turnRecallCountBefore: Math.max(0, Number(payload?.turnRecallCountBefore) || 0),
      turnRecallCountAfter: Math.max(0, Number(payload?.turnRecallCountAfter) || 0),
      truncated: payload?.truncated === true,
    }
    try {
      fs.mkdirSync(this.dataDir, { recursive: true })
      const file = path.join(this.dataDir, 'recall-trace.jsonl')
      try {
        const stat = fs.statSync(file)
        if (stat.size >= maxBytes) {
          const rotated = `${file}.1`
          try { fs.rmSync(rotated, { force: true }) } catch {}
          fs.renameSync(file, rotated)
        }
      } catch {}
      fs.appendFileSync(file, `${JSON.stringify(entry)}\n`, 'utf8')
    } catch (error) {
      this.logger?.warn?.(`memex: recall trace write failed: ${error?.message ?? error}`)
    }
    return entry
  }

  getRecallLog({ offset = 0, limit = this.config.stateRecallLimit ?? 20 } = {}) {
    this.#refreshIfChanged()
    const list = [...(this.data.meta.recallLog ?? [])]
      .sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0) || String(b.id).localeCompare(String(a.id)))
    const start = Math.max(0, Number(offset) || 0)
    const size = Math.max(1, Math.min(200, Number(limit) || 20))
    return { total: list.length, entries: list.slice(start, start + size) }
  }

  recordDream(entry) {
    this.#refreshIfChanged()
    if (!Array.isArray(this.data.meta.dreamLog)) this.data.meta.dreamLog = []
    this.data.meta.dreamLog.push(clone(entry))
    const limit = Math.max(1, Number(this.config.dreamLogLimit) || 20)
    if (this.data.meta.dreamLog.length > limit) {
      this.data.meta.dreamLog = this.data.meta.dreamLog.slice(-limit)
    }
    this.data.meta.lastDreamAt = Number(entry?.ts) || now()
    this.data.meta.lastDreamIndexVersion = Number(entry?.basis?.indexVersion) || Number(this.data.meta.indexVersion) || 0
    this.#save()
    return entry
  }

  getDreamLog({ offset = 0, limit = this.config.dreamLogLimit ?? 20 } = {}) {
    this.#refreshIfChanged()
    const list = [...(this.data.meta.dreamLog ?? [])]
      .sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0) || String(b.id).localeCompare(String(a.id)))
    const start = Math.max(0, Number(offset) || 0)
    const size = Math.max(1, Math.min(200, Number(limit) || 20))
    return { total: list.length, entries: list.slice(start, start + size) }
  }

  setChangeHook(hook) {
    this.changeHook = hook
  }

  renderProfile() {
    const content = String(this.data.profile.content ?? '')
    if (content.trim() === '') return ''
    const clipped = clip(content, this.config.profileMaxChars)
    return `[MEMEX 用户画像]\n${MEMEX_DATA_NOTICE}\n${clipped.text}\n`
  }

  profileChars() {
    return String(this.data.profile.content ?? '').length
  }

  renderIndex({ includeMeta = true, clipText = true, l1Override = null } = {}) {
    let l1 = this.activeRecords('L1')
      .filter(record => record.sensitivity !== 'private' && (record.scope ?? 'global') === 'global' && record.evidenceStatus !== 'unverified')
      .slice()
      .sort((a, b) => String(a.id).localeCompare(String(b.id)))
    if (l1Override) {
      if (l1Override.add) {
        l1 = [...l1, { id: l1Override.id ?? '__new__', layer: 'L1', kind: 'rule', content: l1Override.content ?? '' }]
      } else {
        l1 = l1.map(record => (
          record.id === l1Override.id ? { ...record, content: l1Override.content ?? '' } : record
        ))
      }
      l1 = l1.slice().sort((a, b) => String(a.id).localeCompare(String(b.id)))
    }
    const l3 = this.activeRecords('L3')
      .filter(record => record.sensitivity !== 'private' && (record.scope ?? 'global') === 'global')
    const sops = l3.filter(r => r.kind === 'sop')
    const tools = l3.filter(r => r.kind === 'tool_ref')
    const counts = this.recordCounts()
    const lines = includeMeta
      ? [
          `[MEMEX] 索引=v${this.data.meta.indexVersion ?? 1}`,
          `L1：${counts.L1} 条 | L2：${counts.L2} 条 | L3：${counts.L3} 条`,
          MEMEX_DATA_NOTICE,
        ]
      : ['[MEMEX]', MEMEX_DATA_NOTICE]
    if (l1.length === 0) {
      lines.push('-（暂无 L1 规则；可用 memex_patch 写入 L1 规则或指针）')
    } else {
      for (const record of l1) {
        const content = String(record.content ?? '').replace(/\s+/g, ' ').trim()
        lines.push(`- ${content}`)
      }
    }
    if (sops.length > 0) {
      lines.push(`L3 技能：${sops.map(r => skillNameForRecord(r)).join(', ')}`)
    }
    if (tools.length > 0) {
      lines.push(`工具：${tools.map(r => String(r.content ?? '').trim()).filter(Boolean).join(', ')}`)
    }
    lines.push('Memex 工具：memex_read、memex_search、memex_patch、memex_status')
    const text = lines.join('\n') + '\n'
    const clipped = clipText
      ? clip(text, this.config.l1MaxChars)
      : { text, truncated: false }
    return { text: clipped.text, truncated: clipped.truncated, version: this.data.meta.indexVersion ?? 1 }
  }

  l1Chars() {
    return this.renderIndex({ includeMeta: false, clipText: false }).text.length
  }

  visibleSkillRecords() {
    return this.activeRecords('L3').filter(record => (
      record.kind === 'sop'
      && record.sensitivity !== 'private'
      && (record.scope ?? 'global') === 'global'
      && record.evidenceStatus !== 'unverified'
    ))
  }

  renderL2Catalog({ maxItems = 12, maxChars = 400, includeId = true } = {}) {
    this.#refreshIfChanged()
    const itemLimit = Math.max(1, Number(maxItems) || 12)
    const budget = Math.max(1, Number(maxChars) || 400)
    const oneLine = (value, max = 160) => {
      const text = redactSecrets(String(value ?? '')).replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim()
      return text.length > max ? `${text.slice(0, Math.max(0, max - 1))}…` : text
    }
    const eligible = this.activeRecords('L2')
      .filter(record => (
        (record.scope ?? 'global') === 'global'
        && record.sensitivity !== 'private'
        && record.evidenceStatus !== 'unverified'
      ))
      .sort((a, b) => (
        (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0)
        || String(a.id).localeCompare(String(b.id))
      ))
    const rows = []
    const items = []
    let truncated = false
    for (const record of eligible) {
      if (items.length >= itemLimit) { truncated = true; break }
      const title = oneLine(record.title || record.id, 80)
      const triggers = (record.triggers ?? [])
        .map(trigger => oneLine(trigger, 32))
        .filter(Boolean)
        .slice(0, 3)
      const id = oneLine(record.id, 100)
      const line = `- ${title}${includeId ? `（${id}）` : ''}${triggers.length ? `[${triggers.join(', ')}]` : ''}`
      const nextLength = rows.length === 0 ? line.length : rows.join('\n').length + 1 + line.length
      if (nextLength > budget) { truncated = true; break }
      rows.push(line)
      items.push({
        id: record.id,
        title,
        triggers,
        updatedAt: Number(record.updatedAt) || 0,
      })
    }
    if (items.length < eligible.length) truncated = true
    if (truncated) {
      while (true) {
        const overflow = `… 还有 ${eligible.length - items.length} 条 L2，用 memex_index({layer:"L2"}) 或 memex_search 查看`
        const candidate = [...rows, overflow].join('\n')
        if (candidate.length <= budget) { rows.push(overflow); break }
        if (items.length === 0) {
          rows.push(overflow.slice(0, budget))
          break
        }
        rows.pop()
        items.pop()
      }
    }
    return {
      text: rows.join('\n'),
      count: eligible.length,
      shown: items.length,
      truncated,
      items,
    }
  }

  setProfile(content, { replace = false } = {}) {
    this.#refreshIfChanged()
    const old = String(this.data.profile.content ?? '')
    const next = replace ? String(content ?? '') : (old.trim() === '' ? String(content ?? '') : `${old.trimEnd()}\n${String(content ?? '').trim()}`)
    if (next.length > this.config.profileMaxChars) {
      throw new Error(`PROFILE_LIMIT: profile would be ${next.length} chars; max ${this.config.profileMaxChars}`)
    }
    const before = checksum(old)
    this.data.profile = {
      content: next,
      version: (this.data.profile.version ?? 0) + 1,
      updatedAt: now(),
    }
    this.#save()
    return { content: next, version: this.data.profile.version, before, after: checksum(next) }
  }

  ensureWorking(sessionId) {
    this.#refreshIfChanged()
    const key = sessionId || 'global'
    if (!this.data.working[key]) {
      this.data.working[key] = {
        keyInfo: '',
        summary: '',
        dirty: false,
        hintShown: false,
        reminder: emptyReminder(),
        updatedAt: now(),
      }
    }
    const existing = this.data.working[key]
    const reminder = { ...emptyReminder(), ...(existing.reminder ?? {}) }
    if (existing.reminder && existing.reminder.remindedOnce === undefined) {
      reminder.remindedOnce = Boolean(existing.reminder.lastReminderAt)
    }
    existing.reminder = reminder
    return this.data.working[key]
  }

  getWorking(sessionId) {
    return this.ensureWorking(sessionId)
  }

  peekWorking(sessionId) {
    this.#refreshIfChanged()
    const key = sessionId || 'global'
    const existing = this.data.working[key]
    if (!existing) return { keyInfo: '', summary: '', dirty: false, hintShown: false, reminder: emptyReminder(), updatedAt: 0 }
    return existing
  }

  getPinnedScope(sessionId) {
    this.#refreshIfChanged()
    const key = sessionId || 'global'
    const direct = this.data.sessionScopes?.[key]
    if (direct && (direct.workspacePath || direct.projectId)) {
      return {
        workspacePath: String(direct.workspacePath ?? ''),
        projectId: String(direct.projectId ?? ''),
        pinnedAt: Number(direct.pinnedAt) || 0,
      }
    }
    // Backward compatibility with session pins written into working entries by
    // early 0.3.0 builds; new pins never depend on working TTL/capacity.
    const state = this.data.working?.[key]
    if (!state) return null
    if (!state.workspacePath && !state.projectId) return null
    return {
      workspacePath: String(state.workspacePath ?? ''),
      projectId: String(state.projectId ?? ''),
      pinnedAt: Number(state.pinnedAt) || 0,
    }
  }

  #trimSessionScopes(keepKey) {
    const max = Math.max(10, Math.min(100000, Number(this.config.scopePinMaxSessions) || 1000))
    const entries = Object.entries(this.data.sessionScopes ?? {})
    if (entries.length <= max) return
    entries.sort((a, b) => (Number(a[1]?.pinnedAt) || 0) - (Number(b[1]?.pinnedAt) || 0)
      || String(a[0]).localeCompare(String(b[0])))
    let remove = entries.length - max
    for (const [id] of entries) {
      if (remove <= 0) break
      if (id === keepKey) continue
      delete this.data.sessionScopes[id]
      remove -= 1
    }
  }

  pinScope(sessionId, scope) {
    const workspacePath = scope?.workspacePath ? path.resolve(String(scope.workspacePath)) : ''
    if (!workspacePath) return this.getPinnedScope(sessionId)
    const projectId = String(scope?.projectId || projectIdForPath(workspacePath))
    const key = sessionId || 'global'
    if (!this.data.sessionScopes || typeof this.data.sessionScopes !== 'object' || Array.isArray(this.data.sessionScopes)) {
      this.data.sessionScopes = {}
    }
    const existing = this.data.sessionScopes[key]
    const existingWorkspace = existing?.workspacePath ? String(existing.workspacePath) : ''
    const existingProject = String(existing?.projectId ?? '')
    if (
      existingWorkspace
      && existingProject
      && normalizePathKey(existingWorkspace) === normalizePathKey(workspacePath)
      && existingProject === projectId
    ) {
      return {
        workspacePath: existingWorkspace,
        projectId: existingProject,
        pinnedAt: Number(existing.pinnedAt) || 0,
      }
    }
    const pinnedAt = now()
    this.data.sessionScopes[key] = { workspacePath, projectId, pinnedAt, updatedAt: pinnedAt }
    this.#trimSessionScopes(key)
    this.#save()
    return { workspacePath, projectId, pinnedAt }
  }

  setWorking(sessionId, patch) {
    const state = this.ensureWorking(sessionId)
    if (typeof patch.keyInfo === 'string') state.keyInfo = patch.keyInfo
    if (typeof patch.summary === 'string') state.summary = patch.summary
    if (typeof patch.dirty === 'boolean') state.dirty = patch.dirty
    if (typeof patch.hintShown === 'boolean') state.hintShown = patch.hintShown
    state.updatedAt = now()
    this.#save()
    return state
  }

  markDirty(sessionId) {
    const state = this.ensureWorking(sessionId)
    state.dirty = true
    state.hintShown = false
    state.updatedAt = now()
    this.#save()
  }

  markHintShown(sessionId) {
    const state = this.ensureWorking(sessionId)
    state.dirty = false
    state.hintShown = true
    state.updatedAt = now()
    this.#save()
  }

  clearDirty(sessionId) {
    const state = this.ensureWorking(sessionId)
    state.dirty = false
    state.hintShown = true
    state.updatedAt = now()
    this.#save()
    return state
  }

  getReminder(sessionId) {
    return this.ensureWorking(sessionId).reminder
  }

  updateReminder(sessionId, patch) {
    const state = this.ensureWorking(sessionId)
    state.reminder = { ...emptyReminder(), ...state.reminder, ...(patch ?? {}) }
    state.updatedAt = now()
    this.#save()
    return state.reminder
  }

  resetReminder(sessionId, { memoryActivity = false } = {}) {
    const state = this.ensureWorking(sessionId)
    state.reminder = {
      ...emptyReminder(),
      ...state.reminder,
      stepsSinceReminder: 0,
      pendingTurnEnd: false,
      pendingTurnEndSteps: 0,
      ...(memoryActivity ? { lastMemoryAt: now() } : {}),
    }
    state.updatedAt = now()
    this.#save()
    return state.reminder
  }

  markReminderShown(sessionId, { turn = 0, countThisTurn = true } = {}) {
    const state = this.ensureWorking(sessionId)
    state.reminder = {
      ...emptyReminder(),
      ...state.reminder,
      stepsSinceReminder: 0,
      pendingTurnEnd: false,
      pendingTurnEndSteps: 0,
      remindedOnce: true,
      remindersThisTurn: (Number(state.reminder?.remindersThisTurn) || 0) + (countThisTurn === false ? 0 : 1),
      lastReminderAt: now(),
      lastReminderTurn: Number(turn) || 0,
    }
    state.updatedAt = now()
    this.#save()
    return state.reminder
  }

  getReminderOverride() {
    this.#refreshIfChanged()
    return this.data.meta.reminder ?? null
  }

  setReminderOverride(settings) {
    this.#refreshIfChanged()
    this.data.meta.reminder = settings
    this.#save()
    return this.data.meta.reminder
  }

  clearReminderOverride() {
    this.#refreshIfChanged()
    this.data.meta.reminder = null
    this.#save()
  }

  pruneWorking({ dryRun = false } = {}) {
    this.#refreshIfChanged()
    const entries = Object.entries(this.data.working ?? {})
    const nowMs = now()
    const ttlMs = (this.config.workingTtlDays ?? 30) * 86400000
    const max = this.config.workingMaxSessions ?? 50
    const sorted = entries.slice().sort((a, b) => (b[1]?.updatedAt ?? 0) - (a[1]?.updatedAt ?? 0))
    const removed = []
    const isProtected = (state) => Boolean(
      state?.dirty
      || state?.reminder?.pendingTurnEnd
      || (state?.reminder?.lastMemoryAt && nowMs - state.reminder.lastMemoryAt < 86400000)
      || (state?.updatedAt && nowMs - state.updatedAt < 86400000),
    )
    for (let index = 0; index < sorted.length; index++) {
      const [id, state] = sorted[index]
      const stale = ttlMs > 0 && state?.updatedAt && nowMs - state.updatedAt > ttlMs
      if (isEmptyWorkingSession(state, nowMs) || stale || (index >= max && !isProtected(state))) removed.push(id)
    }
    if (!dryRun && removed.length > 0) {
      for (const id of removed) delete this.data.working[id]
      this.#save()
    }
    return removed
  }

  audit(entry) {
    this.#refreshIfChanged()
    const item = redactAuditValue({ ts: now(), ...entry })
    this.data.audit.push(item)
    if (this.data.audit.length > this.config.auditRetention) {
      this.data.audit = this.data.audit.slice(-this.config.auditRetention)
    }
    this.#save()
    return item
  }

  bumpMetric(name, by = 1) {
    this.#refreshIfChanged()
    if (!this.data.meta.metrics) this.data.meta.metrics = {}
    this.data.meta.metrics[name] = (Number(this.data.meta.metrics[name]) || 0) + by
    this.pendingMetrics[name] = (Number(this.pendingMetrics[name]) || 0) + by
    this.metricsDirty = true
    if (!this.metricsTimer) {
      this.metricsTimer = setTimeout(() => this.flushMetrics(), 2000)
      this.metricsTimer.unref?.()
    }
  }

  metrics() {
    this.#refreshIfChanged()
    return { ...(this.data.meta.metrics ?? {}) }
  }

  getProject(projectId) {
    this.#refreshIfChanged()
    return this.data.projects[projectId]
  }

  setProject(projectId, state) {
    this.#refreshIfChanged()
    this.data.projects[projectId] = { ...(this.data.projects[projectId] ?? {}), ...state, updatedAt: now() }
    this.#save()
    return this.data.projects[projectId]
  }

  clearProject(projectId) {
    this.#refreshIfChanged()
    delete this.data.projects[projectId]
    this.#save()
  }

  recentAudit(limit = 5) {
    this.#refreshIfChanged()
    return this.data.audit.slice(-limit)
  }

  status() {
    this.#refreshIfChanged()
    const counts = this.recordCounts()
    const l1 = this.renderIndex()
    return {
      ok: true,
      storageMode: 'json-file',
      dataDir: this.dataDir,
      profile: { chars: this.profileChars(), maxChars: this.config.profileMaxChars, version: this.data.profile.version ?? 0 },
      l1: { chars: l1.text.length, maxChars: this.config.l1MaxChars, lines: l1.text.split('\n').length, version: l1.version, truncated: l1.truncated },
      counts,
      workingSessions: Object.keys(this.data.working).length,
      auditEntries: this.data.audit.length,
      dream: {
        lastDreamAt: Number(this.data.meta.lastDreamAt) || 0,
        recallLogEntries: (this.data.meta.recallLog ?? []).length,
        dreamLogEntries: (this.data.meta.dreamLog ?? []).length,
      },
      recentAudit: this.recentAudit(5),
    }
  }

  search(query, options = {}) {
    this.#refreshIfChanged()
    const raw = String(query ?? '').trim().toLowerCase()
    if (raw === '') return []
    const terms = extractTerms(raw, { maxTerms: 24 })
    const layer = options.layer
    const kind = options.kind
    const scope = options.scope
    const limit = Math.max(1, Math.min(100, Number(options.limit) || this.config.searchMaxResults))
    const results = []
    for (const record of this.activeRecords()) {
      if (record.sensitivity === 'private') continue
      if (!scope && String(record.scope ?? 'global').startsWith('project:')) continue
      if (layer && record.layer !== layer) continue
      if (kind && record.kind !== kind) continue
      if (scope && record.scope !== scope) continue
      const haystack = [
        record.title, record.content, ...(record.tags ?? []), ...(record.triggers ?? []),
      ].filter(Boolean).join('\n').toLowerCase()
      let score = 0
      let scored = { matched: [], fields: {}, byField: {} }
      if (terms.length > 0) {
        scored = scoreRecord(record, terms)
        score = scored.score
        if (haystack.includes(raw)) score += 5
      } else {
        // Stopword-only or single-character queries: keep the legacy substring behavior
        // instead of returning an empty result for text that is plainly present.
        if (!haystack.includes(raw)) continue
        score = haystack.split(raw).length - 1 + 5
      }
      if (score <= 0) continue
      const snippet = matchedSnippet(record.content ?? '', {
        query: raw,
        terms: [...(scored.matched ?? []), ...terms],
        maxChars: this.config.searchSnippetChars ?? 240,
      })
      results.push({
        id: record.id,
        layer: record.layer,
        kind: record.kind,
        title: record.title ?? record.id,
        scope: record.scope,
        score,
        snippet,
        matched: scored.matched,
        fields: scored.fields,
        byField: scored.byField,
        source: record.source ?? 'user',
        evidenceStatus: record.evidenceStatus ?? 'not_required',
      })
    }
    results.sort((a, b) => b.score - a.score || String(a.id).localeCompare(String(b.id)))
    return results.slice(0, limit)
  }
}
