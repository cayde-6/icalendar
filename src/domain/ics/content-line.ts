// RFC 5545 content-line helpers: escaping, folding, unfolding and parsing.

/** Escape a TEXT value (RFC 5545 §3.3.11). */
export const escapeText = (value: string): string => value
  .replace(/\\/g, '\\\\')
  .replace(/\r\n|\r|\n/g, '\\n')
  .replace(/,/g, '\\,')
  .replace(/;/g, '\\;')

/** Reverse of {@link escapeText}. */
export const unescapeText = (value: string): string => value.replace(
  /\\([\\;,nN])/g,
  (_match, char: string) => (char === 'n' || char === 'N' ? '\n' : char),
)

/** Quote a parameter value when it contains characters that are not allowed bare. */
export const quoteParam = (value: string): string => {
  const cleaned = value.replace(/["\r\n]/g, '')
  return /[;:,]/.test(cleaned) ? `"${cleaned}"` : cleaned
}

const encoder = new TextEncoder()
const MAX_OCTETS = 75

/**
 * Fold a content line so that no physical line exceeds 75 octets
 * (RFC 5545 §3.1). Never splits a UTF-8 multi-byte character.
 */
export const foldLine = (line: string): string => {
  if (encoder.encode(line).length <= MAX_OCTETS) return line

  const parts: string[] = []
  let current = ''
  let currentOctets = 0
  // Continuation lines start with a space, which counts toward the limit.
  let limit = MAX_OCTETS

  for (const char of line) {
    const octets = encoder.encode(char).length
    if (currentOctets + octets > limit) {
      parts.push(current)
      current = ''
      currentOctets = 0
      limit = MAX_OCTETS - 1
    }
    current += char
    currentOctets += octets
  }
  parts.push(current)

  return parts.join('\r\n ')
}

/** Join logical lines into an ICS document with folding and CRLF endings. */
export const serializeLines = (lines: string[]): string => `${lines.map(foldLine).join('\r\n')}\r\n`

/** Split an ICS document into unfolded logical lines (empty lines dropped). */
export const unfoldLines = (ics: string): string[] => ics
  .replace(/\r\n|\r/g, '\n')
  .replace(/\n[ \t]/g, '')
  .split('\n')
  .filter((line) => line.length > 0)

export type ContentLine = {
  name: string
  params: Record<string, string>
  value: string
}

/** Parse `NAME;PARAM=VALUE;PARAM="QUOTED":value` into its parts. */
export const parseContentLine = (line: string): ContentLine => {
  let index = 0
  let inQuotes = false
  let valueStart = -1
  const segments: string[] = []
  let segmentStart = 0

  for (; index < line.length; index += 1) {
    const char = line[index]
    if (char === '"') inQuotes = !inQuotes
    else if (!inQuotes && char === ';') {
      segments.push(line.slice(segmentStart, index))
      segmentStart = index + 1
    } else if (!inQuotes && char === ':') {
      segments.push(line.slice(segmentStart, index))
      valueStart = index + 1
      break
    }
  }

  if (valueStart === -1) {
    return { name: line.trim().toUpperCase(), params: {}, value: '' }
  }

  const [name, ...rawParams] = segments
  const params: Record<string, string> = {}
  for (const raw of rawParams) {
    const eq = raw.indexOf('=')
    if (eq === -1) continue
    params[raw.slice(0, eq).toUpperCase()] = raw.slice(eq + 1).replace(/^"(.*)"$/, '$1')
  }

  return { name: name.toUpperCase(), params, value: line.slice(valueStart) }
}

/** Property name of a raw content line, upper-cased. */
export const propertyName = (line: string): string => {
  const end = line.search(/[;:]/)
  return (end === -1 ? line : line.slice(0, end)).toUpperCase()
}
