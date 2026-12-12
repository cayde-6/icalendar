import { CliError } from '../../shared/errors/cli-error.js'
import type { ContentLine } from './content-line.js'

/**
 * A DTSTART/DTEND value as it is written in ICS.
 * - `date`: all-day value `YYYYMMDD`
 * - `utc`: absolute time `YYYYMMDDTHHMMSSZ`
 * - `zoned`: wall-clock time `YYYYMMDDTHHMMSS` in an IANA time zone (TZID)
 * - `floating`: wall-clock time with no zone (only ever read, never written)
 */
export type IcsDateTime =
  | { kind: 'date', value: string }
  | { kind: 'utc', value: string }
  | { kind: 'zoned', value: string, tzid: string }
  | { kind: 'floating', value: string }

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/
const LOCAL_DATETIME = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/
const pad = (value: number, length = 2) => String(value).padStart(length, '0')

export const assertTimeZone = (tz: string): string => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return tz
  } catch {
    throw new CliError('invalid_timezone', `Unknown time zone: ${tz} (expected an IANA name such as Europe/Belgrade)`)
  }
}

const toUtcValue = (date: Date): string => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')

/** Wall-clock parts of an instant in the given time zone. */
export const zonedParts = (date: Date, tz: string) => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(date)
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value)
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour'), minute: get('minute'), second: get('second') }
}

const isValidCalendarDate = (year: number, month: number, day: number) => {
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

/**
 * Parse user input into an ICS date/time.
 * - `2026-05-07` → all-day date
 * - `2026-05-07T18:00` with `tz` → wall-clock time in that zone
 * - `2026-05-07T18:00+02:00` with `tz` → converted to wall-clock time in that zone
 * - anything else → absolute UTC time (inputs without offset use the system zone)
 */
export const parseDateInput = (input: string, tz?: string): IcsDateTime => {
  const value = input.trim()
  const dateMatch = DATE_ONLY.exec(value)
  if (dateMatch) {
    const [, y, m, d] = dateMatch
    if (!isValidCalendarDate(Number(y), Number(m), Number(d))) {
      throw new CliError('invalid_datetime', `Invalid date: ${input}`)
    }
    return { kind: 'date', value: `${y}${m}${d}` }
  }

  if (tz) {
    assertTimeZone(tz)
    const localMatch = LOCAL_DATETIME.exec(value)
    if (localMatch) {
      const [, y, m, d, hh, mm, ss = '00'] = localMatch
      if (!isValidCalendarDate(Number(y), Number(m), Number(d)) || Number(hh) > 23 || Number(mm) > 59 || Number(ss) > 59) {
        throw new CliError('invalid_datetime', `Invalid datetime: ${input}`)
      }
      return { kind: 'zoned', value: `${y}${m}${d}T${hh}${mm}${ss}`, tzid: tz }
    }
  }

  const date = new Date(value)
  if (!value || Number.isNaN(date.getTime())) {
    throw new CliError('invalid_datetime', `Invalid datetime: ${input}`)
  }

  if (tz) {
    const p = zonedParts(date, tz)
    return { kind: 'zoned', value: `${p.year}${pad(p.month)}${pad(p.day)}T${pad(p.hour)}${pad(p.minute)}${pad(p.second)}`, tzid: tz }
  }

  return { kind: 'utc', value: toUtcValue(date) }
}

/** Render `DTSTART`/`DTEND` (or any date property) as a content line. */
export const renderDateProperty = (name: string, dt: IcsDateTime): string => {
  if (dt.kind === 'date') return `${name};VALUE=DATE:${dt.value}`
  if (dt.kind === 'zoned') return `${name};TZID=${dt.tzid}:${dt.value}`
  return `${name}:${dt.value}`
}

/** Read a date property that was parsed from ICS. */
export const fromContentLine = (line: ContentLine): IcsDateTime => {
  const value = line.value.trim()
  if (line.params.VALUE?.toUpperCase() === 'DATE' || /^\d{8}$/.test(value)) return { kind: 'date', value }
  if (value.endsWith('Z')) return { kind: 'utc', value }
  if (line.params.TZID) return { kind: 'zoned', value, tzid: line.params.TZID }
  return { kind: 'floating', value }
}

/** Interpret the digits of a value as if they were UTC (for wall-clock arithmetic). */
export const naiveMillis = (dt: IcsDateTime): number => {
  const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})Z?)?$/.exec(dt.value)
  if (!match) throw new CliError('invalid_datetime', `Cannot read ICS date value: ${dt.value}`)
  const [, y, m, d, hh = '0', mm = '0', ss = '0'] = match
  return Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss))
}

/** Same kind/zone as `dt`, shifted by `ms` of wall-clock time. */
export const shiftDateTime = (dt: IcsDateTime, ms: number): IcsDateTime => {
  const date = new Date(naiveMillis(dt) + ms)
  const ymd = `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}`
  if (dt.kind === 'date') return { kind: 'date', value: ymd }
  const time = `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`
  if (dt.kind === 'utc') return { kind: 'utc', value: `${ymd}T${time}Z` }
  return { ...dt, value: `${ymd}T${time}` }
}

export const DAY_MS = 24 * 60 * 60 * 1000

/** Human-readable rendering used by the text output. */
export const formatDateTime = (dt: IcsDateTime): string => {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z?))?$/.exec(dt.value)
  if (!m) return dt.value
  const [, y, mo, d, hh, mi, , z] = m
  if (dt.kind === 'date' || hh === undefined) return `${y}-${mo}-${d}`
  const base = `${y}-${mo}-${d} ${hh}:${mi}`
  if (z) return `${base} UTC`
  if (dt.kind === 'zoned') return `${base} (${dt.tzid})`
  return base
}
