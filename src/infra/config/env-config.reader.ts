import 'dotenv/config'
import { z } from 'zod'
import type { ConfigReaderPort, RuntimeConfig } from '../../app/ports/config-reader.port.js'
import { CliError } from '../../shared/errors/cli-error.js'

const dateOrDateTime = z.string().refine((value) => !Number.isNaN(new Date(value).getTime()), 'expected a date or date-time')

const envSchema = z.object({
  CALDAV_SERVER_URL: z.string({ error: 'is required' }).url({ error: 'must be a URL, e.g. https://caldav.icloud.com/' }),
  CALDAV_USERNAME: z.string({ error: 'is required' }).min(1, { error: 'is required' }),
  CALDAV_PASSWORD: z.string({ error: 'is required' }).min(1, { error: 'is required' }),
  CALDAV_CALENDAR_NAME: z.string().min(1).optional(),
  CALDAV_RANGE_START: dateOrDateTime.optional(),
  CALDAV_RANGE_END: dateOrDateTime.optional(),
  CALDAV_EXPAND_RECURRING: z.enum(['true', 'false'], { error: 'must be true or false' }).optional().transform((value) => value === 'true'),
  CALDAV_ORGANIZER_NAME: z.string().min(1).optional(),
})

export class EnvConfigReader implements ConfigReaderPort {
  constructor(private readonly env: NodeJS.ProcessEnv = process.env) {}

  readRuntimeConfig(): RuntimeConfig {
    const parsed = envSchema.safeParse(this.env)
    if (!parsed.success) {
      // Only variable names and rule messages are shown, never values.
      const problems = parsed.error.issues.map((issue) => `${issue.path.join('.')} ${issue.message}`)
      throw new CliError(
        'invalid_config',
        `CalDAV configuration is missing or invalid:\n  - ${problems.join('\n  - ')}\nSet these in the environment or in a .env file (see .env.example).`,
      )
    }
    const env = parsed.data

    return {
      serverUrl: env.CALDAV_SERVER_URL,
      username: env.CALDAV_USERNAME,
      password: env.CALDAV_PASSWORD,
      calendarName: env.CALDAV_CALENDAR_NAME,
      rangeStart: env.CALDAV_RANGE_START,
      rangeEnd: env.CALDAV_RANGE_END,
      expandRecurring: env.CALDAV_EXPAND_RECURRING,
      organizerName: env.CALDAV_ORGANIZER_NAME,
    }
  }
}
