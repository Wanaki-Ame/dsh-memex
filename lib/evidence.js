import { checksum, textOfContent } from './util.js'

export function sessionEvents(session) {
  if (typeof session?.ownEvents === 'function') return [...session.ownEvents()]
  if (typeof session?.snapshotEvents === 'function') return [...session.snapshotEvents()]
  return []
}

export function eventIndexFor(event, fallback) {
  return fallback
}

function eventPosition(events, event) {
  if (Number.isInteger(event?.seq)) {
    const bySeq = events.findIndex(candidate => candidate?.seq === event.seq)
    if (bySeq >= 0) return bySeq
  }
  return events.indexOf(event)
}

function resultCallId(events, resultIndex) {
  const event = events[resultIndex]
  const direct = event?.data?.message?.toolCallId ?? event?.data?.callId
  if (direct) return String(direct)
  for (let index = resultIndex - 1; index >= 0; index--) {
    if (events[index]?.type === 'tool/call' && events[index]?.data?.callId) return String(events[index].data.callId)
  }
  return ''
}

export function previousSuccessfulToolResult(events, beforeIndex) {
  for (let index = beforeIndex - 1; index >= 0; index--) {
    const event = events[index]
    if (event?.type !== 'tool/result') continue
    if (event.data?.error || event.data?.message?.isError === true) return undefined
    return { index, toolCallId: resultCallId(events, index) }
  }
  return undefined
}

export function evidenceSupportsContent(evidence, content, session) {
  const expected = String(content ?? '').replace(/\s+/g, ' ').trim()
  if (!expected) return false
  const events = sessionEvents(session)
  for (const item of Array.isArray(evidence) ? evidence : []) {
    let event
    if (Number.isInteger(item.eventIndex)) {
      event = events[item.eventIndex] ?? events.find(candidate => candidate?.seq === item.eventIndex)
    }
    if (!event || event.type !== 'assistant/message') continue
    const text = markerLines(textOfContent(event.data?.message?.content)).join(' ').replace(/\s+/g, ' ').trim()
    if (!text) continue
    if (text.includes(expected)) return true
    if (typeof item.quote === 'string') {
      const quote = item.quote.replace(/\s+/g, ' ').trim()
      if (quote && (expected.startsWith(quote) || quote.startsWith(expected))) return true
    }
  }
  return false
}

export function markerLines(text) {
  const out = []
  let fenced = false
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (/^\s*```/.test(line)) {
      fenced = !fenced
      continue
    }
    if (fenced) continue
    if (/^\s*>/.test(line)) continue
    out.push(line)
  }
  return out
}

function quoteAllowed(text, quote) {
  let fenced = false
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (/^\s*```/.test(line)) {
      fenced = !fenced
      continue
    }
    if (fenced) continue
    if (/^\s*>/.test(line)) continue
    if (line.includes(quote)) return true
  }
  return false
}

export function verifyEvidenceItem(item, session) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    return { ok: false, verified: false, error: 'EVIDENCE_INVALID: evidence item must be an object' }
  }
  if (typeof item.quote !== 'string' || item.quote.trim() === '') {
    return { ok: false, verified: false, error: 'EVIDENCE_INVALID: evidence quote must be non-empty' }
  }
  if (item.quoteHash !== undefined && item.quoteHash !== checksum(item.quote)) {
    return { ok: false, verified: false, error: 'EVIDENCE_QUOTE_HASH_MISMATCH: quoteHash does not match quote' }
  }
  if (!session) return { ok: false, verified: false, error: 'EVIDENCE_UNVERIFIED: live session is unavailable' }
  if (item.sessionId && String(item.sessionId) !== String(session.id)) {
    return { ok: false, verified: false, error: 'EVIDENCE_SESSION_MISMATCH: evidence belongs to another session' }
  }
  if (!Number.isInteger(item.eventIndex)) {
    return { ok: false, verified: false, error: 'EVIDENCE_UNVERIFIED: eventIndex is required' }
  }
  const events = sessionEvents(session)
  let event
  if (item.eventIndex >= 0 && item.eventIndex < events.length) event = events[item.eventIndex]
  else if (Number.isInteger(item.eventIndex)) event = events.find(candidate => candidate?.seq === item.eventIndex)
  if (!event) return { ok: false, verified: false, error: 'EVIDENCE_EVENT_NOT_FOUND: eventIndex not found in session' }
  if (event.type !== 'assistant/message') {
    return { ok: false, verified: false, error: 'EVIDENCE_NOT_ASSISTANT: evidence must point to an assistant message' }
  }
  const text = textOfContent(event.data?.message?.content)
  if (item.turn !== undefined && Number(item.turn) !== Number(event.data?.turn)) {
    return { ok: false, verified: false, error: 'EVIDENCE_TURN_MISMATCH: turn does not match event' }
  }
  if (item.step !== undefined && Number(item.step) !== Number(event.data?.step)) {
    return { ok: false, verified: false, error: 'EVIDENCE_STEP_MISMATCH: step does not match event' }
  }
  if (!quoteAllowed(text, item.quote)) {
    return { ok: false, verified: false, error: 'EVIDENCE_QUOTE_NOT_FOUND: quote not found outside code blocks/quotes' }
  }
  const result = previousSuccessfulToolResult(events, eventPosition(events, event))
  if (!result) return { ok: false, verified: false, error: 'EVIDENCE_NO_TOOL_RESULT: no successful tool result precedes the quote' }
  if (item.toolCallId && result.toolCallId && String(item.toolCallId) !== result.toolCallId) {
    return { ok: false, verified: false, error: 'EVIDENCE_TOOL_CALL_MISMATCH: toolCallId does not match nearest successful tool result' }
  }
  return { ok: true, verified: true, error: '' }
}

export function verifyEvidence(evidence, session) {
  const items = Array.isArray(evidence) ? evidence : []
  if (items.length === 0) return { verified: false, ok: false, error: 'EVIDENCE_REQUIRED: no evidence items' }
  for (const item of items) {
    const result = verifyEvidenceItem(item, session)
    if (!result.ok) return result
  }
  return { verified: true, ok: true, error: '' }
}
