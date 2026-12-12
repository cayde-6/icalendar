import type { DAVCalendarObject } from 'tsdav'

import type {
  CalendarGatewayPort, CreateEventInput, DeleteEventInput, GetEventInput, ListEventsInput, UpdateEventInput,
} from '../../app/ports/calendar-gateway.port.js'
import type { RuntimeConfig } from '../../app/ports/config-reader.port.js'
import type { Calendar } from '../../domain/calendars/calendar.js'
import type { CalendarEvent } from '../../domain/events/calendar-event.js'
import type { EventMutationResult } from '../../domain/events/event-draft.js'
import { parseCalendarEvent, parseCalendarEvents } from '../parsing/ics-parser.js'
import { calendarDisplayName, toCalendar } from './calendar-mapper.js'
import { createCaldavClient, type CaldavClient } from './client.js'
import { EventObjectService } from './event-object.service.js'

const hasEvent = (object: DAVCalendarObject) => typeof object.data === 'string' && /BEGIN:VEVENT/i.test(object.data)

export class TsdavCalendarGateway implements CalendarGatewayPort {
  private clientPromise?: Promise<CaldavClient>

  /**
   * @param clientFactory builds the tsdav client; override it to test or to
   *   customise the connection.
   */
  constructor(
    private readonly config: RuntimeConfig,
    private readonly clientFactory: (config: RuntimeConfig) => Promise<CaldavClient> = createCaldavClient,
  ) {}

  // Connect lazily so constructing the gateway never triggers network access.
  private client(): Promise<CaldavClient> {
    this.clientPromise ??= this.clientFactory(this.config)
    return this.clientPromise
  }

  private async service(): Promise<EventObjectService> {
    return new EventObjectService(await this.client(), {
      organizerEmail: this.config.username,
      organizerCommonName: this.config.organizerName,
    })
  }

  private async davCalendar(calendar: Calendar) {
    const client = await this.client()
    const calendars = await client.fetchCalendars()
    return calendars.find((entry) => entry.url === calendar.url)
  }

  async listCalendars(): Promise<Calendar[]> {
    const client = await this.client()
    const calendars = await client.fetchCalendars()
    return calendars.map(toCalendar)
  }

  async listEvents(input: ListEventsInput): Promise<CalendarEvent[]> {
    const client = await this.client()
    const calendar = await this.davCalendar(input.calendar)
    if (!calendar) return []

    const objects = await client.fetchCalendarObjects({
      calendar,
      timeRange: input.timeRange,
      expand: input.expandRecurring,
    })

    return objects.filter(hasEvent).flatMap((object: DAVCalendarObject) => (
      input.expandRecurring ? parseCalendarEvents(object.data, object.url) : [parseCalendarEvent(object.data, object.url)]
    ))
  }

  async getEvent(input: GetEventInput): Promise<CalendarEvent | undefined> {
    if (input.url) {
      const object = await (await this.service()).fetch(input.calendar, input.url)
      return object ? parseCalendarEvent(object.data, object.url || input.url) : undefined
    }

    const client = await this.client()
    const calendar = await this.davCalendar(input.calendar)
    if (!calendar || !input.uid) return undefined
    const objects = await client.fetchCalendarObjects({ calendar })
    for (const object of objects.filter(hasEvent)) {
      const event = parseCalendarEvent(object.data, object.url)
      if (event.uid === input.uid) return event
    }
    return undefined
  }

  async createEvent(input: CreateEventInput): Promise<EventMutationResult> {
    const url = await (await this.service()).create(input.calendar, input.draft)
    return { ok: true, calendarName: calendarDisplayName(input.calendar), url }
  }

  async updateEvent(input: UpdateEventInput): Promise<EventMutationResult> {
    await (await this.service()).update(input.calendar, input.update)
    return { ok: true, calendarName: calendarDisplayName(input.calendar), url: input.update.url }
  }

  async deleteEvent(input: DeleteEventInput): Promise<EventMutationResult> {
    await (await this.service()).delete(input.url)
    return { ok: true, calendarName: calendarDisplayName(input.calendar), url: input.url }
  }
}
