import type { ListCalendarsResult } from '../../app/use-cases/calendars/list-calendars.js'
import type { ListEventsResult } from '../../app/use-cases/events/list-events.js'
import type { GetEventResult } from '../../app/use-cases/events/get-event.js'
import type { CalendarEvent } from '../../domain/events/calendar-event.js'
import type { EventMutationResult } from '../../domain/events/event-draft.js'
import { DAY_MS, formatDateTime, shiftDateTime, type IcsDateTime } from '../../domain/ics/datetime.js'

const toDateTime = (value: string, event: CalendarEvent): IcsDateTime => {
  if (/^\d{8}$/.test(value)) return { kind: 'date', value }
  if (value.endsWith('Z')) return { kind: 'utc', value }
  if (event.timeZone) return { kind: 'zoned', value, tzid: event.timeZone }
  return { kind: 'floating', value }
}

/** "2026-05-07 18:00 → 18:30 (Europe/Belgrade)" style summary of an event's time. */
export const formatEventTime = (event: CalendarEvent): string => {
  if (!event.start) return '-'
  const start = toDateTime(event.start, event)

  if (start.kind === 'date') {
    if (!event.end) return `${formatDateTime(start)} (all day)`
    const lastDay = shiftDateTime(toDateTime(event.end, event), -DAY_MS)
    const last = formatDateTime(lastDay)
    const first = formatDateTime(start)
    return last === first || last < first ? `${first} (all day)` : `${first} → ${last} (all day)`
  }

  const startText = formatDateTime(start)
  if (!event.end) return startText
  const endText = formatDateTime(toDateTime(event.end, event))
  // Collapse the date when the event ends on the same day.
  if (endText.slice(0, 10) === startText.slice(0, 10)) {
    const suffix = endText.slice(16)
    return `${startText.slice(0, 16)} → ${endText.slice(11, 16)}${suffix}`
  }
  return `${startText} → ${endText}`
}

export const renderCalendarsText = (result: ListCalendarsResult): string => {
  if (result.calendars.length === 0) return 'calendars list: 0 item(s)'

  return [
    `calendars list: ${result.count} item(s)`,
    ...result.calendars.map((calendar) => `- ${calendar.displayName} (${calendar.url})`),
  ].join('\n')
}

export const renderEventsText = (result: ListEventsResult): string => {
  const lines: string[] = []

  lines.push(`events list: ${result.count} item(s)`)

  if (result.selectedCalendar) {
    const rangeLabel = result.timeRange ? ` | range ${result.timeRange.start} → ${result.timeRange.end}` : ''
    lines.push(`calendar: ${result.selectedCalendar.displayName}${rangeLabel}`)
  }

  if (result.events.length === 0) {
    lines.push('- No events found.')
    return lines.join('\n')
  }

  for (const event of result.events) {
    lines.push(`- summary: ${event.summary}`)
    lines.push(`  when: ${formatEventTime(event)}`)
    if (event.recurrence) lines.push(`  repeats: ${event.recurrence}`)
    lines.push(`  location: ${event.location ?? '-'}`)
    lines.push(`  url: ${event.url}`)
  }

  return lines.join('\n')
}

export const renderEventDetailText = (result: GetEventResult): string => {
  const { event } = result
  const lines = [
    `summary: ${event.summary}`,
    `when: ${formatEventTime(event)}`,
    `calendar: ${result.calendarName}`,
  ]
  if (event.recurrence) lines.push(`repeats: ${event.recurrence}`)
  if (event.location) lines.push(`location: ${event.location}`)
  if (event.status) lines.push(`status: ${event.status}`)
  if (event.organizer) lines.push(`organizer: ${event.organizer}`)
  if (event.attendees?.length) {
    lines.push('attendees:')
    for (const attendee of event.attendees) {
      lines.push(`  - ${attendee.email}${attendee.status ? ` (${attendee.status.toLowerCase()})` : ''}`)
    }
  }
  if (event.alarms?.length) lines.push(`reminders: ${event.alarms.join(', ')}`)
  if (event.description) {
    lines.push('description:')
    lines.push(...event.description.split('\n').map((line) => `  ${line}`))
  }
  if (event.uid) lines.push(`uid: ${event.uid}`)
  lines.push(`url: ${event.url}`)
  return lines.join('\n')
}

export const renderEventMutationText = (action: 'create' | 'update' | 'delete', result: EventMutationResult): string => {
  return [
    `events ${action}: done`,
    `calendar: ${result.calendarName}`,
    `url: ${result.url}`,
  ].join('\n')
}
