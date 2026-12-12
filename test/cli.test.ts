import test from 'node:test'
import assert from 'node:assert/strict'

import { parseArgs, parseEmails, parseList } from '../src/app/commands/args.js'
import { runCommand } from '../src/app/commands/runtime.js'
import type { CalendarGatewayPort, GetEventInput, ListEventsInput, UpdateEventInput } from '../src/app/ports/calendar-gateway.port.js'
import type { RuntimeConfig } from '../src/app/ports/config-reader.port.js'
import { renderHelp, runCli } from '../src/cli-app.js'
import { EnvConfigReader } from '../src/infra/config/env-config.reader.js'
import { formatEventTime, renderEventDetailText } from '../src/presentation/text/renderers.js'
import { CliError } from '../src/shared/errors/cli-error.js'

const code = (expected: string) => (error: unknown) => error instanceof CliError && error.code === expected

const config: RuntimeConfig = { serverUrl: 'https://caldav.example.com/', username: 'user', password: 'secret-password' }
const calendars = [
  { id: '1', displayName: 'Personal', url: 'https://caldav.example.com/personal/' },
  { id: '2', displayName: 'Work', url: 'https://caldav.example.com/work/' },
]
const storedEvent = {
  summary: 'Planning', start: '20261212T100000', end: '20261212T110000', timeZone: 'Europe/Belgrade',
  uid: 'uid-42', url: 'https://caldav.example.com/work/uid-42.ics',
}

const recordingGateway = () => {
  const calls: { list?: ListEventsInput, get?: GetEventInput, update?: UpdateEventInput, deleted?: string } = {}
  const gateway: CalendarGatewayPort = {
    async listCalendars() { return calendars },
    async listEvents(input) {
      calls.list = input
      return [
        { summary: 'Later', start: '20261215T090000Z', url: 'b' },
        { summary: 'Earlier', start: '20261214', url: 'a' },
      ]
    },
    async getEvent(input) {
      calls.get = input
      return input.uid === 'uid-42' || input.url === storedEvent.url ? storedEvent : undefined
    },
    async createEvent(input) { return { ok: true, calendarName: input.calendar.displayName, url: 'created' } },
    async updateEvent(input) {
      calls.update = input
      return { ok: true, calendarName: input.calendar.displayName, url: input.update.url }
    },
    async deleteEvent(input) {
      calls.deleted = input.url
      return { ok: true, calendarName: input.calendar.displayName, url: input.url }
    },
  }
  return { gateway, calls }
}

const capture = async (fn: () => Promise<void>) => {
  const out: string[] = []
  const err: string[] = []
  const log = console.log
  const error = console.error
  const exitCode = process.exitCode
  console.log = (...args) => out.push(args.join(' '))
  console.error = (...args) => err.push(args.join(' '))
  try {
    await fn()
    return { stdout: out.join('\n'), stderr: err.join('\n'), exitCode: process.exitCode }
  } finally {
    console.log = log
    console.error = error
    process.exitCode = exitCode
  }
}

test('parseArgs supports --flag value, --flag=value, booleans and positionals', () => {
  const parsed = parseArgs(['events', 'get', 'url-1', '--uid=abc', '--json', '--calendar', 'Work'], 2, {
    values: ['--uid', '--calendar'], positionals: 1,
  })
  assert.equal(parsed.values.get('--uid'), 'abc')
  assert.equal(parsed.values.get('--calendar'), 'Work')
  assert.ok(parsed.booleans.has('--json'))
  assert.deepEqual(parsed.positionals, ['url-1'])
  assert.deepEqual(parseArgs(['a', 'b', '--', '--literal'], 2, { positionals: 1 }).positionals, ['--literal'])
  assert.equal(parseArgs(['a', 'b', '--description', ''], 2, { values: ['--description'] }).values.get('--description'), '')
})

test('parseArgs rejects unknown flags, missing values and extra arguments', () => {
  assert.throws(() => parseArgs(['events', 'list', '--form', 'x'], 2, { values: ['--from'] }), code('unknown_flag'))
  assert.throws(() => parseArgs(['events', 'list', '--from'], 2, { values: ['--from'] }), code('missing_value'))
  assert.throws(() => parseArgs(['events', 'list', '--from', '--json'], 2, { values: ['--from'] }), code('missing_value'))
  assert.throws(() => parseArgs(['events', 'list', '--json=1'], 2, {}), code('invalid_flag'))
  assert.throws(() => parseArgs(['events', 'list', 'extra'], 2, {}), code('unexpected_argument'))
})

