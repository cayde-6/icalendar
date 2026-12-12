import { CliError } from '../../../shared/errors/cli-error.js'
import type { CalendarGatewayPort } from '../../ports/calendar-gateway.port.js'
import type { RuntimeConfig } from '../../ports/config-reader.port.js'
import { createEvent } from '../../use-cases/events/create-event.js'
import { parseArgs, parseEmails, parseList } from '../args.js'

export const EVENTS_CREATE_FLAGS = {
  values: [
    '--summary', '--start', '--end', '--tz', '--description', '--location',
    '--attendees', '--repeat', '--alarm', '--calendar',
  ],
}

export const runEventsCreateCommand = async (gateway: CalendarGatewayPort, config: RuntimeConfig, args: string[]) => {
  const { values } = parseArgs(args, 2, EVENTS_CREATE_FLAGS)
  const summary = values.get('--summary')
  const start = values.get('--start')

  if (!summary || !start) {
    throw new CliError('missing_flags', 'events create requires --summary and --start')
  }

  const attendees = parseEmails(values.get('--attendees'), '--attendees')?.map((email) => ({ email }))
  const calendarName = values.get('--calendar') ?? config.calendarName

  return createEvent(gateway, { ...config, calendarName }, {
    summary,
    start,
    end: values.get('--end'),
    timeZone: values.get('--tz'),
    description: values.get('--description') || undefined,
    location: values.get('--location') || undefined,
    attendees,
    recurrence: values.get('--repeat') || undefined,
    alarms: parseList(values.get('--alarm')),
  })
}
