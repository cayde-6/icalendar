import test from 'node:test'
import assert from 'node:assert/strict'

import { buildEventIcs } from '../src/domain/events/ics.js'
import { patchExistingEventIcs } from '../src/infra/caldav/event-patch.js'
import { parseCalendarEvent, parseCalendarEvents } from '../src/infra/parsing/ics-parser.js'
import { CliError } from '../src/shared/errors/cli-error.js'
import { unfold } from './helpers.js'

const code = (expected: string) => (error: unknown) => error instanceof CliError && error.code === expected
const ics = (...lines: string[]) => `${lines.join('\r\n')}\r\n`

test('buildEventIcs writes all-day events with an exclusive DTEND', () => {
  const out = unfold(buildEventIcs({ summary: 'Holiday', start: '2026-12-24', end: '2026-12-26' }, 'uid'))
  assert.match(out, /DTSTART;VALUE=DATE:20261224\r\n/)
  assert.match(out, /DTEND;VALUE=DATE:20261227\r\n/)
  assert.match(out, /TRANSP:TRANSPARENT/)
  assert.doesNotMatch(out, /VTIMEZONE/)
})

test('buildEventIcs writes TZID times with a matching VTIMEZONE', () => {
  const out = unfold(buildEventIcs({ summary: 'Sync', start: '2026-12-12T10:00', end: '2026-12-12T10:30', timeZone: 'Europe/Belgrade' }, 'uid'))
  assert.match(out, /BEGIN:VTIMEZONE\r\nTZID:Europe\/Belgrade/)
  assert.ok(out.indexOf('END:VTIMEZONE') < out.indexOf('BEGIN:VEVENT'))
  assert.match(out, /DTSTART;TZID=Europe\/Belgrade:20261212T100000/)
  assert.match(out, /DTEND;TZID=Europe\/Belgrade:20261212T103000/)
})

test('buildEventIcs writes recurrence rules and reminders', () => {
  const out = unfold(buildEventIcs({
    summary: 'Standup', start: '2026-12-14T09:00:00Z', recurrence: 'weekdays', alarms: ['15m', '1d'],
  }, 'uid'))
  assert.match(out, /DTEND:20261214T100000Z/)
  assert.match(out, /RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR/)
  assert.match(out, /BEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:Standup\r\nTRIGGER:-PT15M\r\nEND:VALARM/)
  assert.match(out, /TRIGGER:-P1D/)
  assert.ok(out.indexOf('BEGIN:VALARM') > out.indexOf('SUMMARY:'))
})

test('buildEventIcs folds long lines and quotes parameter values', () => {
  const raw = buildEventIcs({
    summary: 'x'.repeat(200), start: '2026-12-12T10:00:00Z',
    attendees: [{ email: 'primary.attendee@example.test', commonName: 'Doe, Jane' }],
  }, 'uid', 'organizer@example.test', 'Bot: Calendar')
  for (const line of raw.split('\r\n')) assert.ok(line.length <= 75, line)
  const out = unfold(raw)
  assert.match(out, /ATTENDEE;CN="Doe, Jane";CUTYPE/)
  assert.match(out, /ORGANIZER;CN="Bot: Calendar":mailto:organizer@example\.test/)
  assert.ok(parseCalendarEvent(raw, 'u').summary === 'x'.repeat(200))
})

test('buildEventIcs rejects invalid recurrence and reminder input', () => {
  assert.throws(() => buildEventIcs({ summary: 'S', start: '2026-12-12', recurrence: 'often' }), code('invalid_rrule'))
  assert.throws(() => buildEventIcs({ summary: 'S', start: '2026-12-12', alarms: ['soon'] }), code('invalid_alarm'))
})

