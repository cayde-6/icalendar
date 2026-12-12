import type { CalendarGatewayPort } from '../../ports/calendar-gateway.port.js'
import type { RuntimeConfig } from '../../ports/config-reader.port.js'
import { deleteEvent } from '../../use-cases/events/delete-event.js'
import { parseArgs } from '../args.js'
import { readEventRef } from './get.command.js'

export const EVENTS_DELETE_FLAGS = { values: ['--url', '--uid', '--calendar'], positionals: 1 }

export const runEventsDeleteCommand = async (gateway: CalendarGatewayPort, config: RuntimeConfig, args: string[]) => {
  const parsed = parseArgs(args, 2, EVENTS_DELETE_FLAGS)
  const calendarName = parsed.values.get('--calendar') ?? config.calendarName
  return deleteEvent(gateway, { ...config, calendarName }, readEventRef(parsed, 'events delete'))
}
