import tsdav from 'tsdav'

import type { RuntimeConfig } from '../../app/ports/config-reader.port.js'
import { CliError } from '../../shared/errors/cli-error.js'
import type { CalendarObjectClient } from './event-object.service.js'

const { createDAVClient } = tsdav as unknown as { createDAVClient: typeof tsdav.createDAVClient }

export type CaldavClient = CalendarObjectClient & {
  fetchCalendars(): Promise<any[]>
  fetchCalendarObjects(params: { calendar: any, timeRange?: unknown, expand?: boolean, objectUrls?: string[], useMultiGet?: boolean }): Promise<any[]>
}

export const describeError = (error: unknown): string => {
  const err = error as Error & { cause?: { code?: string, message?: string } }
  const cause = err?.cause?.code ?? err?.cause?.message
  return cause ? `${err.message} (${cause})` : String(err?.message ?? error)
}

export const createCaldavClient = async (config: RuntimeConfig): Promise<CaldavClient> => {
  const host = (() => {
    try { return new URL(config.serverUrl).host } catch { return config.serverUrl }
  })()

  try {
    const client = await createDAVClient({
      serverUrl: config.serverUrl,
      credentials: {
        username: config.username,
        password: config.password,
      },
      authMethod: 'Basic',
      defaultAccountType: 'caldav',
    })
    return client as unknown as CaldavClient
  } catch (error) {
    const message = describeError(error)
    const hint = /invalid credentials|401|unauthor/i.test(message)
      ? ' Check CALDAV_USERNAME/CALDAV_PASSWORD (iCloud needs an app-specific password).'
      : ''
    throw new CliError('caldav_connect_failed', `Could not connect to CalDAV server ${host}: ${message}.${hint}`)
  }
}
