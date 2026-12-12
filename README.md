# icalendar

[![Release](https://github.com/cayde-6/icalendar/actions/workflows/release.yml/badge.svg)](https://github.com/cayde-6/icalendar/actions/workflows/release.yml)
[![npm version](https://img.shields.io/npm/v/%40cayde-6%2Ficalendar)](https://www.npmjs.com/package/@cayde-6/icalendar)
[![npm downloads](https://img.shields.io/npm/dt/%40cayde-6%2Ficalendar)](https://www.npmjs.com/package/@cayde-6/icalendar)
[![CI](https://github.com/cayde-6/icalendar/actions/workflows/ci.yml/badge.svg)](https://github.com/cayde-6/icalendar/actions/workflows/ci.yml)
[![Coverage](https://codecov.io/gh/cayde-6/icalendar/branch/main/graph/badge.svg)](https://codecov.io/gh/cayde-6/icalendar)

![icalendar hero](./assets/hero.png)

TypeScript CLI for **CalDAV calendars**, **iCalendar events**, and **automation-friendly workflows**.

Published package: [`@cayde-6/icalendar`](https://www.npmjs.com/package/@cayde-6/icalendar)

`icalendar` gives scripts, automations, and integrations a thin, reliable interface for:
- listing calendars
- listing events in a date range, with recurring events expanded on request
- fetching one event by URL or UID
- creating timed, all-day, time-zoned and recurring events with reminders
- updating only the fields you name, without losing alarms or attendee metadata
- deleting events
- sending attendee invites through CalDAV/iCalendar
- setting a friendly organizer display name (for example `Calendar Bot`)

It was validated live against **real iCloud CalDAV** with create → update → invite → delete flows, and every CI run exercises the full flow against a real CalDAV server (Radicale).

## Why this exists

Most CalDAV tooling is either too low-level for automation or too UI-centric for scripts and integrations. This repo wraps the ugly parts behind a small CLI and a layered codebase that is easy to embed, extend, and reason about.

## Features

- ESM TypeScript CLI and library with clean layering
- published npm package: `@cayde-6/icalendar` (Node.js 22+)
- CalDAV access via `tsdav`
- RFC 5545 output: 75-octet line folding, proper escaping and quoting, `VTIMEZONE` for zoned times
- all-day events, IANA time zones (`--tz`), recurrence rules (`--repeat`) and reminders (`--alarm`)
- invite-ready ICS with attendees on create and update
- partial in-place updates that preserve `UID`, `VALARM` blocks, overrides and provider-added attendee metadata
- lookups by object URL or by `UID`
- configurable organizer common name via env
- text and JSON output modes, stable error codes
- clear errors for unknown commands/flags and missing configuration (secrets are never echoed)
- integration-tested against a real CalDAV server in CI, live-tested against iCloud
- GitHub Release + npm Trusted Publishing workflow
- architecture and integration docs for embedders

## Install

### From npm

```bash
npm install -g @cayde-6/icalendar
icalendar --help
icalendar --version
```

### From source

```bash
git clone https://github.com/cayde-6/icalendar.git
cd icalendar
npm install
npm run build
```

### Use as a local CLI

```bash
npm link
icalendar --help
```

### Use without linking

```bash
node --import tsx src/cli.ts --help
node dist/cli.js calendars list
```

## Configuration

Copy the example file:

```bash
cp .env.example .env
```

Required configuration:

```env
CALDAV_SERVER_URL=https://caldav.icloud.com/
CALDAV_USERNAME=primary.attendee@example.test
CALDAV_PASSWORD=app-specific-password
```

Optional configuration:

```env
CALDAV_CALENDAR_NAME=Example Calendar
CALDAV_ORGANIZER_NAME=Calendar Bot
CALDAV_RANGE_START=2026-05-07
CALDAV_RANGE_END=2026-05-08T00:00:00+02:00
CALDAV_EXPAND_RECURRING=true
```

`CALDAV_CALENDAR_NAME` and the range variables are defaults; the `--calendar`, `--from` and `--to` flags override them per command. Without a calendar name the first calendar is used.

### iCloud setup: generate an app-specific password

For iCloud CalDAV you need an **app-specific password**. Your normal Apple ID password will not work.

How to generate it:

1. Go to your Apple account settings: <https://account.apple.com/>
2. Sign in with the Apple account that owns the iCloud calendar
3. Open the **Sign-In and Security** section
4. Find **App-Specific Passwords**
5. Create a new password, for example named `icalendar`
6. Copy the generated password and put it into:

```env
CALDAV_PASSWORD=your-app-specific-password
```

Recommended iCloud values:

```env
CALDAV_SERVER_URL=https://caldav.icloud.com/
CALDAV_USERNAME=your-apple-id-email@example.com
CALDAV_PASSWORD=your-app-specific-password
```

If authentication fails, the most common cause is using the normal Apple ID password instead of the generated app-specific one.

## Quick examples

Run `icalendar <command> --help` for every option of a command.

### List calendars

```bash
icalendar calendars list
icalendar calendars list --json
```

### List events

```bash
icalendar events list
icalendar events list --calendar "Work" --from 2026-05-01 --to 2026-06-01
icalendar events list --from 2026-05-01 --expand --json   # one entry per occurrence
```

`--to` defaults to 30 days after `--from`. Events are sorted by start time.

### Show one event

```bash
icalendar events get "https://caldav.example.com/calendars/personal/event.ics"
icalendar events get --uid "6f1c…@example.test" --json
```

### Create an event

```bash
icalendar events create \
  --summary "Family sync" \
  --start "2026-05-07T18:00" --end "2026-05-07T18:30" --tz "Europe/Belgrade" \
  --description "Agenda review" \
  --location "Belgrade" \
  --attendees "primary.attendee@example.test,secondary.attendee@example.test" \
  --alarm 15m
```

Date and time input:

| `--start` / `--end` value | Result |
| --- | --- |
| `2026-05-07` | all-day event; `--end` is the **last** day (inclusive) and defaults to the same day |
| `2026-05-07T18:00` with `--tz Europe/Belgrade` | wall-clock time in that zone (`DTSTART;TZID=…` plus a `VTIMEZONE`) |
| `2026-05-07T18:00:00+02:00` | absolute time, stored in UTC (or converted to `--tz` when given) |

`--end` is optional for timed events and defaults to one hour after the start.

Recurring events and reminders:

```bash
icalendar events create --summary "Standup" --start "2026-05-11T09:00" --tz "Europe/Belgrade" \
  --end "2026-05-11T09:15" --repeat weekdays --alarm 5m
icalendar events create --summary "Retro" --start "2026-05-15T16:00:00Z" \
  --repeat "FREQ=WEEKLY;INTERVAL=2;COUNT=6" --alarm "1d,1h"
```

`--repeat` accepts `daily`, `weekly`, `weekdays`, `monthly`, `yearly`, or any RFC 5545 `RRULE` value. `--alarm` accepts comma-separated offsets before the start such as `10m`, `1h30m`, `2d`, `1w`.

### Update an event

Only the fields you pass change:

```bash
icalendar events update "https://caldav.example.com/calendars/personal/event.ics" --location "Room 2"

icalendar events update --uid "6f1c…@example.test" \
  --start "2026-05-07T19:00" --tz "Europe/Belgrade" \
  --attendees "new.attendee@example.test" \
  --remove-attendees "old.attendee@example.test"
```

#### Update semantics

- Identify the event by URL (positional or `--url`) or by `--uid`.
- Pass at least one of `--summary`, `--start`, `--end`, `--description`, `--location`, `--attendees`, `--remove-attendees`, `--repeat`.
- Moving only `--start` keeps the event's duration. `--tz` applies to `--start`/`--end`.
- `--description ""` / `--location ""` remove the field. `--repeat none` makes the event non-recurring.
- `--attendees` adds missing attendees by email. It does **not** replace the entire attendee list.
- `--remove-attendees` removes matching attendees (also from overridden occurrences). Other attendee/provider metadata is preserved.
- Existing events are patched in place: the CLI fetches the current `.ics`, edits the series' main VEVENT, and writes it back to the same URL. Nested `VALARM` blocks are never modified.
- Preserved fields include `UID`, `VALARM` reminder blocks, organizer metadata, overridden occurrences and provider-added attendee/principal metadata.
- `SEQUENCE` is incremented and `DTSTAMP` refreshed on every update.
- Updating a URL that does not exist fails with `event_not_found` instead of creating a new event.

Calendar-provider caveat: raw `VALARM` blocks can be preserved in the organizer CalDAV object, but some clients/providers (notably iCloud invite flows) may still treat visible reminders as per-user/client state. If user-visible alerts matter, re-check them in the target calendar client after accepting/updating the invite.

### Delete an event

```bash
icalendar events delete "https://caldav.example.com/calendars/personal/event.ics"
icalendar events delete --uid "6f1c…@example.test"
```

### Errors

Errors go to stderr with exit code 1. With `--json` they look like:

```json
{ "ok": false, "error": { "code": "event_not_found", "message": "Event not found: …" } }
```

Common codes: `invalid_config`, `unknown_command`, `unknown_flag`, `missing_flags`, `missing_value`, `invalid_datetime`, `invalid_timezone`, `invalid_time_range`, `invalid_rrule`, `invalid_alarm`, `invalid_email`, `calendar_not_found`, `event_not_found`, `caldav_connect_failed`, `caldav_error`.

## Programmatic usage

The package can also be used as a library.

### CalDAV gateway

```ts
import { TsdavCalendarGateway } from '@cayde-6/icalendar'
import type { RuntimeConfig } from '@cayde-6/icalendar'

const config: RuntimeConfig = {
  serverUrl: 'https://caldav.icloud.com/',
  username: 'user@example.com',
  password: 'app-specific-password',
}

const gateway = new TsdavCalendarGateway(config)
const calendars = await gateway.listCalendars()
const events = await gateway.listEvents({ calendar: calendars[0] })
```

### ICS generation

```ts
import { buildEventIcs } from '@cayde-6/icalendar'
import type { EventDraft } from '@cayde-6/icalendar'

const draft: EventDraft = {
  summary: 'Team standup',
  start: '2026-05-07T10:00:00+02:00',
  end: '2026-05-07T10:15:00+02:00',
  attendees: [{ email: 'colleague@example.com' }],
}

const ics = buildEventIcs(draft, undefined, 'organizer@example.com', 'Calendar Bot')
```

`EventDraft` also takes `timeZone`, `recurrence` and `alarms`, and `start` may be a plain date for all-day events.

### ICS parsing and patching

```ts
import { parseCalendarEvent, parseCalendarEvents, patchExistingEventIcs } from '@cayde-6/icalendar'

const event = parseCalendarEvent(icsText, 'https://caldav.example.com/cal/event.ics')
const occurrences = parseCalendarEvents(icsText, url) // every VEVENT, including overrides
const patched = patchExistingEventIcs(icsText, { url, location: 'Room 2' })
```

### Running the CLI in-process

```ts
import { runCli } from '@cayde-6/icalendar'

await runCli(['events', 'list', '--json'], { config, gateway })
```

Importing the package never runs the CLI; only the `icalendar` binary does.

Exported types: `Calendar`, `CalendarEvent`, `CalendarEventAttendee`, `EventDraft`, `EventAttendee`, `EventMutationResult`, `EventUpdate`, `TimeRange`, `CalendarGatewayPort`, `ListEventsInput`, `GetEventInput`, `CreateEventInput`, `UpdateEventInput`, `DeleteEventInput`, `RuntimeConfig`, `RunCliOptions`.

## Automation integration

If another automation, script, or service wants to adopt this CLI, start here:
- [Automation integration guide](./docs/automation-integration.md)
- [Architecture](./docs/architecture.md)

Short version:
1. install dependencies
2. provide `.env`
3. run `npm run build`
4. use `icalendar ...` or `node dist/cli.js ...`
5. prefer `--json` for machine consumers

## Development

```bash
npm run check             # typecheck sources and tests
npm run build
npm test
npm run test:coverage
npm run verify            # check + build + coverage
```

### Integration tests

The integration suite runs the CLI end to end against a real CalDAV server. Locally, with Python available:

```bash
pip install radicale
python -m radicale --storage-filesystem-folder=/tmp/radicale --auth-type=none --server-hosts=127.0.0.1:5232 &
ICALENDAR_IT_SERVER_URL=http://127.0.0.1:5232/ npm run test:integration
```

CI runs the same suite on every push and pull request.

## Test strategy

Unit tests cover:
- RFC 5545 content lines: escaping, folding (UTF-8 safe), parameter parsing
- date/time input: all-day, zoned, UTC; time zone validation; `VTIMEZONE` generation
- recurrence rules and reminder offsets
- ICS generation and component-aware parsing (VALARM isolation, overrides, attendees)
- in-place event patching: partial updates, duration preservation, attendee add/remove, recurrence edits
- argument parsing, command routing, help/version, error rendering and configuration errors
- calendar selection, time ranges, renderers, CalDAV error mapping

Integration tests (`npm run test:integration`, run in CI against Radicale) cover calendar listing, create (zoned + recurring + reminder + attendees, all-day), get by URL and UID, range listing with and without expansion, partial updates, missing-event errors, and delete by URL and UID.

## Architecture

`icalendar` follows a layered CLI structure:

```text
cli -> app(commands/use-cases) -> domain -> infra -> presentation -> shared
```

The CalDAV SDK stays in `infra/`, use-cases orchestrate, domain stays provider-agnostic, and renderers only format output.

## Reliability notes

- invite flows were smoke-tested live against iCloud CalDAV
- every CI run exercises create → get → list → update → delete against a real CalDAV server
- `--help` and `--version` do not require env credentials
- CalDAV write failures (403/404/412/5xx) are reported as errors, never as success
- organizer display name is configurable with `CALDAV_ORGANIZER_NAME`
- attendee invites work in both create and update flows
- CLI defaults to the first calendar when neither `--calendar` nor `CALDAV_CALENDAR_NAME` is set
- `npm run verify` covers typecheck (sources and tests), build, tests, and coverage reporting

## Releases

- GitHub releases are created from pushed tags: `v*`
- npm publishing is wired through **npm Trusted Publishing** from GitHub Actions
- current public package name: `@cayde-6/icalendar`

## Repo docs

- [Automation integration guide](./docs/automation-integration.md)
- [Architecture](./docs/architecture.md)
- [Release checklist](./docs/release-checklist.md)
- [Versioning policy](./docs/versioning.md)
- [Changelog](./CHANGELOG.md)
- [Contributing guide](./CONTRIBUTING.md)
- [Security policy](./SECURITY.md)
- GitHub Actions: `.github/workflows/ci.yml`, `.github/workflows/release.yml`

## License

MIT

