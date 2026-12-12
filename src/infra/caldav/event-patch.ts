import { renderAttendee, utcNowStamp } from '../../domain/events/ics.js'
import type { EventUpdate } from '../../domain/events/event-draft.js'
export { hasEventChanges } from '../../domain/events/event-draft.js'
import { resolveEventTimes } from '../../domain/events/event-times.js'
import { escapeText, parseContentLine, propertyName, serializeLines, unfoldLines } from '../../domain/ics/content-line.js'
import {
  DAY_MS, fromContentLine, naiveMillis, parseDateInput, renderDateProperty, shiftDateTime, type IcsDateTime,
} from '../../domain/ics/datetime.js'
import { parseRecurrenceRule } from '../../domain/ics/rules.js'
import { buildVTimezone } from '../../domain/ics/vtimezone.js'
import { CliError } from '../../shared/errors/cli-error.js'

type Range = { begin: number, end: number }

/** Every top-level VEVENT block of the calendar object, as [BEGIN, END] line indexes. */
const findEventRanges = (lines: string[]): Range[] => {
  const ranges: Range[] = []
  let depth = 0
  let begin = -1

  lines.forEach((line, index) => {
    const name = propertyName(line)
    if (name === 'BEGIN') {
      depth += 1
      if (depth <= 2 && line.slice(6).trim().toUpperCase() === 'VEVENT') begin = index
    } else if (name === 'END') {
      if (begin >= 0 && line.slice(4).trim().toUpperCase() === 'VEVENT') {
        ranges.push({ begin, end: index })
        begin = -1
      }
      depth -= 1
    }
  })

  return ranges
}

/** Indexes of the VEVENT's own properties, skipping nested components such as VALARM. */
const topLevelIndexes = (lines: string[], range: Range): number[] => {
  const indexes: number[] = []
  let depth = 0
  for (let index = range.begin + 1; index < range.end; index += 1) {
    const name = propertyName(lines[index])
    if (name === 'BEGIN') depth += 1
    else if (name === 'END') depth -= 1
    else if (depth === 0) indexes.push(index)
  }
  return indexes
}

class EventEditor {
  constructor(private lines: string[], private range: Range) {}

  get result() { return this.lines }

  private indexes = () => topLevelIndexes(this.lines, this.range)

  find(name: string): number {
    return this.indexes().find((index) => propertyName(this.lines[index]) === name) ?? -1
  }

  get(name: string) {
    const index = this.find(name)
    return index >= 0 ? parseContentLine(this.lines[index]) : undefined
  }

  /** Index where a new property belongs: after the last property, before nested components. */
  private insertionPoint(): number {
    const indexes = this.indexes()
    return indexes.length ? indexes[indexes.length - 1] + 1 : this.range.begin + 1
  }

  private insertAt(index: number, line: string) {
    this.lines.splice(index, 0, line)
    this.range = { ...this.range, end: this.range.end + 1 }
  }

  private removeAt(index: number) {
    this.lines.splice(index, 1)
    this.range = { ...this.range, end: this.range.end - 1 }
  }

  /** Replace a property (all occurrences collapse to one), insert it, or remove it with `null`. */
  set(name: string, line: string | null) {
    const matches = this.indexes().filter((index) => propertyName(this.lines[index]) === name)
    if (line === null) {
      for (const index of matches.reverse()) this.removeAt(index)
      return
    }
    if (matches.length === 0) {
      this.insertAt(this.insertionPoint(), line)
      return
    }
    this.lines[matches[0]] = line
    for (const index of matches.slice(1).reverse()) this.removeAt(index)
  }

  attendeeEmails(): string[] {
    return this.indexes()
      .filter((index) => propertyName(this.lines[index]) === 'ATTENDEE')
      .map((index) => attendeeEmail(this.lines[index]))
      .filter((email): email is string => Boolean(email))
  }

  addAttendee(line: string) {
    const indexes = this.indexes()
    const lastAttendee = indexes.filter((index) => propertyName(this.lines[index]) === 'ATTENDEE').pop()
    const organizer = indexes.find((index) => propertyName(this.lines[index]) === 'ORGANIZER')
    const anchor = lastAttendee ?? organizer
    this.insertAt(anchor !== undefined ? anchor + 1 : this.insertionPoint(), line)
  }

  removeAttendee(email: string) {
    const matches = this.indexes().filter((index) => (
      propertyName(this.lines[index]) === 'ATTENDEE' && attendeeEmail(this.lines[index]) === email
    ))
    for (const index of matches.reverse()) this.removeAt(index)
  }
}

