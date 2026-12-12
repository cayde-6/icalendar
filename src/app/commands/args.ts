import { CliError } from '../../shared/errors/cli-error.js'

export type FlagSpec = {
  /** Flags that take a value, e.g. `--summary`. */
  values?: string[]
  /** Flags without a value, e.g. `--expand`. */
  booleans?: string[]
  /** How many positional arguments are accepted after the command words. */
  positionals?: number
}

export type ParsedArgs = {
  values: Map<string, string>
  booleans: Set<string>
  positionals: string[]
}

const GLOBAL_BOOLEANS = ['--json']

/**
 * Parse the arguments after the command words (`events create …`).
 * Supports `--flag value` and `--flag=value`; rejects unknown flags.
 */
export const parseArgs = (args: string[], commandWords: number, spec: FlagSpec): ParsedArgs => {
  const values = new Map<string, string>()
  const booleans = new Set<string>()
  const positionals: string[] = []
  const valueFlags = new Set(spec.values ?? [])
  const booleanFlags = new Set([...(spec.booleans ?? []), ...GLOBAL_BOOLEANS])
  const command = args.slice(0, commandWords).join(' ')

  for (let index = commandWords; index < args.length; index += 1) {
    const arg = args[index]

    if (arg === '--') {
      positionals.push(...args.slice(index + 1))
      break
    }

    if (!arg.startsWith('--')) {
      positionals.push(arg)
      continue
    }

    const eq = arg.indexOf('=')
    const name = eq === -1 ? arg : arg.slice(0, eq)

    if (booleanFlags.has(name)) {
      if (eq !== -1) throw new CliError('invalid_flag', `${name} does not take a value`)
      booleans.add(name)
      continue
    }

    if (!valueFlags.has(name)) {
      throw new CliError('unknown_flag', `Unknown option for "${command}": ${name}. Run "icalendar ${command} --help" for usage.`)
    }

    const value = eq === -1 ? args[index + 1] : arg.slice(eq + 1)
    if (value === undefined || (eq === -1 && value.startsWith('--') && value.length > 2)) {
      throw new CliError('missing_value', `${name} needs a value`)
    }
    if (eq === -1) index += 1
    values.set(name, value)
  }

  const maxPositionals = spec.positionals ?? 0
  if (positionals.length > maxPositionals) {
    throw new CliError('unexpected_argument', `Unexpected argument for "${command}": ${positionals[maxPositionals]}`)
  }

  return { values, booleans, positionals }
}

/** Split a comma-separated list, dropping blanks. */
export const parseList = (value?: string): string[] | undefined => {
  if (value === undefined) return undefined
  const items = value.split(',').map((entry) => entry.trim()).filter(Boolean)
  return items.length ? items : undefined
}

const EMAIL = /^[^\s@,;:<>"]+@[^\s@,;:<>"]+$/

export const parseEmails = (value: string | undefined, flag: string): string[] | undefined => {
  const emails = parseList(value)
  for (const email of emails ?? []) {
    if (!EMAIL.test(email)) throw new CliError('invalid_email', `${flag}: not an email address: ${email}`)
  }
  return emails
}
