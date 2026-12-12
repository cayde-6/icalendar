import type { CalendarGatewayPort } from '../ports/calendar-gateway.port.js'
import type { RuntimeConfig } from '../ports/config-reader.port.js'
import { runCalendarsListCommand } from './calendars/list.command.js'
import { runEventsListCommand } from './events/list.command.js'
import { runEventsGetCommand } from './events/get.command.js'
import { runEventsCreateCommand } from './events/create.command.js'
import { runEventsUpdateCommand } from './events/update.command.js'
import { runEventsDeleteCommand } from './events/delete.command.js'
import {
  renderCalendarsText, renderEventDetailText, renderEventMutationText, renderEventsText,
} from '../../presentation/text/renderers.js'
import { renderJson } from '../../presentation/json/renderers.js'
import { CliError } from '../../shared/errors/cli-error.js'

export type RuntimeDeps = {
  gateway: CalendarGatewayPort
  config: RuntimeConfig
  args: string[]
}

type CommandHandler = {
  run: (gateway: CalendarGatewayPort, config: RuntimeConfig, args: string[]) => Promise<unknown>
  render: (value: any) => string
}

export const COMMANDS: Record<string, CommandHandler> = {
  'calendars list': { run: (gateway, _config, args) => runCalendarsListCommand(gateway, args), render: renderCalendarsText },
  'events list': { run: runEventsListCommand, render: renderEventsText },
  'events get': { run: runEventsGetCommand, render: renderEventDetailText },
  'events create': { run: runEventsCreateCommand, render: (value) => renderEventMutationText('create', value) },
  'events update': { run: runEventsUpdateCommand, render: (value) => renderEventMutationText('update', value) },
  'events delete': { run: runEventsDeleteCommand, render: (value) => renderEventMutationText('delete', value) },
}

/** The command key (`events list`) for the given argv, if it is a known command. */
export const resolveCommandName = (args: string[]): string | undefined => {
  const key = args.slice(0, 2).join(' ')
  return COMMANDS[key] ? key : undefined
}

const hasFlag = (args: string[], name: string): boolean => args.includes(name)

const print = (args: string[], value: unknown, renderText: (value: any) => string) => {
  if (hasFlag(args, '--json')) {
    console.log(renderJson(value))
    return
  }

  console.log(renderText(value))
}

export const printError = (args: string[], error: unknown) => {
  if (hasFlag(args, '--json')) {
    const normalized = error instanceof CliError
      ? { ok: false, error: { code: error.code, message: error.message } }
      : { ok: false, error: { message: (error as Error).message } }

    console.error(renderJson(normalized))
    return
  }

  console.error(error instanceof CliError ? `Error: ${error.message}` : (error as Error).message)
}

export const runCommand = async ({ gateway, config, args }: RuntimeDeps): Promise<boolean> => {
  // A bare `icalendar` (optionally with --json) lists events.
  const effectiveArgs = args.filter((arg) => arg !== '--json').length === 0 ? ['events', 'list', ...args] : args
  const name = resolveCommandName(effectiveArgs)
  if (!name) return false

  const handler = COMMANDS[name]
  const result = await handler.run(gateway, config, effectiveArgs)
  print(args, result, handler.render)
  return true
}
