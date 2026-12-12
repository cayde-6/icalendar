import type { EventMutationResult } from '../../../domain/events/event-draft.js'
import type { CalendarGatewayPort } from '../../ports/calendar-gateway.port.js'
import type { RuntimeConfig } from '../../ports/config-reader.port.js'
import { resolveEventUrl, type EventRef } from './get-event.js'
import { resolveCalendar } from './helpers.js'

export const deleteEvent = async (gateway: CalendarGatewayPort, config: RuntimeConfig, ref: string | EventRef): Promise<EventMutationResult> => {
  const calendars = await gateway.listCalendars()
  const calendar = await resolveCalendar(calendars, config.calendarName)
  const url = await resolveEventUrl(gateway, calendar, typeof ref === 'string' ? { url: ref } : ref)
  return gateway.deleteEvent({ calendar, url })
}
