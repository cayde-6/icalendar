import { readFileSync } from 'node:fs'

import { EnvConfigReader } from './infra/config/env-config.reader.js'
import { TsdavCalendarGateway } from './infra/caldav/tsdav-calendar.gateway.js'
import { printError, resolveCommandName, runCommand } from './app/commands/runtime.js'
import type { CalendarGatewayPort } from './app/ports/calendar-gateway.port.js'
import type { RuntimeConfig } from './app/ports/config-reader.port.js'
import { CliError } from './shared/errors/cli-error.js'

const packageVersion = (() => {
  try {
    return JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version as string
  /* c8 ignore next 3 -- package.json always ships with the package */
  } catch {
    return '0.0.0'
  }
})()

type OptionHelp = [flag: string, description: string]
type CommandHelp = { name: string, usage: string, description: string, options: OptionHelp[] }

const JSON_OPTION: OptionHelp = ['--json', 'Machine-readable output']
const CALENDAR_OPTION: OptionHelp = ['--calendar <name>', 'Calendar display name (default: CALDAV_CALENDAR_NAME or the first calendar)']

export const COMMAND_HELP: CommandHelp[] = [
  { name: 'calendars list', usage: 'calendars list', description: 'List available calendars', options: [JSON_OPTION] },
  {
    name: 'events list',
    usage: 'events list',
    description: 'List events (default command)',
    options: [
      CALENDAR_OPTION,
      ['--from <date>', 'Range start, e.g. 2026-05-01 or 2026-05-01T00:00:00+02:00'],
      ['--to <date>', 'Range end (default: 30 days after --from)'],
      ['--expand', 'Expand recurring events into occurrences'],
      JSON_OPTION,
    ],
  },
  {
    name: 'events get',
    usage: 'events get <url> | --uid <uid>',
    description: 'Show one event by URL or UID',
    options: [['--url <url>', 'Event object URL'], ['--uid <uid>', 'Event UID'], CALENDAR_OPTION, JSON_OPTION],
  },
  {
    name: 'events create',
    usage: 'events create --summary <text> --start <date> [options]',
    description: 'Create an event',
    options: [
      ['--summary <text>', 'Title (required)'],
      ['--start <date>', 'Start (required): 2026-05-07 for all day, 2026-05-07T18:00 with --tz, or 2026-05-07T18:00:00+02:00'],
      ['--end <date>', 'End; the last day (inclusive) for all-day events. Default: 1 hour, or the same day'],
      ['--tz <zone>', 'IANA time zone, e.g. Europe/Belgrade; times are stored with TZID instead of UTC'],
      ['--description <text>', 'Description'],
      ['--location <text>', 'Location'],
      ['--attendees <emails>', 'Comma-separated attendee emails (sends invites)'],
      ['--repeat <rule>', 'daily, weekly, weekdays, monthly, yearly, or an RRULE such as FREQ=WEEKLY;COUNT=10'],
      ['--alarm <offsets>', 'Reminders before the start, comma-separated: 15m, 1h, 1d'],
      CALENDAR_OPTION,
      JSON_OPTION,
    ],
  },
  {
    name: 'events update',
    usage: 'events update <url> | --uid <uid> [options]',
    description: 'Change an existing event; only the given fields change',
    options: [
      ['--url <url>', 'Event object URL'],
      ['--uid <uid>', 'Event UID (instead of the URL)'],
      ['--summary <text>', 'New title'],
      ['--start <date>', 'New start (keeps the duration when --end is omitted)'],
      ['--end <date>', 'New end'],
      ['--tz <zone>', 'IANA time zone for --start/--end'],
      ['--description <text>', 'New description ("" removes it)'],
      ['--location <text>', 'New location ("" removes it)'],
      ['--attendees <emails>', 'Attendees to add (comma-separated)'],
      ['--remove-attendees <emails>', 'Attendees to remove (comma-separated)'],
      ['--repeat <rule>', 'New recurrence rule, or "none" to stop repeating'],
      CALENDAR_OPTION,
      JSON_OPTION,
    ],
  },
  {
    name: 'events delete',
    usage: 'events delete <url> | --uid <uid>',
    description: 'Delete an event by URL or UID',
    options: [['--url <url>', 'Event object URL'], ['--uid <uid>', 'Event UID'], CALENDAR_OPTION, JSON_OPTION],
  },
]

const versionLine = () => `icalendar/${packageVersion} ${process.platform}-${process.arch} node-${process.version}`

const table = (rows: [string, string][]) => {
  const width = Math.max(...rows.map(([left]) => left.length))
  return rows.map(([left, right]) => `  ${left.padEnd(width)}  ${right}`).join('\n')
}

export const renderHelp = (args: string[] = []): string => {
  const command = COMMAND_HELP.find((entry) => entry.name === args.slice(0, 2).join(' '))
  if (command) {
    return [
      `icalendar/${packageVersion}`,
      '',
      'Usage:',
      `  $ icalendar ${command.usage}`,
      '',
      command.description,
      '',
      'Options:',
      table([...command.options, ['-h, --help', 'Display this message']]),
    ].join('\n')
  }

  return [
    `icalendar/${packageVersion}`,
    '',
    'Usage:',
    '  $ icalendar <command> [options]',
    '',
    'Commands:',
    table(COMMAND_HELP.map((entry) => [entry.name, entry.description])),
    '',
    'For more info, run any command with the `--help` flag:',
    ...COMMAND_HELP.map((entry) => `  $ icalendar ${entry.name} --help`),
    '',
    'Configuration: CALDAV_SERVER_URL, CALDAV_USERNAME, CALDAV_PASSWORD (environment or .env).',
    '',
    'Options:',
    table([['-h, --help', 'Display this message'], ['-v, --version', 'Display version number']]),
  ].join('\n')
}

export type RunCliOptions = {
  /** Override the CalDAV gateway (tests, embedding). */
  gateway?: CalendarGatewayPort
  /** Override configuration instead of reading the environment. */
  config?: RuntimeConfig
}

/**
 * Run the CLI with the given arguments. Never calls `process.exit`; sets
 * `process.exitCode` to 1 on failure.
 */
export const runCli = async (args = process.argv.slice(2), options: RunCliOptions = {}): Promise<void> => {
  try {
    if (args.includes('--help') || args.includes('-h')) {
      console.log(renderHelp(args))
      return
    }
    if (args.includes('--version') || args.includes('-v')) {
      console.log(versionLine())
      return
    }

    const bareList = args.filter((arg) => arg !== '--json').length === 0
    if (!bareList && !resolveCommandName(args)) {
      const command = args.filter((arg) => !arg.startsWith('-')).slice(0, 2).join(' ') || args[0]
      throw new CliError('unknown_command', `Unknown command: ${command}. Run "icalendar --help" to see available commands.`)
    }

    const config = options.config ?? new EnvConfigReader().readRuntimeConfig()
    const gateway = options.gateway ?? new TsdavCalendarGateway(config)
    await runCommand({ gateway, config, args })
  } catch (error) {
    printError(args, error)
    process.exitCode = 1
  }
}
