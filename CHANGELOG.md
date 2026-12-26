# Changelog

All notable changes to this project should be documented in this file.

The format is inspired by Keep a Changelog, with lightweight SemVer rules documented in [`docs/versioning.md`](./docs/versioning.md).

## [Unreleased]

## [1.0.1] - 2026-12-26

### Changed
- Update the locked versions of `tsdav` to 2.5.3 and `tsx` to 4.23.16.
- Run CI on pushes to `develop` and target Dependabot updates there.

### Security
- Update the transitive development dependency `semver` to 7.8.6 to address the audit finding in range parsing.

## [1.0.0] - 2026-12-12

First stable release. The ICS layer is now RFC 5545 compliant, events support
time zones, all-day dates, recurrence and reminders, and the CLI is tested end
to end against a real CalDAV server.

### Added
- `events get` shows one event by URL or `--uid`, with attendees, reminders and description.
- `--uid` for `events update` and `events delete`; `--calendar` for every event command.
- `events list --from/--to` (dates or date-times) and `--expand`, overriding the env defaults; events are sorted by start.
- All-day events: `--start 2026-05-07 [--end 2026-05-09]` (inclusive last day).
- Time zones: `--tz Europe/Belgrade` writes `DTSTART;TZID=…` with a generated `VTIMEZONE`.
- Recurrence: `--repeat daily|weekly|weekdays|monthly|yearly|<RRULE>`; `events update --repeat none` removes it.
- Reminders: `--alarm 15m,1d` adds `VALARM` blocks on create.
- Parsed events expose `uid`, `allDay`, `timeZone`, `recurrence`, `recurrenceId`, `status`, `organizer`, `attendees` and `alarms`.
- Per-command help: `icalendar events create --help`.
- Library exports `parseCalendarEvent`, `parseCalendarEvents`, `patchExistingEventIcs`, `RunCliOptions`, `GetEventInput`, `CalendarEventAttendee`; `runCli(args, { config, gateway })` accepts injected dependencies.
- CalDAV integration test suite (`npm run test:integration`) that runs in CI against Radicale.

### Changed
- **Breaking:** Node.js 22 or newer is required (Node 20 is end of life).
- **Breaking:** `events update` changes only the fields you pass; `--summary`, `--start` and `--end` are no longer required. Moving only the start keeps the duration. `--description ""` / `--location ""` remove those fields.
- **Breaking:** updating a URL that does not exist fails with `event_not_found` instead of creating a new event.
- **Breaking:** `timeRange` in JSON output and the `TimeRange` type use ISO 8601 UTC (`2026-05-01T00:00:00Z`).
- **Breaking:** text output of `events list` shows a readable `when:` line instead of raw `start:`/`end:` values. JSON keys are unchanged.
- `--end` is optional on create: one hour for timed events, the same day for all-day events.
- Unknown commands and flags now fail with `unknown_command` / `unknown_flag` (exit code 1) instead of being ignored.
- Missing or invalid configuration produces an `invalid_config` error that lists the affected variables, without printing their values.
- Connection failures name the host and cause, with a hint about app-specific passwords on authentication errors.
- Generated ICS folds long lines, quotes `CN` parameters, escapes CR/LF, and adds `CALSCALE:GREGORIAN`.
- Dependencies: tsdav 2.5.2, dotenv 18, tsup 9; `cac` was dropped in favour of built-in help.

### Fixed
- Text values were returned still escaped (`Hi\, there`); they are now unescaped.
- `DTSTART;TZID=…` lost its time zone when parsed.
- An event without a description showed its reminder's `DESCRIPTION` ("Reminder"); nested `VALARM` properties are now ignored when reading and never changed when updating.
- Updating an event whose `DTSTART` carried parameters (`TZID`, `VALUE=DATE`) added a duplicate `DTSTART` instead of replacing it.
- `CALDAV_RANGE_START`/`CALDAV_RANGE_END` were sent to the server in a format tsdav rejects, so time-range listing never worked.
- CalDAV write failures (403, 404, 412, 5xx) were reported as success.
- Importing the package as a library ran the CLI against `process.argv`.
- With `--expand`, only the first occurrence of each recurring event was returned.

### Security
- Patched `glob`, `minimatch` and `cross-spawn` in the development toolchain; `npm audit` is clean.

