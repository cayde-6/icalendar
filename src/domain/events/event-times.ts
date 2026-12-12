import { CliError } from '../../shared/errors/cli-error.js'
import { DAY_MS, naiveMillis, parseDateInput, shiftDateTime, type IcsDateTime } from '../ics/datetime.js'

const HOUR_MS = 60 * 60 * 1000

export type EventTimes = { start: IcsDateTime, end: IcsDateTime }

/**
 * Turn user-facing start/end input into DTSTART/DTEND values.
 * All-day ends are inclusive for the user and exclusive in ICS (RFC 5545).
 */
export const resolveEventTimes = (startInput: string, endInput: string | undefined, timeZone?: string): EventTimes => {
  const start = parseDateInput(startInput, timeZone)

  if (start.kind === 'date') {
    if (endInput === undefined) return { start, end: shiftDateTime(start, DAY_MS) }
    const lastDay = parseDateInput(endInput, timeZone)
    if (lastDay.kind !== 'date') {
      throw new CliError('invalid_time_range', 'An all-day event needs a date-only --end (YYYY-MM-DD)')
    }
    if (naiveMillis(lastDay) < naiveMillis(start)) {
      throw new CliError('invalid_time_range', 'Event end must not be before its start')
    }
    return { start, end: shiftDateTime(lastDay, DAY_MS) }
  }

  if (endInput === undefined) return { start, end: shiftDateTime(start, HOUR_MS) }
  const end = parseDateInput(endInput, timeZone)
  if (end.kind === 'date') {
    throw new CliError('invalid_time_range', 'A timed event needs a date-time --end, not a date')
  }
  if (naiveMillis(end) <= naiveMillis(start)) {
    throw new CliError('invalid_time_range', 'Event end must be after its start')
  }
  return { start, end }
}
