import { CliError } from '../../shared/errors/cli-error.js'
import { escapeText } from './content-line.js'

const RRULE_PARTS = new Set([
  'FREQ', 'UNTIL', 'COUNT', 'INTERVAL', 'BYSECOND', 'BYMINUTE', 'BYHOUR', 'BYDAY',
  'BYMONTHDAY', 'BYYEARDAY', 'BYWEEKNO', 'BYMONTH', 'BYSETPOS', 'WKST',
])
const FREQUENCIES = new Set(['SECONDLY', 'MINUTELY', 'HOURLY', 'DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'])
const SHORTCUTS: Record<string, string> = {
  daily: 'FREQ=DAILY',
  weekly: 'FREQ=WEEKLY',
  weekdays: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
  monthly: 'FREQ=MONTHLY',
  yearly: 'FREQ=YEARLY',
}

/**
 * Validate and normalize a recurrence rule. Accepts a shortcut
 * (`daily`, `weekly`, `weekdays`, `monthly`, `yearly`) or an RFC 5545 RRULE
 * value such as `FREQ=WEEKLY;COUNT=10` (an optional `RRULE:` prefix is ignored).
 */
export const parseRecurrenceRule = (input: string): string => {
  const trimmed = input.trim()
  const shortcut = SHORTCUTS[trimmed.toLowerCase()]
  if (shortcut) return shortcut

  const value = trimmed.replace(/^RRULE:/i, '').toUpperCase()
  const parts = value.split(';').filter(Boolean)
  const seen = new Map<string, string>()

  for (const part of parts) {
    const [key, partValue, extra] = part.split('=')
    if (!key || !partValue || extra !== undefined || !RRULE_PARTS.has(key) || seen.has(key)) {
      throw new CliError('invalid_rrule', `Invalid recurrence rule: ${input}`)
    }
    seen.set(key, partValue)
  }

  if (!FREQUENCIES.has(seen.get('FREQ') ?? '')) {
    throw new CliError('invalid_rrule', `Recurrence rule needs FREQ=DAILY|WEEKLY|MONTHLY|YEARLY|…: ${input}`)
  }
  if (seen.has('COUNT') && seen.has('UNTIL')) {
    throw new CliError('invalid_rrule', 'Recurrence rule cannot have both COUNT and UNTIL')
  }

  return parts.join(';')
}

/**
 * Parse a reminder offset like `15m`, `1h`, `2d`, `1h30m` or `0` (at start)
 * into an ICS duration such as `-PT15M`.
 */
export const parseAlarmOffset = (input: string): string => {
  const value = input.trim().toLowerCase()
  if (value === '0' || value === '0m') return 'PT0S'

  const match = /^(?:(\d+)w)?(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m)?$/.exec(value)
  if (!value || !match || match.slice(1).every((part) => part === undefined)) {
    throw new CliError('invalid_alarm', `Invalid reminder: ${input} (use e.g. 15m, 1h, 2d, 1h30m)`)
  }

  const [, w, d, h, m] = match
  if (w && !d && !h && !m) return `-P${Number(w)}W`
  const days = Number(w ?? 0) * 7 + Number(d ?? 0)
  const time = `${h ? `${Number(h)}H` : ''}${m ? `${Number(m)}M` : ''}`
  return `-P${days ? `${days}D` : ''}${time ? `T${time}` : ''}`
}

export const renderAlarm = (trigger: string, summary: string): string[] => [
  'BEGIN:VALARM',
  'ACTION:DISPLAY',
  `DESCRIPTION:${escapeText(summary)}`,
  `TRIGGER:${trigger}`,
  'END:VALARM',
]
