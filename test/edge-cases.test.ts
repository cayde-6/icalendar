import test from 'node:test'
import assert from 'node:assert/strict'
import type { DAVCalendarObject } from 'tsdav'

import type { CalendarGatewayPort } from '../src/app/ports/calendar-gateway.port.js'
import type { RuntimeConfig } from '../src/app/ports/config-reader.port.js'
import { runEventsUpdateCommand } from '../src/app/commands/events/update.command.js'
import { deleteEvent } from '../src/app/use-cases/events/delete-event.js'
import { listEvents } from '../src/app/use-cases/events/list-events.js'
import { runCli } from '../src/cli-app.js'
import { hasEventChanges } from '../src/domain/events/event-draft.js'
import { propertyName } from '../src/domain/ics/content-line.js'
import { fromContentLine, naiveMillis } from '../src/domain/ics/datetime.js'
import { buildTimeRange } from '../src/domain/shared/time-range.js'
import { calendarDisplayName } from '../src/infra/caldav/calendar-mapper.js'
import { describeError } from '../src/infra/caldav/client.js'
import { EventObjectService, type CalendarObjectClient } from '../src/infra/caldav/event-object.service.js'
import { patchExistingEventIcs } from '../src/infra/caldav/event-patch.js'
import { parseCalendarEvent } from '../src/infra/parsing/ics-parser.js'
import { CliError } from '../src/shared/errors/cli-error.js'
import { unfold } from './helpers.js'

const config: RuntimeConfig = { serverUrl: 'http://127.0.0.1:1/', username: 'u', password: 'p' }
const calendar = { id: 'c', displayName: 'Personal', url: 'https://caldav.example.com/cal/' }
const code = (expected: string) => (error: unknown) => error instanceof CliError && error.code === expected
const ics = (...lines: string[]) => `${lines.join('\r\n')}\r\n`

const gateway = (): CalendarGatewayPort & { updates: unknown[], deleted: string[] } => {
  const updates: unknown[] = []
  const deleted: string[] = []
  return {
    updates,
    deleted,
    async listCalendars() { return [calendar] },
    async listEvents() { return [{ summary: 'B', start: '20261212', url: 'b' }, { summary: 'No start', url: 'a' }] },
    async getEvent() { return undefined },
    async createEvent() { return { ok: true, calendarName: 'Personal', url: 'x' } },
    async updateEvent(input) { updates.push(input.update); return { ok: true, calendarName: 'Personal', url: input.update.url } },
    async deleteEvent(input) { deleted.push(input.url); return { ok: true, calendarName: 'Personal', url: input.url } },
  }
}

const capture = async (fn: () => Promise<void>) => {
  const err: string[] = []
  const error = console.error
  const exitCode = process.exitCode
  console.error = (...args) => err.push(args.join(' '))
  try {
    await fn()
    return { stderr: err.join('\n'), exitCode: process.exitCode }
  } finally {
    console.error = error
    process.exitCode = exitCode
  }
}

test('use-cases handle string refs, events without start and attendee-only changes', async () => {
  const fake = gateway()
  await deleteEvent(fake, config, 'https://caldav.example.com/cal/x.ics')
  assert.deepEqual(fake.deleted, ['https://caldav.example.com/cal/x.ics'])

  const listed = await listEvents(fake, config)
  assert.deepEqual(listed.events.map((event) => event.summary), ['No start', 'B'])

  assert.equal(hasEventChanges({ attendees: [{ email: 'a@example.test' }] }), true)
  assert.equal(hasEventChanges({ attendees: [] }), false)

  await runEventsUpdateCommand(fake, config, ['events', 'update', 'u', '--repeat', ''])
  assert.equal((fake.updates[0] as { recurrence: unknown }).recurrence, null)
})

test('runCli names flag-only input and uses the default gateway', async () => {
  const flags = await capture(() => runCli(['--colour'], { config }))
  assert.equal(flags.exitCode, 1)
  assert.match(flags.stderr, /Unknown command: --colour/)

  const offline = await capture(() => runCli(['calendars', 'list', '--json'], { config }))
  assert.equal(offline.exitCode, 1)
  assert.equal(JSON.parse(offline.stderr).error.code, 'caldav_connect_failed')
})

