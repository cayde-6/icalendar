import type { CalendarEvent, CalendarEventAttendee } from '../../domain/events/calendar-event.js'
import { parseContentLine, unescapeText, unfoldLines, type ContentLine } from '../../domain/ics/content-line.js'
import { fromContentLine } from '../../domain/ics/datetime.js'

type RawEvent = { props: ContentLine[], alarms: string[] }

/** Collect the top-level properties of every VEVENT (nested VALARMs kept apart). */
const collectEvents = (ics: string): RawEvent[] => {
  const events: RawEvent[] = []
  const stack: string[] = []
  let current: RawEvent | undefined

  for (const raw of unfoldLines(ics)) {
    // A content line without a value separator is malformed; ignore it.
    if (!raw.includes(':')) continue
    const line = parseContentLine(raw)

    if (line.name === 'BEGIN') {
      const component = line.value.trim().toUpperCase()
      stack.push(component)
      if (component === 'VEVENT' && stack.length <= 2) {
        current = { props: [], alarms: [] }
        events.push(current)
      }
      continue
    }

    if (line.name === 'END') {
      const component = stack.pop()
      if (component === 'VEVENT') current = undefined
      continue
    }

    if (!current) continue
    const component = stack[stack.length - 1]
    if (component === 'VEVENT') current.props.push(line)
    else if (component === 'VALARM' && line.name === 'TRIGGER') current.alarms.push(line.value.trim())
  }

  return events
}

const mailto = (value: string) => value.trim().replace(/^mailto:/i, '')

const toEvent = ({ props, alarms }: RawEvent, url: string): CalendarEvent => {
  const prop = (name: string) => props.find((line) => line.name === name)
  const text = (name: string) => {
    const line = prop(name)
    return line ? unescapeText(line.value) : undefined
  }

  const dtstart = prop('DTSTART')
  const dtend = prop('DTEND')
  const start = dtstart ? fromContentLine(dtstart) : undefined
  const attendees: CalendarEventAttendee[] = props
    .filter((line) => line.name === 'ATTENDEE')
    .map((line) => ({
      email: mailto(line.value),
      ...(line.params.CN ? { commonName: line.params.CN } : {}),
      ...(line.params.PARTSTAT ? { status: line.params.PARTSTAT.toUpperCase() } : {}),
    }))
  const organizer = prop('ORGANIZER')

  const event: CalendarEvent = {
    summary: text('SUMMARY') ?? 'Untitled event',
    start: dtstart?.value.trim(),
    end: dtend?.value.trim(),
    description: text('DESCRIPTION'),
    location: text('LOCATION'),
    url,
    uid: prop('UID')?.value.trim(),
    allDay: start ? start.kind === 'date' : undefined,
    timeZone: start?.kind === 'zoned' ? start.tzid : undefined,
    recurrence: prop('RRULE')?.value.trim(),
    recurrenceId: prop('RECURRENCE-ID')?.value.trim(),
    status: prop('STATUS')?.value.trim().toUpperCase(),
    organizer: organizer ? mailto(organizer.value) : undefined,
    attendees: attendees.length ? attendees : undefined,
    alarms: alarms.length ? alarms : undefined,
  }

  // Drop undefined keys so JSON output stays compact.
  return Object.fromEntries(Object.entries(event).filter(([, value]) => value !== undefined)) as CalendarEvent
}

/** Parse every VEVENT in a calendar object (a recurring series can hold several). */
export const parseCalendarEvents = (raw: unknown, url: string): CalendarEvent[] => {
  const ics = typeof raw === 'string' ? raw : ''
  const events = collectEvents(ics)
  return events.length ? events.map((event) => toEvent(event, url)) : [toEvent({ props: [], alarms: [] }, url)]
}

/** Parse the main VEVENT of a calendar object. */
export const parseCalendarEvent = (raw: unknown, url: string): CalendarEvent => {
  const events = parseCalendarEvents(raw, url)
  return events.find((event) => !event.recurrenceId) ?? events[0]
}
