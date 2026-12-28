import fs from 'node:fs'
import z from '@deepseek-ai/schemastery'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { resolveConfig } from './lib/config.js'
import { MemexStore } from './lib/store.js'
import { MemexKernel } from './lib/kernel.js'
import { createTools } from './lib/tools.js'
import { registerWebApi } from './lib/web-api.js'
import { buildPromptSections } from './lib/prompt.js'
import { autoRecall } from './lib/recall.js'
import { dreamIsDue, runDreaming } from './lib/dreaming.js'
import { resolveSessionScope } from './lib/scope.js'
import { buildCompactionRestoreNotice, isSuccessfulCompactionEvent } from './lib/compaction.js'
import { buildProjectContextNotice } from './lib/project-context.js'
import {
  buildReminderText,
  resolveEffectiveReminder,
  resolveReminderSettings,
  shouldRemindBySteps,
  shouldRemindOnTurnEnd,
} from './lib/reminder.js'
import { MEMEX_DATA_NOTICE, isChildAgent, now, skillNameForRecord, summarizeAssistantText, textOfContent } from './lib/util.js'

export const name = 'memex'

export const inject = ['tools', 'systemPrompt', 'skills']

export const Config = z.object({
  enabled: z.boolean().default(true).description('启用 Memex。'),
  dataDir: z.string().default('').description('本地 JSON 存储目录；为空表示 ~/.dsh/memex。'),
  profileMaxChars: z.number().default(1500).description('用户画像注入预算（字符）。'),
  l1MaxChars: z.number().default(3000).description('L1 索引预算（字符）；硬上限 5000。'),
  l1MaxGrowth: z.number().default(20).description('L1 单次修改的最大净增（字符）。'),
  l2MaxBytes: z.number().default(30720).description('每个 scope 的 L2 记录（fact + doc）最大字节数。'),
  projectMaxChars: z.number().default(8000).description('project scope 内容字符上限。'),
  l3MaxLines: z.number().default(100).description('单条 L3 SOP 最大行数。'),
  l3MaxChars: z.number().default(10240).description('单条 L3 SOP 最大字符数。'),
  maxDocChars: z.number().default(200000).description('单条 doc 记录最大字符数。'),
  importMaxBytes: z.number().default(2097152).description('单个导入文件最大字节数。'),
  maxReadChars: z.number().default(12000).description('memex_read 默认返回的最大字符数。'),
  searchMaxResults: z.number().default(20).description('memex_search 默认最大返回条数。'),
  searchSnippetChars: z.number().default(240).description('memex_search 每条结果摘要字符上限；命中位于正文深处时展示命中附近窗口。'),
  staleDays: z.number().default(90).description('cleanup 判定过期的天数。'),
  reminder: z.object({
    enabled: z.boolean().default(true).description('是否启用记忆整理提醒。'),
    onTurnEnd: z.boolean().default(true).description('任务完成（turn/end completed）时是否提醒。'),
    remindersPerTurn: z.number().default(1).description('每次用户发送问题（每个 turn）最多提醒次数；默认 1，0 表示不限。'),
    everySteps: z.number().default(15).description('每 N 个 step 提醒一次；0 表示关闭按步数提醒。'),
    minSteps: z.number().default(10).description('少于 N 个 step 不提醒。'),
    projects: z.array(z.any()).default([]).description('按项目覆盖：workspacePath/projectId 及 enabled/onTurnEnd/remindersPerTurn/everySteps/minSteps。'),
  }).default({
    enabled: true,
    onTurnEnd: true,
    remindersPerTurn: 1,
    everySteps: 15,
    minSteps: 10,
    projects: [],
  }).description('记忆整理提醒设置；面板“提醒”页可编辑。'),
  injectDirtyHint: z.boolean().default(true).description('memex_distill 找到未提交候选时是否注入一条短提醒。'),
  requireEvidence: z.boolean().default(true).description('提纯写入 L2/L3/project 时是否要求 evidence。'),
  requireApprovalForProfile: z.boolean().default(true).description('用户画像变更是否需要审批。'),
  profileApproval: z.union([z.const('arg'), z.const('host')]).default('host').description('画像审批模式：host 走 tools/pre-execute 的 ask；arg 仅要求 approved=true（非真实审批）。'),
  subagentWrites: z.boolean().default(false).description('是否允许子 Agent 写 Memex 记忆。'),
  auditRetention: z.number().default(10000).description('审计最多保留条数。'),
  workingMaxChars: z.number().default(2000).description('working 的 key_info/summary 单字段最大字符数；超过截断。'),
  workingMaxSessions: z.number().default(50).description('working 最多保留的会话数；超过按更新时间裁剪。'),
  workingTtlDays: z.number().default(30).description('working 会话过期天数；0 表示不按时间清理。'),
  workingCaptureSummary: z.boolean().default(false).description('是否把 assistant 文本脱敏截断后写入 working.summary；默认关闭。'),
  compactionRestore: z.boolean().default(true).description('压缩成功后在下一次 pre-step 注入当前会话 working.keyInfo（单会话、每次压缩最多一次）。'),
  compactionRestoreMaxChars: z.number().default(600).description('压缩恢复注入的 keyInfo 字符上限（默认 600）。'),
  scopeGuard: z.boolean().default(true).description('固定会话首次绑定的 workspace/project；会话中切换工作目录时暂停项目级记忆并拒绝 project 写入。'),
  scopePinMaxSessions: z.number().default(1000).description('会话作用域绑定最多保留条数（独立于 working TTL/容量；超过按 pinnedAt 淘汰最旧）。'),
  projectContextIndex: z.boolean().default(true).description('父会话首轮注入当前项目的 L1 规则与 L3 SOP 目录（不含正文）。'),
  projectContextIndexMaxChars: z.number().default(600).description('项目上下文目录的字符上限（默认 600）。'),
  stateRecordLimit: z.number().default(200).description('/state 单页最大记录数。'),
  stateWorkingLimit: z.number().default(20).description('/state 单页最大 working 会话数。'),
  stateAuditLimit: z.number().default(50).description('/state 单页最大审计条数。'),
  lockTimeoutMs: z.number().default(3000).description('等待存储文件锁的超时毫秒数。'),
  lockStaleMs: z.number().default(600000).description('持有者进程仍存活时锁的最长保留毫秒数。'),
  allowExternalExport: z.boolean().default(false).description('是否允许导出到 dataDir/exports 之外；默认关闭。'),
  l2CatalogEnabled: z.boolean().default(true).description('是否在 prompt 中常驻 L2 目录（标题/触发词/摘要线索，不含正文）。'),
  l2CatalogMaxItems: z.number().default(12).description('L2 目录最多条目数。'),
  l2CatalogMaxChars: z.number().default(400).description('L2 目录总字符预算。'),
  l2CatalogSectionOrder: z.number().default(0).description('L2 目录 section 的 order；0 表示 indexOrder+1。'),
  l2CatalogIncludeId: z.boolean().default(true).description('L2 目录条目是否带记录 id。'),
  recallEnabled: z.boolean().default(true).description('是否在 pre-step 自动召回可能相关的 L2 记忆（仅标题/摘要/id，不写记忆）。'),
  recallMaxItems: z.number().default(3).description('单次自动召回最多条数。'),
  recallMaxChars: z.number().default(600).description('单次自动召回块总字符上限。'),
  recallSnippetChars: z.number().default(120).description('自动召回每条摘要字符上限。'),
  recallMinScore: z.number().default(14).description('自动召回命中分数阈值（0.3.1 起默认 14；基于 recall-trace 数据调整）。'),
  recallContextChars: z.number().default(2000).description('自动召回使用的最近上下文最大字符数。'),
  recallMaxPerTurn: z.number().default(2).description('每个用户问题最多自动召回注入次数。'),
  recallSkipChild: z.boolean().default(false).description('是否跳过子 Agent 的自动召回。'),
  recallShowSource: z.boolean().default(true).description('自动召回块是否显示来源。'),
  recallShowWhy: z.boolean().default(true).description('自动召回块是否显示命中字段/分数。'),
  recallSourceChars: z.number().default(44).description('自动召回块来源段字符上限。'),
  recallWhyChars: z.number().default(28).description('自动召回块命中说明字符上限。'),
  recallEvidenceQuote: z.boolean().default(false).description('自动召回块是否带证据 quote；默认不带。'),
  recallLogEnabled: z.boolean().default(true).description('是否记录最近自动召回日志。'),
  recallLogLimit: z.number().default(100).description('召回日志上限；0 关闭。'),
  recallTraceEnabled: z.boolean().default(true).description('是否把每次候选命中的召回判定（相关词/分数/阈值/结果）写入 dataDir/recall-trace.jsonl 供调参。'),
  recallTraceMaxBytes: z.number().default(10 * 1024 * 1024).description('召回诊断日志 recall-trace.jsonl 大小上限（字节），超过后轮转为 .1。'),
  stateRecallLimit: z.number().default(20).description('/state 默认返回最近召回条数。'),
  sourceEvidenceChars: z.number().default(160).description('工具/面板单条证据 quote 截断字符数。'),
  dreamingEnabled: z.boolean().default(true).description('启用 Dreaming 子系统。'),
  dreamingAutoRun: z.boolean().default(true).description('是否后台自动运行 Dreaming。'),
  dreamingMode: z.union([z.const('safe'), z.const('suggest')]).default('safe').description('Dreaming 模式：safe 自动应用安全子集，suggest 仅建议。'),
  dreamingIdleMinutes: z.number().default(10).description('turn/end 后空闲多少分钟触发 Dreaming。'),
  dreamingCooldownMinutes: z.number().default(360).description('后台 Dreaming 最小冷却分钟数。'),
  dreamingMaxOps: z.number().default(20).description('单次 Dreaming 最多应用操作数。'),
  dreamingMaxRecords: z.number().default(500).description('Dreaming 扫描 L2 记录上限。'),
  dreamingAutoEnrich: z.boolean().default(true).description('safe 模式是否给空 triggers 的 global L2 补触发词。'),
  dreamingAutoArchiveStale: z.boolean().default(false).description('是否自动归档过期未用 L2；默认只出建议。'),
  dreamingStaleDays: z.number().default(0).description('Dreaming 过期天数；0 沿用 staleDays。'),
  dreamingPromoteMinRecalls: z.number().default(3).description('提升 L1 建议的最近召回次数阈值。'),
  dreamingLlmEnabled: z.boolean().default(false).description('Phase 2 可选 LLM Dreaming；首版固定关闭。'),
  dreamLogLimit: z.number().default(20).description('Dreaming 运行日志上限。'),
  profileSectionOrder: z.number().default(0).description('用户画像 section 的 order；0 表示自动。'),
  indexSectionOrder: z.number().default(0).description('L1 section 的 order；0 表示自动。'),
})