test('small domain helpers cover their fallbacks', () => {
  assert.equal(propertyName('BROKEN'), 'BROKEN')
  assert.equal(propertyName('dtstart;tzid=X:1'), 'DTSTART')
  assert.deepEqual(fromContentLine({ name: 'DTSTART', params: {}, value: '20261212T100000' }), { kind: 'floating', value: '20261212T100000' })
  assert.throws(() => naiveMillis({ kind: 'utc', value: 'garbage' }), code('invalid_datetime'))
  assert.equal(buildTimeRange(undefined, '2026-05-31T00:00:00Z')?.start, '2026-05-01T00:00:00Z')
  assert.equal(calendarDisplayName({ id: '1', displayName: '', url: 'u' }), 'Untitled')
  assert.equal(describeError(Object.assign(new Error('fetch failed'), { cause: { message: 'socket hang up' } })), 'fetch failed (socket hang up)')
  assert.equal(describeError(new Error('plain')), 'plain')
  assert.equal(describeError('text'), 'text')
})

test('parser falls back when every VEVENT is an occurrence and attendees lack PARTSTAT', () => {
  const event = parseCalendarEvent(ics(
    'BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:o', 'RECURRENCE-ID:20261212T100000Z', 'SUMMARY:Only occurrence',
    'ATTENDEE:mailto:primary.attendee@example.test', 'END:VEVENT', 'END:VCALENDAR',
  ), 'u')
  assert.equal(event.summary, 'Only occurrence')
  assert.deepEqual(event.attendees, [{ email: 'primary.attendee@example.test' }])
})

test('patcher handles empty VEVENTs, duplicate properties and occurrence-only objects', () => {
  const empty = unfold(patchExistingEventIcs(ics('BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'END:VEVENT', 'END:VCALENDAR'), { url: 'u', summary: 'New' }))
  assert.match(empty, /BEGIN:VEVENT\r\nSUMMARY:New\r\nSEQUENCE:1\r\nEND:VEVENT/)

  const duplicate = unfold(patchExistingEventIcs(ics(
    'BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'SUMMARY:One', 'SUMMARY:Two', 'END:VEVENT', 'END:VCALENDAR',
  ), { url: 'u', summary: 'Single' }))
  assert.equal(duplicate.match(/SUMMARY:/g)?.length, 1)

  const occurrence = unfold(patchExistingEventIcs(ics(
    'BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'RECURRENCE-ID:20261212T100000Z', 'SUMMARY:Occ', 'END:VEVENT', 'END:VCALENDAR',
  ), { url: 'u', summary: 'Edited' }))
  assert.match(occurrence, /SUMMARY:Edited/)
})

test('EventObjectService maps fetch errors and bare failed responses', async () => {
  let fetchError: Error = new Error('Collection query failed: 404 Not Found.')
  const client: CalendarObjectClient = {
    async createCalendarObject() { return { ok: false } },
    async fetchCalendarObjects() { throw fetchError },
    async updateCalendarObject() { return undefined },
    async deleteCalendarObject() { return undefined },
  }
  const service = new EventObjectService(client, { organizerEmail: 'organizer@example.test' })
  assert.equal(await service.fetch(calendar, 'https://caldav.example.com/cal/x.ics'), undefined)
  fetchError = new Error('Collection query failed: 500 Internal Server Error.')
  await assert.rejects(service.fetch(calendar, 'https://caldav.example.com/cal/x.ics'), /500/)
  await assert.rejects(service.create(calendar, { summary: 'S', start: '2026-12-12' }), (error: CliError) => (
    error.code === 'caldav_error' && error.message === 'Could not create the event: server answered'
  ))
  await service.delete('https://caldav.example.com/cal/x.ics')
  void ({} as DAVCalendarObject)
})
