import { zonedParts } from './datetime.js'

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS
const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
const pad = (value: number, length = 2) => String(value).padStart(length, '0')

/** UTC offset of `tz` at `instant`, in minutes. */
export const offsetMinutes = (instant: number, tz: string): number => {
  const p = zonedParts(new Date(instant), tz)
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  return Math.round((asUtc - Math.floor(instant / 1000) * 1000) / 60000)
}

const formatOffset = (minutes: number): string => {
  const sign = minutes < 0 ? '-' : '+'
  const abs = Math.abs(minutes)
  return `${sign}${pad(Math.floor(abs / 60))}${pad(abs % 60)}`
}

type Transition = { at: number, from: number, to: number }

const findTransitions = (year: number, tz: string): Transition[] => {
  const transitions: Transition[] = []
  const end = Date.UTC(year + 1, 0, 1)
  let cursor = Date.UTC(year, 0, 1)
  let previous = offsetMinutes(cursor, tz)

  while (cursor < end) {
    const next = cursor + DAY_MS
    const offset = offsetMinutes(next, tz)
    if (offset !== previous) {
      // Narrow the change down to the minute.
      let low = cursor
      let high = next
      while (high - low > 60000) {
        const mid = low + Math.floor((high - low) / 120000) * 60000
        if (offsetMinutes(mid, tz) === previous) low = mid
        else high = mid
      }
      transitions.push({ at: high, from: previous, to: offset })
      previous = offset
    }
    cursor = next
  }

  return transitions
}

const observance = (transition: Transition, kind: 'STANDARD' | 'DAYLIGHT'): string[] => {
  // DTSTART of an observance is the local time *before* the change.
  const local = new Date(transition.at + transition.from * 60000)
  const year = local.getUTCFullYear()
  const month = local.getUTCMonth() + 1
  const day = local.getUTCDate()
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const ordinal = day + 7 > daysInMonth ? -1 : Math.ceil(day / 7)
  const weekday = WEEKDAYS[local.getUTCDay()]

  return [
    `BEGIN:${kind}`,
    `DTSTART:${year}${pad(month)}${pad(day)}T${pad(local.getUTCHours())}${pad(local.getUTCMinutes())}00`,
    `TZOFFSETFROM:${formatOffset(transition.from)}`,
    `TZOFFSETTO:${formatOffset(transition.to)}`,
    `RRULE:FREQ=YEARLY;BYMONTH=${month};BYDAY=${ordinal}${weekday}`,
    `END:${kind}`,
  ]
}

/**
 * Build a VTIMEZONE component for an IANA zone from the runtime's tz database.
 * Rules are derived from the transitions of the year before `year`, which is
 * accurate for zones whose DST rules have not changed recently.
 */
export const buildVTimezone = (tzid: string, year: number): string[] => {
  const transitions = findTransitions(year - 1, tzid)
  const lines = ['BEGIN:VTIMEZONE', `TZID:${tzid}`]

  if (transitions.length < 2) {
    const offset = formatOffset(offsetMinutes(Date.UTC(year, 0, 1), tzid))
    lines.push('BEGIN:STANDARD', 'DTSTART:19700101T000000', `TZOFFSETFROM:${offset}`, `TZOFFSETTO:${offset}`, 'END:STANDARD')
  } else {
    for (const transition of transitions.slice(0, 2)) {
      lines.push(...observance(transition, transition.to > transition.from ? 'DAYLIGHT' : 'STANDARD'))
    }
  }

  lines.push('END:VTIMEZONE')
  return lines
}
