export type EventAttendee = {
  email: string
  commonName?: string
}

export type EventDraft = {
  summary: string
  /** `YYYY-MM-DD` for an all-day event, otherwise an ISO 8601 date-time. */
  start: string
  /**
   * Optional. For all-day events this is the last day (inclusive) and defaults
   * to the start day. For timed events it defaults to one hour after `start`.
   */
  end?: string
  /** IANA time zone, e.g. `Europe/Belgrade`. Times are written with TZID instead of UTC. */
  timeZone?: string
  description?: string
  location?: string
  attendees?: EventAttendee[]
  /** RRULE value (`FREQ=WEEKLY;COUNT=10`) or a shortcut: daily, weekly, weekdays, monthly, yearly. */
  recurrence?: string
  /** Reminders before the start, e.g. `['15m', '1d']`. */
  alarms?: string[]
}

export type EventUpdate = {
  url: string
  summary?: string
  start?: string
  end?: string
  timeZone?: string
  /** An empty string removes the description. */
  description?: string
  /** An empty string removes the location. */
  location?: string
  attendees?: EventAttendee[]
  removeAttendees?: string[]
  /** New recurrence rule, or `null` to make the event non-recurring. */
  recurrence?: string | null
}

export type EventMutationResult = {
  ok: boolean
  calendarName: string
  url: string
}

/** True when an update would change something in the event. */
export const hasEventChanges = (update: Omit<EventUpdate, 'url'>): boolean => [
  update.summary, update.start, update.end, update.description, update.location, update.recurrence,
].some((value) => value !== undefined) || Boolean(update.attendees?.length || update.removeAttendees?.length)
