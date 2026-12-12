import crypto from 'node:crypto'

import type { DAVCalendar, DAVCalendarObject } from 'tsdav'

import type { Calendar } from '../../domain/calendars/calendar.js'
import type { EventDraft, EventUpdate } from '../../domain/events/event-draft.js'
import { buildEventIcs } from '../../domain/events/ics.js'
import { CliError } from '../../shared/errors/cli-error.js'
import { patchExistingEventIcs } from './event-patch.js'

export { patchExistingEventIcs } from './event-patch.js'

export type CalendarObjectClient = {
  createCalendarObject(params: { calendar: DAVCalendar, filename: string, iCalString: string }): Promise<unknown>
  fetchCalendarObjects(params: { calendar: DAVCalendar, objectUrls?: string[], useMultiGet?: boolean }): Promise<DAVCalendarObject[]>
  updateCalendarObject(params: { calendarObject: DAVCalendarObject, headers?: Record<string, string> }): Promise<unknown>
  deleteCalendarObject(params: { calendarObject: DAVCalendarObject }): Promise<unknown>
}

export type EventObjectServiceOptions = {
  organizerEmail: string
  organizerCommonName?: string
}

const ensureOk = async (response: unknown, action: string): Promise<void> => {
  if (!response || typeof response !== 'object' || !('ok' in response)) return
  const res = response as { ok: boolean, status?: number, statusText?: string }
  if (res.ok) return
  if (res.status === 412) {
    throw new CliError('conflict', `Could not ${action} the event: it was changed on the server in the meantime. Fetch it again and retry.`)
  }
  if (res.status === 404) throw new CliError('event_not_found', `Could not ${action} the event: not found on the server`)
  throw new CliError('caldav_error', `Could not ${action} the event: server answered ${res.status ?? ''} ${res.statusText ?? ''}`.trim())
}

export class EventObjectService {
  constructor(
    private readonly client: CalendarObjectClient,
    private readonly options: EventObjectServiceOptions,
  ) {}

  async create(calendar: Calendar, draft: EventDraft): Promise<string> {
    const uid = crypto.randomUUID()
    const filename = `${uid}.ics`
    const objectUrl = new URL(filename, calendar.url.endsWith('/') ? calendar.url : `${calendar.url}/`).toString()
    const iCalString = buildEventIcs(draft, uid, this.options.organizerEmail, this.options.organizerCommonName)

    await ensureOk(await this.client.createCalendarObject({
      calendar: { url: calendar.url } as DAVCalendar,
      filename,
      iCalString,
    }), 'create')

    return objectUrl
  }

  async fetch(calendar: Calendar, url: string): Promise<DAVCalendarObject | undefined> {
    let objects: DAVCalendarObject[]
    try {
      objects = await this.client.fetchCalendarObjects({
        calendar: { url: calendar.url } as DAVCalendar,
        objectUrls: [url],
        useMultiGet: true,
      })
    } catch (error) {
      // Some servers answer a multiget for an unknown object with 404.
      if (/\b404\b/.test(String((error as Error)?.message))) return undefined
      throw error
    }
    return objects.find((object) => typeof object?.data === 'string' && object.data.includes('BEGIN:'))
  }

  async update(calendar: Calendar, update: EventUpdate): Promise<void> {
    const existingObject = await this.fetch(calendar, update.url)
    if (!existingObject) {
      throw new CliError('event_not_found', `Event not found: ${update.url}`)
    }

    const iCalString = patchExistingEventIcs(existingObject.data as string, update)

    // No If-Match: some providers (iCloud) hand out ETags from REPORT responses
    // that they then reject on PUT, so the write is unconditional.
    await ensureOk(await this.client.updateCalendarObject({
      calendarObject: { url: update.url, data: iCalString } as DAVCalendarObject,
    }), 'update')
  }

  async delete(url: string): Promise<void> {
    await ensureOk(await this.client.deleteCalendarObject({ calendarObject: { url } as DAVCalendarObject }), 'delete')
  }
}
