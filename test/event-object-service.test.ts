import test from 'node:test'
import assert from 'node:assert/strict'

import type { DAVCalendarObject } from 'tsdav'

import { EventObjectService, patchExistingEventIcs as patchExistingEventIcsRaw, type CalendarObjectClient } from '../src/infra/caldav/event-object.service.js'
import { unfold } from './helpers.js'

const patchExistingEventIcs = (...args: Parameters<typeof patchExistingEventIcsRaw>) => unfold(patchExistingEventIcsRaw(...args))

const existingIcs = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'METHOD:REQUEST',
  'BEGIN:VEVENT',
  'UID:stable-uid',
  'DTSTAMP:20260625T120000Z',
  'SEQUENCE:2',
  'STATUS:CONFIRMED',
  'DTSTART:20260626T173000Z',
  'DTEND:20260626T183000Z',
  'SUMMARY:Original',
  'ORGANIZER;CN=Bender:mailto:organizer@example.test',
  'ATTENDEE;CN=Primary;EMAIL=primary.attendee@example.test;PARTSTAT=ACCEPTED:/principal/primary',
  'BEGIN:VALARM',
  'ACTION:DISPLAY',
  'TRIGGER:-PT1H',
  'END:VALARM',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n') + '\r\n'

test('patchExistingEventIcs preserves UID, VALARM, and accepted attendee metadata while adding attendees', () => {
  const patched = patchExistingEventIcs(existingIcs, {
    url: 'event-url',
    summary: 'Updated',
    start: '2026-06-26T20:30:00+02:00',
    end: '2026-06-26T21:30:00+02:00',
    location: 'https://maps.example.test/place',
    description: 'Synthetic event',
    attendees: [{ email: 'secondary.attendee@example.test', commonName: 'Secondary' }],
  })

  assert.match(patched, /UID:stable-uid/)
  assert.match(patched, /SEQUENCE:3/)
  assert.match(patched, /BEGIN:VALARM\r\nACTION:DISPLAY\r\nTRIGGER:-PT1H\r\nEND:VALARM/)
  assert.match(patched, /ATTENDEE;CN=Primary;EMAIL=primary\.attendee@example\.test;PARTSTAT=ACCEPTED:\/principal\/primary/)
  assert.match(patched, /ATTENDEE;CN=Secondary;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:secondary\.attendee@example\.test/)
  assert.match(patched, /DTSTART:20260626T183000Z/)
  assert.match(patched, /DTEND:20260626T193000Z/)
  assert.match(patched, /SUMMARY:Updated/)
})

test('patchExistingEventIcs removes requested attendees without dropping alarms', () => {
  const patched = patchExistingEventIcs(existingIcs, {
    url: 'event-url',
    summary: 'Updated',
    start: '2026-06-26T20:30:00+02:00',
    end: '2026-06-26T21:30:00+02:00',
    removeAttendees: ['primary.attendee@example.test'],
  })

  assert.doesNotMatch(patched, /primary\.attendee@example\.test/)
  assert.match(patched, /UID:stable-uid/)
  assert.match(patched, /SEQUENCE:3/)
  assert.match(patched, /TRIGGER:-PT1H/)
})

test('patchExistingEventIcs does not duplicate existing attendees', () => {
  const patched = patchExistingEventIcs(existingIcs, {
    url: 'event-url',
    summary: 'Updated',
    start: '2026-06-26T20:30:00+02:00',
    end: '2026-06-26T21:30:00+02:00',
    attendees: [{ email: 'primary.attendee@example.test' }],
  })

  const attendeeMatches = patched.match(/primary\.attendee@example\.test/g) || []
  assert.equal(attendeeMatches.length, 1)
  assert.match(patched, /ATTENDEE;CN=Primary;EMAIL=primary\.attendee@example\.test;PARTSTAT=ACCEPTED:\/principal\/primary/)
  assert.match(patched, /TRIGGER:-PT1H/)
})