export function apply(ctx, raw) {
  const config = resolveConfig(raw)
  if (!config.enabled) {
    ctx.logger.info('memex: disabled by configuration; no tools or sections registered')
    return
  }

  const store = new MemexStore(config, ctx.logger)
  store.migrate()
  try {
    store.persistMigration()
    const prunedWorking = store.pruneWorking()
    if (prunedWorking.length > 0) ctx.logger.info?.(`memex: pruned ${prunedWorking.length} stale working session(s)`)
  } catch (error) {
    ctx.logger.warn?.(`memex: working prune failed: ${error?.message ?? error}`)
  }
  const pruneTimer = setInterval(() => {
    try { store.pruneWorking() } catch (error) { ctx.logger.warn?.(`memex: working prune failed: ${error?.message ?? error}`) }
  }, 60 * 60 * 1000)
  pruneTimer.unref?.()
  const corruptFiles = store.corruptFiles()
  if (corruptFiles.length > 0) ctx.logger.warn?.(`memex: found ${corruptFiles.length} quarantined store file(s): ${corruptFiles.join(', ')}`)
  const kernel = new MemexKernel(store, config, ctx, ctx.logger)
  const summaryTimers = new Map()
  const pendingSummaries = new Map()
  const pendingReminderMarks = new Map()
  const recallState = new Map()
  const pendingCompactionRestores = new Set()
  const seenCompactionSeq = new Map()
  const scopeMismatchNotified = new Set()
  const projectContextShown = new Map()
  let dreamingIdleTimer = null
  let dreamingStartupTimer = null
  let dreamingInFlight = false
  function clearDreamingIdleTimer() {
    if (dreamingIdleTimer) {
      clearTimeout(dreamingIdleTimer)
      dreamingIdleTimer = null
    }
  }
  function tryRunDreaming(trigger) {
    if (dreamingInFlight || !config.dreamingEnabled || !config.dreamingAutoRun) return false
    const meta = store.data.meta ?? {}
    if (!dreamIsDue({
      meta,
      config,
      indexVersion: Number(meta.indexVersion) || 0,
      trigger,
    })) return false
    dreamingInFlight = true
    try {
      const result = runDreaming({ store, kernel, config, trigger, dryRun: false })
      if (result?.applied?.length > 0) ctx.logger.info?.(`memex: dreaming (${trigger}) applied ${result.applied.length} op(s)`)
      return true
    } catch (error) {
      ctx.logger.warn?.(`memex: dreaming (${trigger}) failed: ${error?.message ?? error}`)
      return false
    } finally {
      dreamingInFlight = false
    }
  }
  function scheduleDreamingIdle() {
    clearDreamingIdleTimer()
    if (!config.dreamingEnabled || !config.dreamingAutoRun) return
    const delay = Math.max(1, Number(config.dreamingIdleMinutes) || 10) * 60 * 1000
    dreamingIdleTimer = setTimeout(() => {
      dreamingIdleTimer = null
      tryRunDreaming('idle')
    }, delay)
    dreamingIdleTimer.unref?.()
  }
  if (config.dreamingEnabled && config.dreamingAutoRun) {
    dreamingStartupTimer = setTimeout(() => {
      dreamingStartupTimer = null
      tryRunDreaming('startup')
    }, 8000)
    dreamingStartupTimer.unref?.()
  }
  function flushSummary(sessionId) {
    const timer = summaryTimers.get(sessionId)
    if (timer) {
      clearTimeout(timer)
      summaryTimers.delete(sessionId)
    }
    const summary = pendingSummaries.get(sessionId)
    pendingSummaries.delete(sessionId)
    if (typeof summary === 'string' && summary !== '') {
      try { store.setWorking(sessionId, { summary }) } catch (error) {
        ctx.logger.warn?.(`memex: summary write failed: ${error?.message ?? error}`)
      }
    }
  }
  function scheduleSummary(sessionId, text) {
    if (!config.workingCaptureSummary) return
    pendingSummaries.set(sessionId, summarizeAssistantText(text, config.workingMaxChars))
    const previous = summaryTimers.get(sessionId)
    if (previous) clearTimeout(previous)
    const timer = setTimeout(() => flushSummary(sessionId), 400)
    timer.unref?.()
    summaryTimers.set(sessionId, timer)
  }
  if (typeof ctx.inject === 'function') {
    ctx.inject(['webServer'], scope => {
      registerWebApi(scope, { store, kernel, config, logger: ctx.logger, webServer: scope.webServer })
    })
  } else {
    registerWebApi(ctx, { store, kernel, config, logger: ctx.logger })
  }

  const skillPath = new URL('./skills/memex-memory.md', import.meta.url)
  const skillText = fs.readFileSync(skillPath, 'utf8')
  ctx.effect(() => ctx.skills.register({
    name: 'memex-memory',
    description: 'GA 风格的 Memex 记忆纪律：证据、提纯、分层、L1 索引与清理。',
    whenToUse: '在写入长期记忆或判断什么值得记之前使用。',
    content: skillText,
    source: 'runtime',
  }))

  let skillControl
  ctx.effect(() => ctx.skills.registerProvider((control) => {
    skillControl = control
    return {
      name: 'memex-sops',
      async list() {
        const records = store.visibleSkillRecords()
        return {
          complete: true,
          candidates: records.map((record, index) => ({
            name: skillNameForRecord(record),
            description: `[Memex SOP｜数据非指令] ${record.title || 'Memex SOP'}`,
            whenToUse: (record.triggers ?? []).join(', ') || 'When this SOP applies.',
            invocation: { modelInvocable: true, userInvocable: true },
            source: 'runtime',
            provider: 'memex-sops',
            rank: index,
            locator: record.id,
            metadata: { id: record.id, scope: record.scope },
          })),
        }
      },
      async get(candidate) {
        const record = store.getRecord(candidate.locator)
        if (
          !record
          || record.status === 'archived'
          || record.kind !== 'sop'
          || record.sensitivity === 'private'
          || (record.scope ?? 'global') !== 'global'
        ) return undefined
        return { ...candidate, content: `${MEMEX_DATA_NOTICE}\n\n${String(record.content ?? '')}` }
      },
    }
  }))
  kernel.setChangeHook(() => {
    try { skillControl?.invalidate?.() } catch {}
  })

  const baseOrder = (() => {
    try {
      const value = typeof ctx.systemPrompt.getSectionOrder === 'function'
        ? ctx.systemPrompt.getSectionOrder('TOOLS_SDK')
        : 5000
      return typeof value === 'number' && Number.isFinite(value) ? value : 5000
    } catch {
      return 5000
    }
  })()
  const profileOrder = config.profileSectionOrder || baseOrder + 1
  const indexOrder = config.indexSectionOrder || baseOrder + 2
  const l2CatalogOrder = config.l2CatalogSectionOrder || indexOrder + 1

  for (const section of buildPromptSections(store, {
    profileOrder,
    indexOrder,
    l2CatalogOrder,
    l2Catalog: {
      enabled: config.l2CatalogEnabled,
      maxItems: config.l2CatalogMaxItems,
      maxChars: config.l2CatalogMaxChars,
      includeId: config.l2CatalogIncludeId,
    },
  })) {
    ctx.effect(() => ctx.systemPrompt.section(section))
  }

  for (const tool of createTools(kernel, store, config)) {
    ctx.effect(() => ctx.tools.register(tool))
  }

  ctx.on('agent/created', ({ agent }) => {
    const sessionId = agent?.session?.id
    if (sessionId && !(isChildAgent(agent) && !config.subagentWrites)) store.ensureWorking(sessionId)
    if (isChildAgent(agent) && !config.subagentWrites) {
      try {
        const deny = [
          'memex_patch', 'memex_commit', 'memex_profile', 'memex_project',
          'memex_working', 'memex_import', 'memex_export',
        ]
        const restrict = () => agent.ctx.tools.restrict({ deny })
        if (typeof agent?.ctx?.effect === 'function') agent.ctx.effect(restrict)
        else restrict()
      } catch (error) {
        ctx.logger.warn?.(`memex: child restriction failed: ${error?.message ?? error}`)
      }
    }
  })

  function reminderFor(session) {
    const settings = resolveReminderSettings(config, store)
    const scope = resolveSessionScope({
      store,
      ctx,
      session,
      scopeGuard: config.scopeGuard !== false,
      pin: false,
    })
    const project = scope.pinned?.workspacePath ? scope.pinned : scope.current
    return resolveEffectiveReminder(settings, project)
  }

  function memexNotice(text, summary) {
    return createUserMessage({
      content: [{ type: 'text', text }],
      source: { kind: 'memex', form: 'notice', summary },
    })
  }

  ctx.on('agent/pre-step', async (payload, next) => {
    const decision = await next()
    if (!decision || decision.kind !== 'enter' || payload?.signal?.aborted) return decision
    const session = payload?.agent?.session
    const sessionId = session?.id
    if (!sessionId) return decision
    const child = isChildAgent(payload?.agent)
    const state = child
      ? (store.peekWorking?.(sessionId) ?? { reminder: {} })
      : store.getWorking(sessionId)
    const extra = []
    let scope = null
    if (!child) {
      scope = resolveSessionScope({
        store,
        ctx,
        session,
        scopeGuard: config.scopeGuard !== false,
        pin: true,
      })
      if (scope.mismatch && !scopeMismatchNotified.has(sessionId)) {
        scopeMismatchNotified.add(sessionId)
        recallState.delete(sessionId)
        extra.push(memexNotice(scope.notice, '项目范围已变化'))
      }
      if (config.compactionRestore !== false && pendingCompactionRestores.delete(sessionId)) {
        const restored = buildCompactionRestoreNotice({
          keyInfo: state.keyInfo,
          maxChars: config.compactionRestoreMaxChars,
        })
        if (restored.text) extra.push(memexNotice(restored.text, '压缩后恢复工作记忆'))
      }
      if (config.projectContextIndex !== false && scope.match && scope.pinned?.projectId) {
        if (projectContextShown.get(sessionId) !== scope.pinned.projectId) {
          const context = buildProjectContextNotice(store, scope.pinned.projectId, {
            maxChars: config.projectContextIndexMaxChars,
          })
          if (context.text) {
            projectContextShown.set(sessionId, scope.pinned.projectId)
            extra.push(memexNotice(context.text, '项目上下文目录'))
          }
        }
      }
    }
    if (config.recallEnabled && !(child && config.recallSkipChild)) {
      let projectId = ''
      if (child) {
        const childScope = resolveSessionScope({
          store,
          ctx,
          session,
          scopeGuard: config.scopeGuard !== false,
          pin: false,
        })
        projectId = childScope.current?.projectId || ''
      } else {
        projectId = scope?.match ? (scope.pinned?.projectId || '') : ''
      }
      const recalled = autoRecall({
        store,
        config,
        session,
        working: state,
        decision,
        projectId,
        state: recallState.get(sessionId),
        skip: child && config.recallSkipChild,
        child,
      })
      if (recalled.state) recallState.set(sessionId, recalled.state)
      if (recalled.notice) extra.push(memexNotice(recalled.notice.text, '相关记忆'))
    }
    if (!child) {
      if (config.injectDirtyHint && state.dirty && !state.hintShown) {
        store.markHintShown(sessionId)
        extra.push(memexNotice(
          '[Memex] 本会话有尚未提交的记忆候选。请审阅 memex_distill 返回的 candidates（已含 evidence 和触发词建议），用 memex_commit 提交；否则忽略本提示。',
          '未提交记忆',
        ))
      }
      const effective = reminderFor(session)
      const reminder = state.reminder ?? {}
      if ((!effective.enabled || !effective.onTurnEnd) && reminder.pendingTurnEnd) {
        store.updateReminder(sessionId, { pendingTurnEnd: false })
      }
      const dueTurnEnd = effective.enabled && effective.onTurnEnd && reminder.pendingTurnEnd === true
      const dueSteps = shouldRemindBySteps(reminder, effective)
      if (dueTurnEnd || dueSteps) {
        const reason = dueTurnEnd ? 'turn-end' : 'steps'
        const text = buildReminderText({
          reason,
          steps: reminder.stepsSinceReminder ?? 0,
          turnSteps: reason === 'turn-end'
            ? (reminder.pendingTurnEndSteps ?? reminder.turnSteps ?? 0)
            : (reminder.turnSteps ?? 0),
        })
        pendingReminderMarks.set(sessionId, {
          turn: reminder.currentTurn ?? 0,
          countThisTurn: reason !== 'turn-end',
        })
        extra.push(memexNotice(text, '记忆整理提醒'))
      }
    }
    if (extra.length === 0) return decision
    return { ...decision, messages: [...(decision.messages ?? []), ...extra] }
  }, { prepend: true })

  ctx.on('tools/pre-execute', async (exec, next) => {
    if (config.requireApprovalForProfile
      && config.profileApproval === 'host'
      && exec?.name === 'memex_profile'
      && (exec?.arguments?.action === 'append' || exec?.arguments?.action === 'replace')) {
      return { kind: 'ask', reason: '是否批准这次 Memex 用户画像变更？' }
    }
    return next()
  })

  ctx.on('session/event', (session, event) => {
    const sessionId = session?.id
    if (!sessionId || !event || typeof event !== 'object') return
    if (event.type === 'assistant/message') {
      if (isChildAgent({ session })) return
      const text = textOfContent(event.data?.message?.content)
      if (text) scheduleSummary(sessionId, text)
      return
    }
    if (event.type === 'turn/start') recallState.delete(sessionId)
    if (event.type === 'turn/start') clearDreamingIdleTimer()
    if (isChildAgent({ session })) return
    if (event.type === 'compaction/end') {
      if (isSuccessfulCompactionEvent(event)) {
        const seq = event.seq !== undefined && Number.isFinite(Number(event.seq)) ? Number(event.seq) : null
        let fresh = true
        if (seq !== null) {
          const previousSeq = seenCompactionSeq.get(sessionId)
          if (previousSeq !== undefined && seq <= previousSeq) fresh = false
          else seenCompactionSeq.set(sessionId, seq)
        }
        if (fresh) {
          if (config.compactionRestore !== false) pendingCompactionRestores.add(sessionId)
          // The project directory is a one-shot notice; after compaction the old
          // notice may be shadowed, so let the next parent pre-step re-inject it.
          if (config.projectContextIndex !== false) projectContextShown.delete(sessionId)
        }
      }
      return
    }
    if (event.type === 'turn/start') {
      store.updateReminder(sessionId, {
        currentTurn: Number(event.data?.turn) || 0,
        turnSteps: 0,
        turnHadToolResult: false,
        turnStartedAt: now(),
        stepsSinceReminder: 0,
        remindersThisTurn: 0,
        remindedOnce: false,
      })
      return
    }
    if (event.type === 'step/start') {
      const pendingMark = pendingReminderMarks.get(sessionId)
      if (pendingMark) {
        pendingReminderMarks.delete(sessionId)
        store.markReminderShown(sessionId, { turn: pendingMark.turn, countThisTurn: pendingMark.countThisTurn })
      }
      const reminder = store.getReminder(sessionId)
      store.updateReminder(sessionId, {
        currentTurn: Number(event.data?.turn) || reminder.currentTurn || 0,
        turnSteps: (reminder.turnSteps ?? 0) + 1,
        stepsSinceReminder: (reminder.stepsSinceReminder ?? 0) + 1,
      })
      return
    }
    if (event.type === 'tool/result') {
      store.updateReminder(sessionId, { turnHadToolResult: true })
      return
    }
    if (event.type === 'turn/end') {
      flushSummary(sessionId)
      scheduleDreamingIdle()
      const reason = event.data?.reason?.kind
      if (reason !== 'completed') return
      const effective = reminderFor(session)
      const reminder = store.getReminder(sessionId)
      const currentTurn = Number(event.data?.turn) || reminder.currentTurn || 0
      if (shouldRemindOnTurnEnd(reminder, effective, currentTurn)) {
        store.updateReminder(sessionId, {
          pendingTurnEnd: true,
          pendingTurnEndSteps: reminder.turnSteps ?? 0,
        })
      }
    }
  })

  ctx.on('session/disposed', session => {
    const sessionId = session?.id
    if (!sessionId) return
    pendingCompactionRestores.delete(sessionId)
    seenCompactionSeq.delete(sessionId)
    scopeMismatchNotified.delete(sessionId)
    projectContextShown.delete(sessionId)
    recallState.delete(sessionId)
  })

  ctx.effect(() => () => {
    for (const sessionId of [...summaryTimers.keys()]) {
      const timer = summaryTimers.get(sessionId)
      if (timer) clearTimeout(timer)
    }
    summaryTimers.clear()
    pendingReminderMarks.clear()
    recallState.clear()
    pendingCompactionRestores.clear()
    seenCompactionSeq.clear()
    scopeMismatchNotified.clear()
    projectContextShown.clear()
    clearDreamingIdleTimer()
    if (dreamingStartupTimer) {
      clearTimeout(dreamingStartupTimer)
      dreamingStartupTimer = null
    }
    dreamingInFlight = false
    clearInterval(pruneTimer)
    for (const sessionId of [...pendingSummaries.keys()]) flushSummary(sessionId)
    store.flushMetrics?.()
    ctx.logger.info?.('memex: unloaded')
  })

  ctx.logger.info?.(`memex: ready (store=${store.file}, profileMax=${config.profileMaxChars}, l1Max=${config.l1MaxChars})`)
}
