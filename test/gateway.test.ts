import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import type { AddressInfo } from 'node:net'

import { createCaldavClient, type CaldavClient } from '../src/infra/caldav/client.js'
import { TsdavCalendarGateway } from '../src/infra/caldav/tsdav-calendar.gateway.js'
import type { RuntimeConfig } from '../src/app/ports/config-reader.port.js'
import { CliError } from '../src/shared/errors/cli-error.js'

const config: RuntimeConfig = { serverUrl: 'https://caldav.example.com/', username: 'organizer@example.test', password: 'p', organizerName: 'Bot' }
const davCalendar = { url: 'https://caldav.example.com/cal/', displayName: 'Personal' }
const vevent = (uid: string, extra: string[] = []) => [
  'BEGIN:VCALENDAR', 'BEGIN:VEVENT', `UID:${uid}`, 'DTSTART:20261212T100000Z', `SUMMARY:Event ${uid}`, ...extra, 'END:VEVENT',
  ...(extra.length ? ['BEGIN:VEVENT', `UID:${uid}`, 'RECURRENCE-ID:20261219T100000Z', 'DTSTART:20261219T110000Z', 'SUMMARY:Moved', 'END:VEVENT'] : []),
  'END:VCALENDAR',
].join('\r\n')

const fakeClient = () => {
  const calls: Record<string, any[]> = { fetchCalendarObjects: [], createCalendarObject: [], updateCalendarObject: [], deleteCalendarObject: [] }
  const client: CaldavClient = {
    async fetchCalendars() { return [davCalendar, { url: 'https://caldav.example.com/other/', displayName: undefined }] },
    async fetchCalendarObjects(params: any) {
      calls.fetchCalendarObjects.push(params)
      if (params.objectUrls) {
        return params.objectUrls[0].endsWith('a.ics') ? [{ url: params.objectUrls[0], data: vevent('a') }] : []
      }
      return [
        { url: 'https://caldav.example.com/cal/a.ics', data: vevent('a') },
        { url: 'https://caldav.example.com/cal/b.ics', data: vevent('b', ['RRULE:FREQ=WEEKLY']) },
        { url: 'https://caldav.example.com/cal/todo.ics', data: 'BEGIN:VCALENDAR\r\nBEGIN:VTODO\r\nEND:VTODO\r\nEND:VCALENDAR' },
      ]
    },
    async createCalendarObject(params: any) { calls.createCalendarObject.push(params); return { ok: true, status: 201 } },
    async updateCalendarObject(params: any) { calls.updateCalendarObject.push(params); return { ok: true, status: 204 } },
    async deleteCalendarObject(params: any) { calls.deleteCalendarObject.push(params); return { ok: true, status: 204 } },
  } as unknown as CaldavClient
  return { client, calls }
}

test('TsdavCalendarGateway connects lazily and maps calendars', async () => {
  let connections = 0
  const { client } = fakeClient()
  const gateway = new TsdavCalendarGateway(config, async () => { connections += 1; return client })
  assert.equal(connections, 0)
  const calendars = await gateway.listCalendars()
  assert.deepEqual(calendars.map((calendar) => calendar.displayName), ['Personal', 'Untitled'])
  await gateway.listCalendars()
  assert.equal(connections, 1)
})

test('TsdavCalendarGateway lists events, skipping non-events and expanding on request', async () => {
  const { client, calls } = fakeClient()
  const gateway = new TsdavCalendarGateway(config, async () => client)
  const calendar = { id: davCalendar.url, displayName: 'Personal', url: davCalendar.url }

  const masters = await gateway.listEvents({ calendar, timeRange: { start: '2026-12-01T00:00:00Z', end: '2026-12-31T00:00:00Z' } })
  assert.deepEqual(masters.map((event) => event.uid), ['a', 'b'])
  assert.deepEqual(calls.fetchCalendarObjects[0].timeRange, { start: '2026-12-01T00:00:00Z', end: '2026-12-31T00:00:00Z' })

  const expanded = await gateway.listEvents({ calendar, expandRecurring: true })
  assert.deepEqual(expanded.map((event) => event.summary), ['Event a', 'Event b', 'Moved'])

  assert.deepEqual(await gateway.listEvents({ calendar: { ...calendar, url: 'https://caldav.example.com/gone/' } }), [])
})

test('TsdavCalendarGateway gets events by URL or UID', async () => {
  const { client } = fakeClient()
  const gateway = new TsdavCalendarGateway(config, async () => client)
  const calendar = { id: davCalendar.url, displayName: 'Personal', url: davCalendar.url }

  assert.equal((await gateway.getEvent({ calendar, url: 'https://caldav.example.com/cal/a.ics' }))?.uid, 'a')
  assert.equal(await gateway.getEvent({ calendar, url: 'https://caldav.example.com/cal/missing.ics' }), undefined)
  assert.equal((await gateway.getEvent({ calendar, uid: 'b' }))?.url, 'https://caldav.example.com/cal/b.ics')
  assert.equal(await gateway.getEvent({ calendar, uid: 'zzz' }), undefined)
  assert.equal(await gateway.getEvent({ calendar }), undefined)
  assert.equal(await gateway.getEvent({ calendar: { ...calendar, url: 'https://caldav.example.com/gone/' }, uid: 'a' }), undefined)
})

test('TsdavCalendarGateway creates, updates and deletes through the client', async () => {
  const { client, calls } = fakeClient()
  const gateway = new TsdavCalendarGateway(config, async () => client)
  const calendar = { id: davCalendar.url, displayName: 'Personal', url: davCalendar.url }

  const created = await gateway.createEvent({ calendar, draft: { summary: 'New', start: '2026-12-12' } })
  assert.equal(created.calendarName, 'Personal')
  assert.match(created.url, /^https:\/\/caldav\.example\.com\/cal\/[0-9a-f-]+\.ics$/)
  assert.match(calls.createCalendarObject[0].iCalString, /ORGANIZER;CN=Bot:mailto:organizer@example\.test/)

  const updated = await gateway.updateEvent({ calendar, update: { url: 'https://caldav.example.com/cal/a.ics', summary: 'Renamed' } })
  assert.equal(updated.url, 'https://caldav.example.com/cal/a.ics')
  assert.match(calls.updateCalendarObject[0].calendarObject.data, /SUMMARY:Renamed/)

  const deleted = await gateway.deleteEvent({ calendar, url: 'https://caldav.example.com/cal/a.ics' })
  assert.equal(deleted.ok, true)
  assert.equal(calls.deleteCalendarObject[0].calendarObject.url, 'https://caldav.example.com/cal/a.ics')
})

test('createCaldavClient reports unreachable servers and rejected credentials', async () => {
  const server = http.createServer((_req, res) => {
    res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="test"' })
    res.end()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo

  try {
    await assert.rejects(
      createCaldavClient({ ...config, serverUrl: `http://127.0.0.1:${port}/` }),
      (error: unknown) => error instanceof CliError
        && error.code === 'caldav_connect_failed'
        && error.message.includes(`127.0.0.1:${port}`)
        && !error.message.includes(config.password + '@'),
    )
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }

  await assert.rejects(
    createCaldavClient({ ...config, serverUrl: `http://127.0.0.1:${port}/` }),
    (error: unknown) => error instanceof CliError && /ECONNREFUSED|fetch failed/.test(error.message),
  )
  await assert.rejects(
    createCaldavClient({ ...config, serverUrl: 'not a url' }),
    (error: unknown) => error instanceof CliError && error.message.includes('not a url'),
  )
})