const recurringObject = ics(
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'BEGIN:VTIMEZONE',
  'TZID:Europe/Belgrade',
  'BEGIN:STANDARD',
  'DTSTART:19701025T030000',
  'TZOFFSETFROM:+0200',
  'TZOFFSETTO:+0100',
  'END:STANDARD',
  'END:VTIMEZONE',
  'BEGIN:VEVENT',
  'UID:series-1',
  'DTSTAMP:20260101T000000Z',
  'SEQUENCE:1',
  'DTSTART;TZID=Europe/Belgrade:20261214T090000',
  'DTEND;TZID=Europe/Belgrade:20261214T093000',
  'RRULE:FREQ=WEEKLY',
  'SUMMARY:Team\\, weekly\; sync',
  'STATUS:confirmed',
  'ORGANIZER;CN=Bot:mailto:organizer@example.test',
  'ATTENDEE;CN="Doe, Jane";PARTSTAT=ACCEPTED:mailto:primary.attendee@example.test',
  'ATTENDEE;PARTSTAT=NEEDS-ACTION:mailto:secondary.attendee@example.test',
  'BEGIN:VALARM',
  'ACTION:DISPLAY',
  'DESCRIPTION:Reminder',
  'TRIGGER:-PT10M',
  'END:VALARM',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:series-1',
  'RECURRENCE-ID;TZID=Europe/Belgrade:20261221T090000',
  'DTSTART;TZID=Europe/Belgrade:20261221T100000',
  'DTEND;TZID=Europe/Belgrade:20261221T103000',
  'SUMMARY:Moved sync',
  'ATTENDEE;PARTSTAT=NEEDS-ACTION:mailto:secondary.attendee@example.test',
  'END:VEVENT',
  'END:VCALENDAR',
)

test('parseCalendarEvent reads the series master with unescaped text, TZID and attendees', () => {
  const event = parseCalendarEvent(recurringObject, 'https://caldav.example.com/cal/series.ics')
  assert.equal(event.summary, 'Team, weekly; sync')
  assert.equal(event.start, '20261214T090000')
  assert.equal(event.timeZone, 'Europe/Belgrade')
  assert.equal(event.allDay, false)
  assert.equal(event.recurrence, 'FREQ=WEEKLY')
  assert.equal(event.uid, 'series-1')
  assert.equal(event.status, 'CONFIRMED')
  assert.equal(event.organizer, 'organizer@example.test')
  assert.deepEqual(event.attendees, [
    { email: 'primary.attendee@example.test', commonName: 'Doe, Jane', status: 'ACCEPTED' },
    { email: 'secondary.attendee@example.test', status: 'NEEDS-ACTION' },
  ])
  assert.deepEqual(event.alarms, ['-PT10M'])
  // The VALARM's DESCRIPTION must not leak into the event.
  assert.equal(event.description, undefined)
  assert.equal('location' in event, false)
})

test('parseCalendarEvents returns every VEVENT, including overrides', () => {
  const events = parseCalendarEvents(recurringObject, 'u')
  assert.equal(events.length, 2)
  assert.equal(events[1].summary, 'Moved sync')
  assert.equal(events[1].recurrenceId, '20261221T090000')
  assert.deepEqual(parseCalendarEvents('', 'u').map((event) => event.summary), ['Untitled event'])
})

test('parseCalendarEvent reads all-day events and multi-line descriptions', () => {
  const event = parseCalendarEvent(ics(
    'BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20261224', 'DTEND;VALUE=DATE:20261225',
    'SUMMARY:Holiday', 'DESCRIPTION:Line 1\\nLine 2', 'LOCATION:Home', 'END:VEVENT', 'END:VCALENDAR',
  ), 'u')
  assert.equal(event.allDay, true)
  assert.equal(event.description, 'Line 1\nLine 2')
  assert.equal(event.location, 'Home')
  assert.equal(event.timeZone, undefined)
})

test('patchExistingEventIcs changes only the given fields and keeps the duration', () => {
  const out = unfold(patchExistingEventIcs(recurringObject, { url: 'u', start: '2026-12-14T11:00', timeZone: 'Europe/Belgrade' }))
  assert.match(out, /DTSTART;TZID=Europe\/Belgrade:20261214T110000/)
  assert.match(out, /DTEND;TZID=Europe\/Belgrade:20261214T113000/)
  assert.equal(out.match(/^DTSTART;TZID/gm)?.length, 2, 'master + override, no duplicate')
  assert.match(out, /SUMMARY:Team\\, weekly\; sync/)
  assert.match(out, /SEQUENCE:2/)
  assert.match(out, /DESCRIPTION:Reminder/)
  assert.match(out, /SUMMARY:Moved sync/)
  assert.equal(out.match(/BEGIN:VTIMEZONE/g)?.length, 1)
})

test('patchExistingEventIcs keeps the original zone when only the start moves and no --tz is given', () => {
  const out = unfold(patchExistingEventIcs(recurringObject, { url: 'u', start: '2026-12-14T10:00:00Z' }))
  assert.match(out, /DTSTART:20261214T100000Z/)
  assert.match(out, /DTEND:20261214T110000Z/)
})