test('patchExistingEventIcs unfolds folded attendee lines before matching removals', () => {
  const foldedIcs = existingIcs.replace(
    'ATTENDEE;CN=Primary;EMAIL=primary.attendee@example.test;PARTSTAT=ACCEPTED:/principal/primary',
    'ATTENDEE;CN=Primary;EMAIL=primary.attendee@example.test;PARTSTAT=ACCEPTED:\r\n /principal/primary',
  )
  const patched = patchExistingEventIcs(foldedIcs, {
    url: 'event-url',
    summary: 'Updated',
    start: '2026-06-26T20:30:00+02:00',
    end: '2026-06-26T21:30:00+02:00',
    removeAttendees: ['primary.attendee@example.test'],
  })

  assert.doesNotMatch(patched, /primary\.attendee@example\.test/)
  assert.match(patched, /TRIGGER:-PT1H/)
})

test('patchExistingEventIcs adds METHOD:REQUEST and SEQUENCE when missing', () => {
  const bareIcs = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VEVENT',
    'UID:bare-uid',
    'DTSTART:20260626T173000Z',
    'DTEND:20260626T183000Z',
    'SUMMARY:Original',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n') + '\r\n'

  const patched = patchExistingEventIcs(bareIcs, {
    url: 'event-url',
    summary: 'Updated',
    start: '2026-06-26T20:30:00+02:00',
    end: '2026-06-26T21:30:00+02:00',
    attendees: [{ email: 'secondary.attendee@example.test' }],
  })

  assert.match(patched, /VERSION:2\.0\r\nMETHOD:REQUEST/)
  assert.match(patched, /SEQUENCE:1/)
  assert.match(patched, /UID:bare-uid/)
})

test('patchExistingEventIcs throws on invalid update datetime', () => {
  assert.throws(
    () => patchExistingEventIcs(existingIcs, {
      url: 'event-url',
      summary: 'Updated',
      start: 'not-a-date',
      end: '2026-06-26T21:30:00+02:00',
    }),
    /Invalid datetime: not-a-date/,
  )
})

test('patchExistingEventIcs inserts missing fields without END:VEVENT fallback', () => {
  const malformedIcs = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VEVENT',
    'UID:malformed-uid',
  ].join('\r\n') + '\r\n'

  const patched = patchExistingEventIcs(malformedIcs, {
    url: 'event-url',
    summary: 'Updated',
    start: '2026-06-26T20:30:00+02:00',
    end: '2026-06-26T21:30:00+02:00',
    attendees: [{ email: 'secondary.attendee@example.test' }],
  })

  assert.match(patched, /DTSTART:20260626T183000Z/)
  assert.match(patched, /SUMMARY:Updated/)
  assert.match(patched, /METHOD:REQUEST/)
  assert.match(patched, /ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:secondary\.attendee@example\.test/)
})

test('patchExistingEventIcs inserts attendees after organizer when no attendees exist', () => {
  const organizerOnlyIcs = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VEVENT',
    'UID:organizer-only',
    'SEQUENCE:0',
    'DTSTART:20260626T173000Z',
    'DTEND:20260626T183000Z',
    'SUMMARY:Original',
    'ORGANIZER:mailto:organizer@example.test',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n') + '\r\n'

  const patched = patchExistingEventIcs(organizerOnlyIcs, {
    url: 'event-url',
    summary: 'Updated',
    start: '2026-06-26T20:30:00+02:00',
    end: '2026-06-26T21:30:00+02:00',
    attendees: [{ email: 'secondary.attendee@example.test' }],
  })

  assert.match(patched, /ORGANIZER:mailto:organizer@example\.test\r\nATTENDEE;/)
})

