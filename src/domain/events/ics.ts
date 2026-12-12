import crypto from 'node:crypto'

import { escapeText, quoteParam, serializeLines } from '../ics/content-line.js'
import { renderDateProperty } from '../ics/datetime.js'
import { parseAlarmOffset, parseRecurrenceRule, renderAlarm } from '../ics/rules.js'
import { buildVTimezone } from '../ics/vtimezone.js'
import type { EventAttendee, EventDraft } from './event-draft.js'
import { resolveEventTimes } from './event-times.js'

export const utcNowStamp = (): string => new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')

export const renderAttendee = (attendee: EventAttendee): string => {
  const params = ['CUTYPE=INDIVIDUAL', 'ROLE=REQ-PARTICIPANT', 'PARTSTAT=NEEDS-ACTION', 'RSVP=TRUE']
  if (attendee.commonName) params.unshift(`CN=${quoteParam(attendee.commonName)}`)
  return `ATTENDEE;${params.join(';')}:mailto:${attendee.email}`
}

const renderOrganizer = (organizerEmail: string, organizerCommonName?: string): string => {
  if (organizerCommonName) {
    return `ORGANIZER;CN=${quoteParam(organizerCommonName)}:mailto:${organizerEmail}`
  }

  return `ORGANIZER:mailto:${organizerEmail}`
}

export const buildEventIcs = (
  draft: EventDraft,
  uid: string = crypto.randomUUID(),
  organizerEmail?: string,
  organizerCommonName?: string,
): string => {
  const { start, end } = resolveEventTimes(draft.start, draft.end, draft.timeZone)
  const recurrence = draft.recurrence ? parseRecurrenceRule(draft.recurrence) : undefined
  const alarms = (draft.alarms ?? []).map(parseAlarmOffset)

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//cayde-6//icalendar//EN',
    'CALSCALE:GREGORIAN',
    draft.attendees?.length ? 'METHOD:REQUEST' : 'METHOD:PUBLISH',
  ]

  if (start.kind === 'zoned') {
    lines.push(...buildVTimezone(start.tzid, Number(start.value.slice(0, 4))))
  }

  lines.push(
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${utcNowStamp()}`,
    'SEQUENCE:0',
    'STATUS:CONFIRMED',
    renderDateProperty('DTSTART', start),
    renderDateProperty('DTEND', end),
    `SUMMARY:${escapeText(draft.summary)}`,
  )

  if (start.kind === 'date') lines.push('TRANSP:TRANSPARENT')
  if (recurrence) lines.push(`RRULE:${recurrence}`)
  if (organizerEmail) lines.push(renderOrganizer(organizerEmail, organizerCommonName))
  if (draft.description) lines.push(`DESCRIPTION:${escapeText(draft.description)}`)
  if (draft.location) lines.push(`LOCATION:${escapeText(draft.location)}`)
  for (const attendee of draft.attendees || []) lines.push(renderAttendee(attendee))
  for (const trigger of alarms) lines.push(...renderAlarm(trigger, draft.summary))

  lines.push('END:VEVENT', 'END:VCALENDAR')
  return serializeLines(lines)
}
