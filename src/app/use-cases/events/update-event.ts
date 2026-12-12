import type { EventMutationResult, EventUpdate } from '../../../domain/events/event-draft.js'
import type { CalendarGatewayPort } from '../../ports/calendar-gateway.port.js'
import type { RuntimeConfig } from '../../ports/config-reader.port.js'
import { resolveEventUrl } from './get-event.js'
import { resolveCalendar } from './helpers.js'

export type EventUpdateInput = Omit<EventUpdate, 'url'> & { url?: string, uid?: string }

export const updateEvent = async (gateway: CalendarGatewayPort, config: RuntimeConfig, input: EventUpdateInput): Promise<EventMutationResult> => {
  const calendars = await gateway.listCalendars()
  const calendar = await resolveCalendar(calendars, config.calendarName)
  const { uid, ...rest } = input
  const url = await resolveEventUrl(gateway, calendar, { url: input.url, uid })
  return gateway.updateEvent({ calendar, update: { ...rest, url } })
}
