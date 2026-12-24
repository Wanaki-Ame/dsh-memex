import { redactSecrets } from './util.js'

export const SOURCE_LABELS = {
  user: '用户/面板',
  distill: '会话提纯',
  import: 'GA 导入',
}

export const EVIDENCE_STATUS_LABELS = {
  verified: 'verified',
  unverified: 'unverified',
  not_required: 'not_required',
}

export function normalizeSource(source) {
  const value = String(source ?? 'user')
  return Object.prototype.hasOwnProperty.call(SOURCE_LABELS, value) ? value : 'user'
}

export function sourceLabel(source) {
  return SOURCE_LABELS[normalizeSource(source)]
}

export function shortSessionId(sessionId, length = 8) {
  const raw = redactSecrets(String(sessionId ?? '')).replace(/^session-/, '').trim()
  if (!raw) return ''
  return raw.length > length ? raw.slice(0, length) : raw
}

export function oneLine(value, max = 160) {
  const text = redactSecrets(String(value ?? '')).replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (max <= 0 || text.length <= max) return text
  return `${text.slice(0, Math.max(0, max - 1))}…`
}

function intOrZero(value) {
  const n = Number(value)
  return Number.isFinite(n) ? Math.trunc(n) : 0
}

export function describeProvenance(record, {
  maxEvidence = 2,
  quoteChars = 160,
  includeQuote = false,
} = {}) {
  const source = normalizeSource(record?.source)
  const evidence = Array.isArray(record?.evidence) ? record.evidence : []
  const refs = evidence.slice(0, Math.max(0, Number(maxEvidence) || 0)).map(item => {
    const ref = {
      sessionId: redactSecrets(String(item?.sessionId ?? '')).slice(0, 96),
      turn: intOrZero(item?.turn),
      step: intOrZero(item?.step),
    }
    if (item?.eventIndex !== undefined) ref.eventIndex = intOrZero(item.eventIndex)
    if (item?.toolCallId) ref.toolCallId = redactSecrets(String(item.toolCallId)).slice(0, 120)
    if (item?.quoteHash) ref.quoteHash = redactSecrets(String(item.quoteHash)).slice(0, 128)
    if (includeQuote && typeof item?.quote === 'string' && item.quote) {
      ref.quote = oneLine(item.quote, Math.max(1, Number(quoteChars) || 160))
    }
    return ref
  })
  const evidenceStatus = Object.prototype.hasOwnProperty.call(EVIDENCE_STATUS_LABELS, record?.evidenceStatus)
    ? record.evidenceStatus
    : 'not_required'
  return {
    source,
    sourceLabel: SOURCE_LABELS[source],
    evidenceStatus,
    evidenceCount: evidence.length,
    evidenceRefs: refs,
    triggers: (Array.isArray(record?.triggers) ? record.triggers : []).map(item => oneLine(item, 48)).filter(Boolean),
    tags: (Array.isArray(record?.tags) ? record.tags : []).map(item => oneLine(item, 48)).filter(Boolean),
    editedBy: typeof record?.editedBy === 'string' ? oneLine(record.editedBy, 48) : '',
    createdAt: intOrZero(record?.createdAt),
    updatedAt: intOrZero(record?.updatedAt),
    status: String(record?.status ?? 'active'),
  }
}

export function formatSourceSegment(provenance, {
  maxChars = 44,
  includeQuote = false,
  quoteChars = 160,
} = {}) {
  const prov = provenance ?? {}
  const count = Number(prov.evidenceCount) || 0
  const first = (prov.evidenceRefs ?? [])[0]
  let text = `${prov.sourceLabel ?? sourceLabel(prov.source)}·证据${count}`
  if (count > 0 && first?.sessionId) {
    text += `·sess ${shortSessionId(first.sessionId)}/t${Number(first.turn) || 0}`
  }
  if (includeQuote && first?.quote) {
    text += `·“${oneLine(first.quote, Math.max(1, Number(quoteChars) || 160))}”`
  }
  return oneLine(text, Math.max(1, Number(maxChars) || 44))
}

const FIELD_LABELS = { triggers: '触发词', title: '标题', tags: '标签', content: '正文' }
const FIELD_ORDER = ['triggers', 'title', 'tags', 'content']

export function formatMatchWhy(match, { maxChars = 28 } = {}) {
  if (!match) return ''
  const byField = match.byField ?? {}
  const terms = []
  for (const field of FIELD_ORDER) {
    const values = (byField[field] ?? []).slice(0, 2)
    if (values.length > 0) terms.push(`${FIELD_LABELS[field]}${values.join('+')}`)
  }
  if (terms.length === 0) {
    const fallback = (match.matched ?? match.terms ?? []).slice(0, 2)
    if (fallback.length > 0) terms.push(fallback.join('+'))
  }
  const score = Number(match.score)
  const scorePart = Number.isFinite(score) ? `分=${Math.trunc(score)}` : ''
  if (terms.length === 0 && !scorePart) return ''
  return oneLine([...terms, scorePart].filter(Boolean).join('·'), Math.max(1, Number(maxChars) || 28))
}