## [0.3.0] - 2026-11-02

### Fixed
- Patched vulnerable development dependencies in the coverage and build tools while retaining Node 20 support.
- Hardened release retries to stop on registry errors or a different published tarball and reuse an existing GitHub release.
- Corrected packaged CLI smoke tests to check the actual version output and install from an unambiguous local path.

### Changed
- Added dependency auditing and packaged CLI smoke tests to CI.
- Aligned Node type definitions with the oldest supported runtime and documented synchronized package/lockfile version bumps.
- Updated Zod to 4.6.7 and added automated dependency updates.

## [0.2.2] - 2026-11-02

### Changed
- Updated Zod from 4.4.1 to 4.6.6.

## [0.2.1] - 2026-06-25

### Added
- `events update --remove-attendees` removes one or more attendees while preserving the existing event object.

### Changed
- `events update` now patches the existing CalDAV `.ics` object in place instead of rebuilding a fresh VEVENT, preserving `UID`, `VALARM`, organizer details, and provider-added attendee metadata.

### Fixed
- iCloud updates no longer drop raw reminder alarms or accepted attendee/principal metadata during ordinary event edits.

## [0.2.0] - 2026-05-12

### Added
- `CONTRIBUTING.md` with contributor workflow and architectural guardrails
- `SECURITY.md` with private vulnerability reporting guidance and secret-handling expectations
- programmatic API: `src/index.ts` now exports domain types (`Calendar`, `CalendarEvent`, `EventDraft`, `EventAttendee`, `EventMutationResult`, `EventUpdate`, `TimeRange`), `buildEventIcs`, `CalendarGatewayPort`, `RuntimeConfig`, `TsdavCalendarGateway`, and `CliError`
- README programmatic usage section with CalDAV gateway and ICS generation examples

### Changed
- removed self-referential internal placeholders from public docs in favor of generic examples
- removed the large hero asset from the published npm package to keep installs leaner
- cleaned README and release docs so automation guidance matches the workflows that actually exist
- `docs/automation-integration.md` install flow now shows `npm install -g` as the primary option
- CI matrix extended to Node 20, 22, and 24 to match the release build Node version
- `package.json` author field now includes full name, email, and GitHub URL
- GitHub Actions versions in both workflows upgraded to v6 (`actions/checkout`, `actions/setup-node`) to avoid Node.js 20 runtime deprecation

## [0.1.5] - 2026-05-07

### Fixed
- `events delete --json <url>` now works correctly when `--json` appears before the positional event URL

## [0.1.4] - 2026-05-07

### Fixed
- restored a real executable Node shebang in the published CLI entrypoint so global npm installs can run `icalendar` directly
- made `--version` read the packaged version instead of a stale hardcoded value

## [0.1.3] - 2026-05-07

### Changed
- replaced the GitHub Release action step with `gh release create` to remove the deprecated Node 20 action runtime warning
- expanded automated coverage around runtime routing, ICS generation/parsing, renderers, and time-range helpers

### Fixed
- release automation no longer depends on `softprops/action-gh-release`

## [0.1.2] - 2026-05-07

### Fixed
- aligned GitHub Actions npm Trusted Publishing setup with npm docs by adding `registry-url` and modern action/runtime versions

## [0.1.1] - 2026-05-07

### Changed
- switched release automation from token-based npm publishing to npm Trusted Publishing via GitHub OIDC
- refreshed README badges and install/release guidance for the public npm package

### Fixed
- removed README internal automation details that do not belong in the public-facing docs

## [0.1.0] - 2026-05-06

### Added
- layered CLI architecture aligned with `threads-cli`
- CalDAV event create/update/delete flows
- attendee invite support for create and update
- organizer common name support through `CALDAV_ORGANIZER_NAME`
- JSON and text renderers
- CI workflow, release workflow, and optional live smoke workflow scaffold
- agent integration, architecture, release, and versioning docs
- hero and demo assets for GitHub presentation

### Changed
- CalDAV gateway split into smaller infrastructure modules
- README rewritten for public and agent-facing usage
- packaging hardened with exports, files, engines, verify, and coverage scripts

### Fixed
- runtime-safe `tsdav` integration for live execution
- `--help` and `--version` behavior without requiring CalDAV credentials
