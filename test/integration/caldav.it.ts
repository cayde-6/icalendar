// End-to-end tests against a real CalDAV server (Radicale in CI).
//
//   ICALENDAR_IT_SERVER_URL=http://127.0.0.1:5232/ npm run test:integration
//
// The server must accept any credentials (Radicale: --auth-type=none).
// Each run creates its own calendar collection, so runs never interfere.
import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'

import { runCli } from '../../src/cli-app.js'
import type { RuntimeConfig } from '../../src/app/ports/config-reader.port.js'
import { TsdavCalendarGateway } from '../../src/infra/caldav/tsdav-calendar.gateway.js'

const serverUrl = process.env.ICALENDAR_IT_SERVER_URL
const skip = serverUrl ? false : 'set ICALENDAR_IT_SERVER_URL to run CalDAV integration tests'

const username = `it-${crypto.randomUUID().slice(0, 8)}`
const calendarName = `Integration ${username}`
const config: RuntimeConfig = {
  serverUrl: serverUrl ?? 'http://127.0.0.1:5232/',
  username,
  password: 'integration',
  calendarName,
  organizerName: 'Integration Bot',
}
const auth = `Basic ${Buffer.from(`${username}:${config.password}`).toString('base64')}`
const base = config.serverUrl.endsWith('/') ? config.serverUrl : `${config.serverUrl}/`

const run = async (...args: string[]): Promise<any> => {
  const out: string[] = []
  const err: string[] = []
  const log = console.log
  const error = console.error
  console.log = (...parts) => out.push(parts.join(' '))
  console.error = (...parts) => err.push(parts.join(' '))
  const previousExitCode = process.exitCode
  try {
    // A fresh gateway per call mirrors separate CLI invocations.
    await runCli([...args, '--json'], { config, gateway: new TsdavCalendarGateway(config) })
    if (process.exitCode === 1) throw new Error(`icalendar ${args.join(' ')} failed: ${err.join('\n')}`)
    return JSON.parse(out.join('\n'))
  } finally {
    console.log = log
    console.error = error
    process.exitCode = previousExitCode
  }
}

const rawObject = async (url: string): Promise<string> => {
  const response = await fetch(url, { headers: { Authorization: auth } })
  assert.equal(response.status, 200)
  return (await response.text()).replace(/\r\n[ \t]/g, '')
}