test('patchExistingEventIcs inserts METHOD:REQUEST at top when VERSION is missing', () => {
  const noVersionIcs = [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT',
    'UID:no-version',
    'DTSTART:20260626T173000Z',
    'DTEND:20260626T183000Z',
    'SUMMARY:Original',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n') + '\r\n'

  const patched = patchExistingEventIcs(noVersionIcs, {
    url: 'event-url',
    summary: 'Updated',
    start: '2026-06-26T20:30:00+02:00',
    end: '2026-06-26T21:30:00+02:00',
    attendees: [{ email: 'secondary.attendee@example.test' }],
  })

  assert.match(patched, /BEGIN:VCALENDAR\r\nMETHOD:REQUEST/)
})

test('patchExistingEventIcs resets invalid SEQUENCE to 1', () => {
  const invalidSequenceIcs = existingIcs.replace('SEQUENCE:2', 'SEQUENCE:bogus')
  const patched = patchExistingEventIcs(invalidSequenceIcs, {
    url: 'event-url',
    summary: 'Updated',
    start: '2026-06-26T20:30:00+02:00',
    end: '2026-06-26T21:30:00+02:00',
  })

  assert.match(patched, /SEQUENCE:1/)
})

test('EventObjectService.create builds and uploads a new calendar object', async () => {
  let createdFilename = ''
  let createdUrl = ''
  let createdIcs = ''
  const client: CalendarObjectClient = {
    async createCalendarObject(params) {
      createdFilename = params.filename
      createdUrl = params.calendar.url
      createdIcs = params.iCalString
    },
    async fetchCalendarObjects() { throw new Error('unexpected') },
    async updateCalendarObject() { throw new Error('unexpected') },
    async deleteCalendarObject() { throw new Error('unexpected') },
  }

  const service = new EventObjectService(client, { organizerEmail: 'organizer@example.test', organizerCommonName: 'Bender' })
  const url = await service.create({ id: 'cal', displayName: 'Calendar', url: 'https://caldav.example.com/cal/' }, {
    summary: 'Created',
    start: '2026-06-26T20:30:00+02:00',
    end: '2026-06-26T21:30:00+02:00',
  })

  assert.equal(createdUrl, 'https://caldav.example.com/cal/')
  assert.match(createdFilename, /^[0-9a-f-]+\.ics$/)
  assert.equal(url, `https://caldav.example.com/cal/${createdFilename}`)
  assert.match(createdIcs, /SUMMARY:Created/)
  assert.match(createdIcs, /ORGANIZER;CN=Bender:mailto:organizer@example\.test/)
})

test('EventObjectService.create handles calendar URLs without trailing slash', async () => {
  let createdFilename = ''
  const client: CalendarObjectClient = {
    async createCalendarObject(params) { createdFilename = params.filename },
    async fetchCalendarObjects() { throw new Error('unexpected') },
    async updateCalendarObject() { throw new Error('unexpected') },
    async deleteCalendarObject() { throw new Error('unexpected') },
  }

  const service = new EventObjectService(client, { organizerEmail: 'organizer@example.test' })
  const url = await service.create({ id: 'cal', displayName: 'Calendar', url: 'https://caldav.example.com/cal' }, {
    summary: 'Created',
    start: '2026-06-26T20:30:00+02:00',
    end: '2026-06-26T21:30:00+02:00',
  })

  assert.equal(url, `https://caldav.example.com/cal/${createdFilename}`)
})

test('EventObjectService.update fails with event_not_found when the object does not exist', async () => {
  const client: CalendarObjectClient = {
    async createCalendarObject() { throw new Error('unexpected') },
    async fetchCalendarObjects() { return [{ url: 'https://caldav.example.com/cal/event.ics' } as DAVCalendarObject] },
    async updateCalendarObject() { throw new Error('unexpected') },
    async deleteCalendarObject() { throw new Error('unexpected') },
  }

  const service = new EventObjectService(client, { organizerEmail: 'organizer@example.test' })
  await assert.rejects(
    service.update({ id: 'cal', displayName: 'Calendar', url: 'https://caldav.example.com/cal/' }, {
      url: 'https://caldav.example.com/cal/event.ics',
      summary: 'Missing',
    }),
    (error: Error & { code?: string }) => error.code === 'event_not_found',
  )
})

test('EventObjectService.delete delegates to CalDAV client', async () => {
  let deletedUrl = ''
  const client: CalendarObjectClient = {
    async createCalendarObject() { throw new Error('unexpected') },
    async fetchCalendarObjects() { throw new Error('unexpected') },
    async updateCalendarObject() { throw new Error('unexpected') },
    async deleteCalendarObject(params) { deletedUrl = params.calendarObject.url },
  }

  const service = new EventObjectService(client, { organizerEmail: 'organizer@example.test' })
  await service.delete('https://caldav.example.com/cal/event.ics')

  assert.equal(deletedUrl, 'https://caldav.example.com/cal/event.ics')
})

test('EventObjectService.update fetches existing object and preserves metadata on update', async () => {
  let updatedObject: DAVCalendarObject | undefined
  let updatedHeaders: Record<string, string> | undefined
  const client: CalendarObjectClient = {
    async createCalendarObject() { throw new Error('unexpected') },
    async fetchCalendarObjects(params) {
      assert.deepEqual(params.objectUrls, ['https://caldav.example.com/cal/event.ics'])
      assert.equal(params.useMultiGet, true)
      return [{ url: 'https://caldav.example.com/cal/event.ics', data: existingIcs, etag: 'etag-1' } as DAVCalendarObject]
    },
    async updateCalendarObject(params) {
      updatedObject = params.calendarObject
      updatedHeaders = params.headers
    },
    async deleteCalendarObject() { throw new Error('unexpected') },
  }

  const service = new EventObjectService(client, { organizerEmail: 'organizer@example.test', organizerCommonName: 'Bender' })
  await service.update({ id: 'cal', displayName: 'Calendar', url: 'https://caldav.example.com/cal/' }, {
    url: 'https://caldav.example.com/cal/event.ics',
    summary: 'Updated',
    start: '2026-06-26T20:30:00+02:00',
    end: '2026-06-26T21:30:00+02:00',
    attendees: [{ email: 'secondary.attendee@example.test' }],
  })

  assert.equal(updatedObject?.url, 'https://caldav.example.com/cal/event.ics')
  assert.equal(updatedObject?.etag, undefined)
  assert.deepEqual(updatedHeaders, undefined)
  assert.match(unfold(String(updatedObject?.data)), /UID:stable-uid/)
  assert.match(unfold(String(updatedObject?.data)), /TRIGGER:-PT1H/)
  assert.match(unfold(String(updatedObject?.data)), /secondary\.attendee@example\.test/)
})

test('EventObjectService surfaces failed CalDAV responses as CliErrors', async () => {
  const respond = (status: number) => ({ ok: status < 300, status, statusText: 'Status' })
  let status = 403
  const client: CalendarObjectClient = {
    async createCalendarObject() { return respond(status) },
    async fetchCalendarObjects() { return [{ url: 'https://caldav.example.com/cal/event.ics', data: existingIcs } as DAVCalendarObject] },
    async updateCalendarObject() { return respond(status) },
    async deleteCalendarObject() { return respond(status) },
  }
  const service = new EventObjectService(client, { organizerEmail: 'organizer@example.test' })
  const calendar = { id: 'cal', displayName: 'Calendar', url: 'https://caldav.example.com/cal/' }
  const hasCode = (expected: string) => (error: Error & { code?: string }) => error.code === expected

  await assert.rejects(service.create(calendar, { summary: 'S', start: '2026-12-12' }), hasCode('caldav_error'))
  status = 412
  await assert.rejects(service.update(calendar, { url: 'https://caldav.example.com/cal/event.ics', summary: 'S' }), hasCode('conflict'))
  status = 404
  await assert.rejects(service.delete('https://caldav.example.com/cal/event.ics'), hasCode('event_not_found'))
  status = 204
  await service.delete('https://caldav.example.com/cal/event.ics')
})
