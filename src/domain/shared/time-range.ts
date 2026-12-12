import { CliError } from '../../shared/errors/cli-error.js'

export type TimeRange = {
  start: string
  end: string
}

export const toCalDavTime = (date: Date): string => {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
}

export const addDays = (date: Date, days: number): Date => {
  const next = new Date(date)
  next.setUTCDate(next.getUTCDate() + days)
  return next
}

export const buildTimeRange = (start?: string, end?: string): TimeRange | undefined => {
  if (!start && !end) return undefined

  const endDate = end ? new Date(end) : undefined
  const startDate = start ? new Date(start) : endDate ? addDays(endDate, -30) : new Date()
  const resolvedEndDate = endDate ?? addDays(startDate, 30)

  if (Number.isNaN(startDate.getTime()) || Number.isNaN(resolvedEndDate.getTime())) {
    throw new CliError('invalid_time_range', 'Invalid time range: --from/--to (or CALDAV_RANGE_START/CALDAV_RANGE_END) must be dates or date-times')
  }

  if (startDate >= resolvedEndDate) {
    throw new CliError('invalid_time_range', 'Time range start (--from / CALDAV_RANGE_START) must be earlier than its end (--to / CALDAV_RANGE_END)')
  }

  return {
    start: toCalDavTime(startDate),
    end: toCalDavTime(resolvedEndDate),
  }
}