test('parseList and parseEmails split and validate lists', () => {
  assert.equal(parseList(undefined), undefined)
  assert.equal(parseList(' , '), undefined)
  assert.deepEqual(parseEmails('a@example.test, b@example.test', '--attendees'), ['a@example.test', 'b@example.test'])
  assert.throws(() => parseEmails('not-an-email', '--attendees'), code('invalid_email'))
})

test('events list takes --calendar, --from, --to and --expand and sorts by start', async () => {
  const { gateway, calls } = recordingGateway()
  const { stdout } = await capture(async () => {
    await runCommand({ gateway, config, args: ['events', 'list', '--calendar', 'work', '--from', '2026-12-01', '--to', '2026-12-31', '--expand', '--json'] })
  })
  const result = JSON.parse(stdout)
  assert.equal(calls.list?.calendar.displayName, 'Work')
  assert.equal(calls.list?.expandRecurring, true)
  assert.deepEqual(calls.list?.timeRange, { start: '2026-12-01T00:00:00Z', end: '2026-12-31T00:00:00Z' })
  assert.deepEqual(result.events.map((event: { summary: string }) => event.summary), ['Earlier', 'Later'])
})

test('events get finds an event by UID and renders details', async () => {
  const { gateway, calls } = recordingGateway()
  const { stdout } = await capture(async () => {
    await runCommand({ gateway, config, args: ['events', 'get', '--uid', 'uid-42', '--calendar', 'Work'] })
  })
  assert.equal(calls.get?.uid, 'uid-42')
  assert.match(stdout, /summary: Planning/)
  assert.match(stdout, /when: 2026-12-12 10:00 → 11:00 \(Europe\/Belgrade\)/)
  assert.match(stdout, /uid: uid-42/)
})

test('events get reports a missing event and validates its reference', async () => {
  const { gateway } = recordingGateway()
  await assert.rejects(runCommand({ gateway, config, args: ['events', 'get', '--uid', 'nope'] }), code('event_not_found'))
  await assert.rejects(runCommand({ gateway, config, args: ['events', 'get'] }), code('missing_flags'))
  await assert.rejects(runCommand({ gateway, config, args: ['events', 'get', 'u', '--uid', 'x'] }), code('invalid_flag'))
})

test('events update resolves --uid and passes only the changed fields', async () => {
  const { gateway, calls } = recordingGateway()
  await capture(async () => {
    await runCommand({ gateway, config, args: ['events', 'update', '--uid', 'uid-42', '--calendar', 'Work', '--location', '', '--repeat', 'none'] })
  })
  assert.equal(calls.update?.update.url, storedEvent.url)
  assert.equal(calls.update?.update.location, '')
  assert.equal(calls.update?.update.recurrence, null)
  assert.equal(calls.update?.update.summary, undefined)
  assert.equal('uid' in (calls.update?.update ?? {}), false)
  await assert.rejects(runCommand({ gateway, config, args: ['events', 'update', 'u', '--summary', ''] }), code('invalid_flag'))
})

test('events delete accepts a positional URL or --uid', async () => {
  const { gateway, calls } = recordingGateway()
  await capture(async () => {
    await runCommand({ gateway, config, args: ['events', 'delete', '--uid', 'uid-42'] })
  })
  assert.equal(calls.deleted, storedEvent.url)
  await capture(async () => {
    await runCommand({ gateway, config, args: ['events', 'delete', '--json', 'https://caldav.example.com/x.ics'] })
  })
  assert.equal(calls.deleted, 'https://caldav.example.com/x.ics')
})

test('events create rejects bad input before touching the server', async () => {
  const { gateway } = recordingGateway()
  await assert.rejects(runCommand({ gateway, config, args: ['events', 'create', '--summary', 'S', '--start', '2026-12-12', '--attendees', 'nope'] }), code('invalid_email'))
  await assert.rejects(runCommand({ gateway, config, args: ['events', 'create', '--summary', 'S', '--start', '2026-12-12', '--colour', 'red'] }), code('unknown_flag'))
})

test('runCli reports unknown commands without reading configuration', async () => {
  const { stderr, exitCode } = await capture(() => runCli(['evnts', 'list'], { config: undefined }))
  assert.equal(exitCode, 1)
  assert.match(stderr, /Unknown command: evnts list/)
})