test('CalDAV integration', { skip }, async (t) => {
  const response = await fetch(new URL(`${username}/calendar/`, base), {
    method: 'MKCALENDAR',
    headers: { Authorization: auth, 'Content-Type': 'application/xml' },
    body: `<?xml version="1.0" encoding="utf-8"?>
<C:mkcalendar xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">
  <D:set><D:prop><D:displayname>${calendarName}</D:displayname></D:prop></D:set>
</C:mkcalendar>`,
  })
  assert.equal(response.status, 201, 'MKCALENDAR should create the test calendar')

  await t.test('calendars list shows the test calendar', async () => {
    const result = await run('calendars', 'list')
    assert.ok(result.calendars.some((calendar: { displayName: string }) => calendar.displayName === calendarName))
  })

  let timedUrl = ''
  await t.test('create a zoned, recurring event with a reminder and attendees', async () => {
    const created = await run(
      'events', 'create',
      '--summary', 'Planning, review; Q1 — длинное название встречи, чтобы проверить перенос строк в ICS',
      '--start', '2027-01-11T09:30', '--end', '2027-01-11T10:15', '--tz', 'Europe/Belgrade',
      '--repeat', 'FREQ=WEEKLY;COUNT=4', '--alarm', '15m',
      '--description', 'Line 1\nLine 2', '--location', 'Room 1',
      '--attendees', 'primary.attendee@example.test',
    )
    timedUrl = created.url
    assert.ok(timedUrl.startsWith(base))

    const ics = await rawObject(timedUrl)
    assert.match(ics, /DTSTART;TZID=Europe\/Belgrade:20270111T093000/)
    assert.match(ics, /BEGIN:VTIMEZONE/)
    assert.match(ics, /RRULE:FREQ=WEEKLY;COUNT=4/)
    assert.match(ics, /TRIGGER:-PT15M/)
  })

  await t.test('events get returns the parsed event by URL and by UID', async () => {
    const byUrl = (await run('events', 'get', timedUrl)).event
    assert.equal(byUrl.summary, 'Planning, review; Q1 — длинное название встречи, чтобы проверить перенос строк в ICS')
    assert.equal(byUrl.description, 'Line 1\nLine 2')
    assert.equal(byUrl.timeZone, 'Europe/Belgrade')
    assert.equal(byUrl.recurrence, 'FREQ=WEEKLY;COUNT=4')
    assert.deepEqual(byUrl.alarms, ['-PT15M'])
    assert.equal(byUrl.attendees[0].email, 'primary.attendee@example.test')

    const byUid = (await run('events', 'get', '--uid', byUrl.uid)).event
    assert.equal(byUid.url, timedUrl)
  })

  let allDayUrl = ''
  await t.test('create an all-day event spanning two days', async () => {
    allDayUrl = (await run('events', 'create', '--summary', 'Holiday', '--start', '2027-01-20', '--end', '2027-01-21')).url
    const event = (await run('events', 'get', allDayUrl)).event
    assert.equal(event.allDay, true)
    assert.equal(event.start, '20270120')
    assert.equal(event.end, '20270122')
  })

  await t.test('events list filters by range and expands recurrences', async () => {
    const january = await run('events', 'list', '--from', '2027-01-01', '--to', '2027-02-01')
    assert.equal(january.count, 2)
    assert.deepEqual(january.events.map((event: { summary: string }) => event.summary.split(',')[0]), ['Planning', 'Holiday'])

    const expanded = await run('events', 'list', '--from', '2027-01-01', '--to', '2027-02-01', '--expand')
    const occurrences = expanded.events.filter((event: { summary: string }) => event.summary.startsWith('Planning'))
    // Weekly from Jan 11, COUNT=4: Jan 11, 18, 25 fall in January; Feb 1 does not.
    assert.equal(occurrences.length, 3)
    assert.ok(occurrences.every((event: { recurrenceId?: string }) => event.recurrenceId))

    const february = await run('events', 'list', '--from', '2027-02-02', '--to', '2027-03-01')
    assert.equal(february.count, 0)
  })

  await t.test('partial update keeps everything else', async () => {
    await run('events', 'update', timedUrl, '--start', '2027-01-11T11:00', '--tz', 'Europe/Belgrade', '--location', '', '--attendees', 'secondary.attendee@example.test')
    const event = (await run('events', 'get', timedUrl)).event
    assert.equal(event.start, '20270111T110000')
    assert.equal(event.end, '20270111T114500', 'duration is preserved')
    assert.equal(event.location, undefined)
    assert.equal(event.description, 'Line 1\nLine 2')
    assert.deepEqual(event.alarms, ['-PT15M'])
    assert.deepEqual(event.attendees.map((attendee: { email: string }) => attendee.email), [
      'primary.attendee@example.test', 'secondary.attendee@example.test',
    ])

    await run('events', 'update', '--uid', event.uid, '--repeat', 'none', '--remove-attendees', 'primary.attendee@example.test')
    const updated = (await run('events', 'get', timedUrl)).event
    assert.equal(updated.recurrence, undefined)
    assert.deepEqual(updated.attendees.map((attendee: { email: string }) => attendee.email), ['secondary.attendee@example.test'])
    assert.match(await rawObject(timedUrl), /SEQUENCE:2/)
  })

  await t.test('updating a missing event fails clearly', async () => {
    await assert.rejects(run('events', 'update', `${timedUrl}.missing`, '--summary', 'x'), /Event not found/)
  })

  await t.test('delete by URL and by UID', async () => {
    await run('events', 'delete', allDayUrl)
    const uid = (await run('events', 'get', timedUrl)).event.uid
    await run('events', 'delete', '--uid', uid)
    const remaining = await run('events', 'list')
    assert.equal(remaining.count, 0)
  })
})
