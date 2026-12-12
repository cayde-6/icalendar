import { CliError } from '../../../shared/errors/cli-error.js'
import { hasEventChanges } from '../../../domain/events/event-draft.js'
import type { CalendarGatewayPort } from '../../ports/calendar-gateway.port.js'
import type { RuntimeConfig } from '../../ports/config-reader.port.js'
import { updateEvent } from '../../use-cases/events/update-event.js'
import { parseArgs, parseEmails } from '../args.js'
import { readEventRef } from './get.command.js'

export const EVENTS_UPDATE_FLAGS = {
  values: [
    '--url', '--uid', '--calendar', '--summary', '--start', '--end', '--tz',
    '--description', '--location', '--attendees', '--remove-attendees', '--repeat',
  ],
  positionals: 1,
}

export const runEventsUpdateCommand = async (gateway: CalendarGatewayPort, config: RuntimeConfig, args: string[]) => {
  const parsed = parseArgs(args, 2, EVENTS_UPDATE_FLAGS)
  const { values } = parsed
  const ref = readEventRef(parsed, 'events update')
  const repeat = values.get('--repeat')

  const update = {
    ...ref,
    summary: values.get('--summary'),
    start: values.get('--start'),
    end: values.get('--end'),
    timeZone: values.get('--tz'),
    description: values.get('--description'),
    location: values.get('--location'),
    attendees: parseEmails(values.get('--attendees'), '--attendees')?.map((email) => ({ email })),
    removeAttendees: parseEmails(values.get('--remove-attendees'), '--remove-attendees'),
    recurrence: repeat === undefined ? undefined : (['none', ''].includes(repeat.toLowerCase()) ? null : repeat),
  }

  if (!hasEventChanges(update)) {
    throw new CliError('missing_flags', 'events update: nothing to change. Pass at least one of --summary, --start, --end, --description, --location, --attendees, --remove-attendees, --repeat')
  }
  if (update.summary === '') throw new CliError('invalid_flag', '--summary cannot be empty')

  const calendarName = values.get('--calendar') ?? config.calendarName
  return updateEvent(gateway, { ...config, calendarName }, update)
}
