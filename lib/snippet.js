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

function snippetWindow(text, hitIndex, hitLength, maxChars) {
  if (text.length <= maxChars) return text
  const limit = Math.max(5, maxChars)
  const hitLen = Math.max(1, Math.min(Number(hitLength) || 1, limit - 2))
  const hitEnd = Math.min(text.length, hitIndex + hitLen)
  // Keep roughly 2/3 of the non-hit budget before the hit and 1/3 after it,
  // reserving one char for each omitted-side ellipsis. Near either edge the
  // spare room shifts to the other side so the full window stays useful.
  const interior = Math.max(0, limit - 2 - hitLen)
  const before = Math.floor((interior * 2) / 3)
  const after = interior - before
  let start = Math.max(0, hitIndex - before)
  let end = Math.min(text.length, hitEnd + after)
  if (end === text.length) {
    // No trailing ellipsis is needed near the end; use the freed char if any.
    start = Math.max(0, text.length - limit + (start > 0 ? 1 : 0))
  } else if (start === 0) {
    end = Math.min(text.length, limit - 1)
    if (end < hitEnd) {
      end = Math.min(text.length, hitEnd)
      start = Math.max(0, end - (limit - 1))
    }
  } else if (end < hitEnd) {
    end = hitEnd
    start = Math.max(0, end - (limit - 1))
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
  let hitLength = 1
  for (const candidate of candidates) {
    const index = lower.indexOf(candidate.toLowerCase())
    if (index >= 0) {
      hitIndex = index
      hitLength = candidate.length
      break
    }
  }
  if (hitIndex < 0) return clipWithEllipsis(text, limit)
  return snippetWindow(text, hitIndex, hitLength, limit)
}