const attendeeEmail = (line: string): string | undefined => {
  const match = line.match(/(?:mailto:|EMAIL=)([^;:\s"]+)/i)
  return match?.[1]?.toLowerCase()
}

const sameKind = (a: IcsDateTime, b: IcsDateTime) => a.kind === b.kind && (a.kind !== 'zoned' || (b.kind === 'zoned' && a.tzid === b.tzid))

const resolveUpdatedTimes = (editor: EventEditor, update: EventUpdate): { start?: IcsDateTime, end?: IcsDateTime } => {
  const oldStartLine = editor.get('DTSTART')
  const oldEndLine = editor.get('DTEND')
  const oldStart = oldStartLine ? fromContentLine(oldStartLine) : undefined
  const oldEnd = oldEndLine ? fromContentLine(oldEndLine) : undefined

  if (update.start !== undefined && update.end !== undefined) {
    return resolveEventTimes(update.start, update.end, update.timeZone)
  }

  if (update.start !== undefined) {
    const start = parseDateInput(update.start, update.timeZone)
    // Keep the event's duration when only the start moves.
    if (oldStart && oldEnd && sameKind(oldStart, oldEnd) && sameKind(oldStart, start)) {
      return { start, end: shiftDateTime(start, naiveMillis(oldEnd) - naiveMillis(oldStart)) }
    }
    if (oldEndLine === undefined && editor.get('DURATION')) return { start }
    return resolveEventTimes(update.start, undefined, update.timeZone)
  }

  if (update.end !== undefined) {
    const kindHint = oldStart?.kind === 'zoned' ? oldStart.tzid : update.timeZone
    let end = parseDateInput(update.end, kindHint)
    if (end.kind === 'date') end = shiftDateTime(end, DAY_MS)
    if (oldStart && sameKind(oldStart, end) && naiveMillis(end) <= naiveMillis(oldStart)) {
      throw new CliError('invalid_time_range', 'Event end must be after its start')
    }
    return { end }
  }

  return {}
}

const ensureVTimezone = (lines: string[], dt: IcsDateTime | undefined): string[] => {
  if (dt?.kind !== 'zoned') return lines
  const exists = lines.some((line) => propertyName(line) === 'TZID' && parseContentLine(line).value.trim() === dt.tzid)
  if (exists) return lines
  const firstEvent = lines.findIndex((line) => line.toUpperCase() === 'BEGIN:VEVENT')
  lines.splice(firstEvent >= 0 ? firstEvent : lines.length - 1, 0, ...buildVTimezone(dt.tzid, Number(dt.value.slice(0, 4))))
  return lines
}

/** Append END lines for components a truncated object left open. */
const closeOpenComponents = (lines: string[]): string[] => {
  const open: string[] = []
  for (const line of lines) {
    const name = propertyName(line)
    if (name === 'BEGIN') open.push(line.slice(6).trim().toUpperCase())
    else if (name === 'END') open.pop()
  }
  return [...lines, ...open.reverse().map((component) => `END:${component}`)]
}

const ensureRequestMethod = (lines: string[]): void => {
  const methodIndex = lines.findIndex((line) => propertyName(line) === 'METHOD')
  if (methodIndex >= 0) {
    lines[methodIndex] = 'METHOD:REQUEST'
    return
  }
  const versionIndex = lines.findIndex((line) => line.toUpperCase() === 'VERSION:2.0')
  lines.splice(versionIndex >= 0 ? versionIndex + 1 : 1, 0, 'METHOD:REQUEST')
}

/**
 * Patch an existing calendar object in place. Only the fields present in
 * `update` change; UID, alarms, attendee metadata, overrides and unknown
 * properties are preserved. SEQUENCE is incremented and DTSTAMP refreshed.
 */
export const patchExistingEventIcs = (existingIcs: string, update: EventUpdate): string => {
  if (update.timeZone !== undefined && update.start === undefined && update.end === undefined) {
    throw new CliError('missing_flags', '--tz only applies together with --start or --end')
  }

  const lines = closeOpenComponents(unfoldLines(existingIcs))
  const ranges = findEventRanges(lines)
  if (ranges.length === 0) throw new CliError('invalid_event', 'Calendar object does not contain a VEVENT')

  // The series master (no RECURRENCE-ID) is the event being edited.
  const masterRange = ranges.find((range) => (
    !topLevelIndexes(lines, range).some((index) => propertyName(lines[index]) === 'RECURRENCE-ID')
  )) ?? ranges[0]
  const editor = new EventEditor(lines, masterRange)

  const { start, end } = resolveUpdatedTimes(editor, update)
  if (start) editor.set('DTSTART', renderDateProperty('DTSTART', start))
  if (end) {
    editor.set('DTEND', renderDateProperty('DTEND', end))
    editor.set('DURATION', null)
  }
  if (update.summary !== undefined) editor.set('SUMMARY', `SUMMARY:${escapeText(update.summary)}`)
  if (update.description !== undefined) {
    editor.set('DESCRIPTION', update.description === '' ? null : `DESCRIPTION:${escapeText(update.description)}`)
  }
  if (update.location !== undefined) {
    editor.set('LOCATION', update.location === '' ? null : `LOCATION:${escapeText(update.location)}`)
  }
  if (update.recurrence !== undefined) {
    editor.set('RRULE', update.recurrence === null ? null : `RRULE:${parseRecurrenceRule(update.recurrence)}`)
  }

  const existingEmails = new Set(editor.attendeeEmails())
  for (const attendee of update.attendees || []) {
    const email = attendee.email.toLowerCase()
    if (existingEmails.has(email)) continue
    editor.addAttendee(renderAttendee(attendee))
    existingEmails.add(email)
  }
  for (const email of update.removeAttendees || []) editor.removeAttendee(email.toLowerCase())

  const sequence = Number.parseInt(editor.get('SEQUENCE')?.value ?? '', 10)
  editor.set('SEQUENCE', `SEQUENCE:${Number.isFinite(sequence) ? sequence + 1 : 1}`)
  if (editor.find('DTSTAMP') >= 0) editor.set('DTSTAMP', `DTSTAMP:${utcNowStamp()}`)

  let patched = editor.result
  // Attendees removed from the series should not linger on its overrides.
  if (update.removeAttendees?.length) {
    const count = findEventRanges(patched).length
    for (let i = 0; i < count; i += 1) {
      // Ranges shift as lines are removed, so recompute them each time.
      const overrideEditor = new EventEditor(patched, findEventRanges(patched)[i])
      for (const email of update.removeAttendees) overrideEditor.removeAttendee(email.toLowerCase())
      patched = overrideEditor.result
    }
  }
  if (update.attendees?.length || update.removeAttendees?.length) ensureRequestMethod(patched)
  ensureVTimezone(patched, start ?? end)

  return serializeLines(patched)
}
