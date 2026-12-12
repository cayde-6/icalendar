import { listEvents } from '../../use-cases/events/list-events.js'
import type { CalendarGatewayPort } from '../../ports/calendar-gateway.port.js'
import type { RuntimeConfig } from '../../ports/config-reader.port.js'
import { parseArgs } from '../args.js'

export const EVENTS_LIST_FLAGS = { values: ['--calendar', '--from', '--to'], booleans: ['--expand'] }

export const runEventsListCommand = async (gateway: CalendarGatewayPort, config: RuntimeConfig, args: string[] = []) => {
  const parsed = parseArgs(args, 2, EVENTS_LIST_FLAGS)
  return listEvents(gateway, {
    ...config,
    calendarName: parsed.values.get('--calendar') ?? config.calendarName,
    rangeStart: parsed.values.get('--from') ?? config.rangeStart,
    rangeEnd: parsed.values.get('--to') ?? config.rangeEnd,
    expandRecurring: parsed.booleans.has('--expand') || config.expandRecurring,
  })
}
