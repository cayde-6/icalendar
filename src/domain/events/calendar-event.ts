export type CalendarEventAttendee = {
  email: string
  commonName?: string
  /** PARTSTAT, e.g. NEEDS-ACTION, ACCEPTED, DECLINED. */
  status?: string
}

export type CalendarEvent = {
  summary: string
  /** Raw ICS value of DTSTART, e.g. `20260507T160000Z`, `20260507T180000` or `20260507`. */
  start?: string
  /** Raw ICS value of DTEND. For all-day events this is the exclusive end day. */
  end?: string
  description?: string
  location?: string
  url: string
  uid?: string
  allDay?: boolean
  /** TZID of DTSTART, when the event is pinned to a time zone. */
  timeZone?: string
  /** RRULE value for recurring events. */
  recurrence?: string
  /** RECURRENCE-ID of an overridden or expanded occurrence. */
  recurrenceId?: string
  status?: string
  organizer?: string
  attendees?: CalendarEventAttendee[]
  /** Reminder TRIGGER values, e.g. `-PT15M`. */
  alarms?: string[]
}
