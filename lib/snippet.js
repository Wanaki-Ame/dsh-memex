import { redactSecrets } from './util.js'

function clean(value) {
  return redactSecrets(String(value ?? '')).replace(/\s+/g, ' ').trim()
}

function clipWithEllipsis(text, maxChars) {
  if (maxChars <= 0) return ''
  if (text.length <= maxChars) return text
  if (maxChars === 1) return '…'
  return `${text.slice(0, maxChars - 1).trimEnd()}…`
}

function snippetWindow(text, hitIndex, maxChars) {
  if (text.length <= maxChars) return text
  const limit = Math.max(5, maxChars)
  const needsPrefix = hitIndex > 0
  // Keep roughly 2/3 of the budget before the hit and 1/3 after it, while
  // reserving one char for the ellipsis on each omitted side.
  let start = Math.max(0, hitIndex - Math.floor((limit - (needsPrefix ? 1 : 0) - 1) / 3))
  let end = Math.min(text.length, start + limit - (needsPrefix ? 1 : 0) - 1)
  if (end === text.length) {
    // No trailing ellipsis is needed near the end; use the freed char if any.
    start = Math.max(0, text.length - limit + (needsPrefix ? 1 : 0))
    end = text.length
  } else if (hitIndex >= end) {
    end = Math.min(text.length, hitIndex + 1)
    start = Math.max(0, end - limit)
  }
  const prefix = start > 0 ? '…' : ''
  const suffix = end < text.length ? '…' : ''
  let output = `${prefix}${text.slice(start, end)}${suffix}`
  if (output.length > limit) output = `${output.slice(0, limit - 1).trimEnd()}…`
  return output
}

/**
 * Return a bounded, redacted, single-line excerpt centered on the first matching
 * query term in the record body. Falls back to the beginning when the match
 * happened only in metadata (title/tags/triggers) or no term appears in body.
 */
export function matchedSnippet(content, {
  query = '',
  terms = [],
  maxChars = 240,
} = {}) {
  const text = clean(content)
  if (!text) return ''
  const limit = Math.max(1, Math.floor(Number(maxChars) || 240))
  if (text.length <= limit) return text
  if (limit <= 4) return clipWithEllipsis(text, limit)

  const candidates = []
  const add = (value) => {
    const valueText = String(value ?? '').trim()
    if (valueText && !candidates.includes(valueText)) candidates.push(valueText)
  }
  add(query)
  for (const term of Array.isArray(terms) ? terms : []) add(term)
  if (candidates.length === 0) return clipWithEllipsis(text, limit)

  const lower = text.toLowerCase()
  let hitIndex = -1
  for (const candidate of candidates) {
    const index = lower.indexOf(candidate.toLowerCase())
    if (index >= 0) {
      hitIndex = index
      break
    }
  }
  if (hitIndex < 0) return clipWithEllipsis(text, limit)
  return snippetWindow(text, hitIndex, limit)
}