test('runCli prints a readable configuration error without secret values', async () => {
  const previous = { ...process.env }
  for (const key of Object.keys(process.env)) if (key.startsWith('CALDAV_')) delete process.env[key]
  process.env.CALDAV_SERVER_URL = 'not a url'
  process.env.CALDAV_PASSWORD = 'super-secret-value'
  try {
    const { stderr, exitCode } = await capture(() => runCli(['calendars', 'list', '--json']))
    assert.equal(exitCode, 1)
    const error = JSON.parse(stderr).error
    assert.equal(error.code, 'invalid_config')
    assert.match(error.message, /CALDAV_SERVER_URL must be a URL/)
    assert.match(error.message, /CALDAV_USERNAME is required/)
    assert.doesNotMatch(stderr, /super-secret-value|not a url/)
  } finally {
    process.env = previous
  }
})

test('runCli runs commands with an injected gateway and prints help and version', async () => {
  const { gateway } = recordingGateway()
  const list = await capture(() => runCli(['--json'], { gateway, config }))
  assert.equal(JSON.parse(list.stdout).count, 2)
  assert.equal(list.exitCode, undefined)

  const failed = await capture(() => runCli(['events', 'get', '--uid', 'missing'], { gateway, config }))
  assert.equal(failed.exitCode, 1)
  assert.match(failed.stderr, /^Error: Event not found/)

  const help = await capture(() => runCli(['events', 'create', '--help']))
  assert.match(help.stdout, /\$ icalendar events create --summary <text> --start <date>/)
  assert.match(help.stdout, /--repeat <rule>/)
  assert.match(renderHelp([]), /events get/)

  const version = await capture(() => runCli(['--version']))
  assert.match(version.stdout, /^icalendar\/\d+\.\d+\.\d+ /)
})

test('EnvConfigReader accepts date-only ranges and an injected environment', () => {
  const reader = new EnvConfigReader({
    CALDAV_SERVER_URL: 'https://caldav.example.com/', CALDAV_USERNAME: 'u', CALDAV_PASSWORD: 'p',
    CALDAV_RANGE_START: '2026-12-01', CALDAV_EXPAND_RECURRING: 'false',
  })
  const result = reader.readRuntimeConfig()
  assert.equal(result.rangeStart, '2026-12-01')
  assert.equal(result.expandRecurring, false)
  assert.throws(() => new EnvConfigReader({ ...process.env, CALDAV_SERVER_URL: 'https://x.test/', CALDAV_USERNAME: 'u', CALDAV_PASSWORD: 'p', CALDAV_EXPAND_RECURRING: 'yes' }).readRuntimeConfig(), code('invalid_config'))
})

test('formatEventTime covers all-day, multi-day and UTC events', () => {
  assert.equal(formatEventTime({ summary: 's', url: 'u' }), '-')
  assert.equal(formatEventTime({ summary: 's', url: 'u', start: '20261224', end: '20261225' }), '2026-12-24 (all day)')
  assert.equal(formatEventTime({ summary: 's', url: 'u', start: '20261224', end: '20261227' }), '2026-12-24 → 2026-12-26 (all day)')
  assert.equal(formatEventTime({ summary: 's', url: 'u', start: '20261224' }), '2026-12-24 (all day)')
  assert.equal(formatEventTime({ summary: 's', url: 'u', start: '20261224T100000Z', end: '20261224T110000Z' }), '2026-12-24 10:00 → 11:00 UTC')
  assert.equal(formatEventTime({ summary: 's', url: 'u', start: '20261224T220000Z', end: '20261225T010000Z' }), '2026-12-24 22:00 UTC → 2026-12-25 01:00 UTC')
  assert.equal(formatEventTime({ summary: 's', url: 'u', start: '20261224T100000' }), '2026-12-24 10:00')
})

test('renderEventDetailText includes optional details', () => {
  const text = renderEventDetailText({
    ok: true,
    calendarName: 'Work',
    event: {
      ...storedEvent,
      recurrence: 'FREQ=WEEKLY', location: 'Room 1', status: 'CONFIRMED', organizer: 'organizer@example.test',
      attendees: [{ email: 'primary.attendee@example.test', status: 'ACCEPTED' }, { email: 'secondary.attendee@example.test' }],
      alarms: ['-PT15M'], description: 'Line 1\nLine 2',
    },
  })
  assert.match(text, /repeats: FREQ=WEEKLY/)
  assert.match(text, /  - primary\.attendee@example\.test \(accepted\)/)
  assert.match(text, /  - secondary\.attendee@example\.test$/m)
  assert.match(text, /reminders: -PT15M/)
  assert.match(text, /description:\n  Line 1\n  Line 2/)
})
