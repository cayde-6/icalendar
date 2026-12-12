import { listCalendars } from '../../use-cases/calendars/list-calendars.js'
import type { CalendarGatewayPort } from '../../ports/calendar-gateway.port.js'
import { parseArgs } from '../args.js'

export const runCalendarsListCommand = async (gateway: CalendarGatewayPort, args: string[] = []) => {
  parseArgs(args, 2, {})
  return listCalendars(gateway)
}
