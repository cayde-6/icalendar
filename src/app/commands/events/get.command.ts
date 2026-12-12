import { CliError } from '../../../shared/errors/cli-error.js'
import type { CalendarGatewayPort } from '../../ports/calendar-gateway.port.js'
import type { RuntimeConfig } from '../../ports/config-reader.port.js'
import { getEvent } from '../../use-cases/events/get-event.js'
import { parseArgs, type ParsedArgs } from '../args.js'

export const EVENTS_GET_FLAGS = { values: ['--url', '--uid', '--calendar'], positionals: 1 }

/** Event reference from `<url>`, `--url <url>` or `--uid <uid>`. */
export const readEventRef = (parsed: ParsedArgs, command: string) => {
  const url = parsed.values.get('--url') ?? parsed.positionals[0]
  const uid = parsed.values.get('--uid')
  if (!url && !uid) {
    throw new CliError('missing_flags', `${command} requires an event URL (positional or --url) or --uid`)
  }
  if (url && uid) throw new CliError('invalid_flag', `${command}: use either an event URL or --uid, not both`)
  return { url, uid }
}

export const runEventsGetCommand = async (gateway: CalendarGatewayPort, config: RuntimeConfig, args: string[]) => {
  const parsed = parseArgs(args, 2, EVENTS_GET_FLAGS)
  const calendarName = parsed.values.get('--calendar') ?? config.calendarName
  return getEvent(gateway, { ...config, calendarName }, readEventRef(parsed, 'events get'))
}