test('patchExistingEventIcs updates the end in the event zone', () => {
  const out = unfold(patchExistingEventIcs(recurringObject, { url: 'u', end: '2026-12-14T10:00' }))
  assert.match(out, /DTSTART;TZID=Europe\/Belgrade:20261214T090000/)
  assert.match(out, /DTEND;TZID=Europe\/Belgrade:20261214T100000/)
  assert.throws(() => patchExistingEventIcs(recurringObject, { url: 'u', end: '2026-12-14T08:00' }), code('invalid_time_range'))
})

test('patchExistingEventIcs never touches VALARM properties when the VEVENT lacks them', () => {
  const out = unfold(patchExistingEventIcs(recurringObject, { url: 'u', description: 'Agenda' }))
  assert.match(out, /DESCRIPTION:Reminder\r\nTRIGGER/)
  const master = out.slice(out.indexOf('BEGIN:VEVENT'), out.indexOf('BEGIN:VALARM'))
  assert.match(master, /DESCRIPTION:Agenda/)
})

test('patchExistingEventIcs removes fields, edits recurrence and strips attendees from overrides', () => {
  const withDescription = patchExistingEventIcs(recurringObject, { url: 'u', description: 'Agenda', location: 'Room 1' })
  const cleared = unfold(patchExistingEventIcs(withDescription, { url: 'u', description: '', location: '' }))
  assert.doesNotMatch(cleared, /DESCRIPTION:Agenda|LOCATION:/)

  const once = unfold(patchExistingEventIcs(recurringObject, { url: 'u', recurrence: null }))
  assert.doesNotMatch(once, /RRULE:/)
  const daily = unfold(patchExistingEventIcs(recurringObject, { url: 'u', recurrence: 'FREQ=DAILY;COUNT=5' }))
  assert.match(daily, /RRULE:FREQ=DAILY;COUNT=5/)

  const removed = unfold(patchExistingEventIcs(recurringObject, { url: 'u', removeAttendees: ['Secondary.Attendee@example.test'] }))
  assert.doesNotMatch(removed, /secondary\.attendee/)
  assert.match(removed, /primary\.attendee/)
  assert.match(removed, /METHOD:REQUEST/)
})

test('patchExistingEventIcs switches an event to all-day and adds VTIMEZONE when needed', () => {
  const utcEvent = ics(
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:a', 'DTSTART:20261212T100000Z', 'DURATION:PT1H',
    'SUMMARY:A', 'END:VEVENT', 'END:VCALENDAR',
  )
  const allDay = unfold(patchExistingEventIcs(utcEvent, { url: 'u', start: '2026-12-12', end: '2026-12-13' }))
  assert.match(allDay, /DTSTART;VALUE=DATE:20261212/)
  assert.match(allDay, /DTEND;VALUE=DATE:20261214/)
  assert.doesNotMatch(allDay, /DURATION/)

  const durationOnly = unfold(patchExistingEventIcs(utcEvent, { url: 'u', start: '2026-12-12T12:00:00Z' }))
  assert.match(durationOnly, /DTSTART:20261212T120000Z\r\nDURATION:PT1H/)

  const zoned = unfold(patchExistingEventIcs(utcEvent, { url: 'u', start: '2026-12-12T10:00', end: '2026-12-12T11:00', timeZone: 'America/New_York' }))
  assert.match(zoned, /BEGIN:VTIMEZONE\r\nTZID:America\/New_York/)
  assert.ok(zoned.indexOf('END:VTIMEZONE') < zoned.indexOf('BEGIN:VEVENT'))
  assert.match(zoned, /DTSTART;TZID=America\/New_York:20261212T100000/)

  const changedKind = unfold(patchExistingEventIcs(recurringObject, { url: 'u', start: '2026-12-15' }))
  assert.match(changedKind, /DTSTART;VALUE=DATE:20261215\r\n/)
  assert.match(changedKind, /DTEND;VALUE=DATE:20261216\r\n/)

  const endOnly = unfold(patchExistingEventIcs(ics(
    'BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'DTSTART;VALUE=DATE:20261212', 'DTEND;VALUE=DATE:20261213', 'END:VEVENT', 'END:VCALENDAR',
  ), { url: 'u', end: '2026-12-14' }))
  assert.match(endOnly, /DTEND;VALUE=DATE:20261215/)
})

test('patchExistingEventIcs validates its input', () => {
  assert.throws(() => patchExistingEventIcs(recurringObject, { url: 'u', summary: 'x', timeZone: 'Europe/Belgrade' }), code('missing_flags'))
  assert.throws(() => patchExistingEventIcs('BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n', { url: 'u', summary: 'x' }), code('invalid_event'))
})
