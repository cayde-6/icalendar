import type { Calendar } from '../../../domain/calendars/calendar.js'
import type { CalendarEvent } from '../../../domain/events/calendar-event.js'
import { CliError } from '../../../shared/errors/cli-error.js'
import type { CalendarGatewayPort } from '../../ports/calendar-gateway.port.js'
import type { RuntimeConfig } from '../../ports/config-reader.port.js'
import { resolveCalendar } from './helpers.js'

export type EventRef = { url?: string, uid?: string }

export type GetEventResult = {
  ok: boolean
  calendarName: string
  event: CalendarEvent
}

export const findEvent = async (
  gateway: CalendarGatewayPort,
  calendar: Calendar,
  ref: EventRef,
): Promise<CalendarEvent> => {
  const event = await gateway.getEvent({ calendar, url: ref.url, uid: ref.uid })
  if (!event) {
    throw new CliError('event_not_found', `Event not found: ${ref.url ?? `UID ${ref.uid}`} in calendar "${calendar.displayName}"`)
  }
  return event
}

export const getEvent = async (gateway: CalendarGatewayPort, config: RuntimeConfig, ref: EventRef): Promise<GetEventResult> => {
  const calendar = await resolveCalendar(await gateway.listCalendars(), config.calendarName)
  const event = await findEvent(gateway, calendar, ref)
  return { ok: true, calendarName: calendar.displayName, event }
}

/** Resolve an event reference to its object URL (looking it up by UID if needed). */
export const resolveEventUrl = async (gateway: CalendarGatewayPort, calendar: Calendar, ref: EventRef): Promise<string> => {
  if (ref.url) return ref.url
  return (await findEvent(gateway, calendar, ref)).url
}
