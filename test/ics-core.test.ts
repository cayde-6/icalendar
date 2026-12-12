import test from 'node:test'
import assert from 'node:assert/strict'

import { escapeText, foldLine, parseContentLine, serializeLines, unescapeText, unfoldLines } from '../src/domain/ics/content-line.js'
import { formatDateTime, parseDateInput, renderDateProperty } from '../src/domain/ics/datetime.js'
import { parseAlarmOffset, parseRecurrenceRule } from '../src/domain/ics/rules.js'
import { buildVTimezone, offsetMinutes } from '../src/domain/ics/vtimezone.js'
import { resolveEventTimes } from '../src/domain/events/event-times.js'
import { CliError } from '../src/shared/errors/cli-error.js'

const code = (expected: string) => (error: unknown) => error instanceof CliError && error.code === expected

test('escapeText and unescapeText round-trip special characters', () => {
  const original = 'a, b; c\\d\nnext\r\nline'
  const escaped = escapeText(original)
  assert.equal(escaped, 'a\\, b\\; c\\\\d\\nnext\\nline')
  assert.equal(unescapeText(escaped), 'a, b; c\\d\nnext\nline')
  assert.equal(unescapeText('X\\NY'), 'X\nY')
})

test('foldLine keeps every physical line within 75 octets without splitting UTF-8 characters', () => {
  const line = `SUMMARY:${'Встреча 🎉 '.repeat(20)}`
  const folded = foldLine(line)
  const physical = folded.split('\r\n')
  assert.ok(physical.length > 1)
  for (const part of physical) assert.ok(new TextEncoder().encode(part).length <= 75, part)
  assert.equal(unfoldLines(folded)[0], line)
  assert.ok(!folded.includes('�'))
  assert.equal(foldLine('SHORT:1'), 'SHORT:1')
})

test('serializeLines uses CRLF and a trailing newline', () => {
  assert.equal(serializeLines(['A:1', 'B:2']), 'A:1\r\nB:2\r\n')
})

test('parseContentLine handles parameters, quoted values and colons in values', () => {
  const line = parseContentLine('ATTENDEE;CN="Doe, Jane";PARTSTAT=ACCEPTED:mailto:jane@example.test')
  assert.equal(line.name, 'ATTENDEE')
  assert.deepEqual(line.params, { CN: 'Doe, Jane', PARTSTAT: 'ACCEPTED' })
  assert.equal(line.value, 'mailto:jane@example.test')
  assert.equal(parseContentLine('dtstart;tzid=Europe/Belgrade:20261212T100000').params.TZID, 'Europe/Belgrade')
  assert.deepEqual(parseContentLine('BROKEN'), { name: 'BROKEN', params: {}, value: '' })
  assert.deepEqual(parseContentLine('X;NOVALUE:1').params, {})
})

test('parseDateInput distinguishes all-day, zoned and UTC values', () => {
  assert.deepEqual(parseDateInput('2026-12-12'), { kind: 'date', value: '20261212' })
  assert.deepEqual(parseDateInput('2026-12-12T10:00', 'Europe/Belgrade'), { kind: 'zoned', value: '20261212T100000', tzid: 'Europe/Belgrade' })
  assert.deepEqual(parseDateInput('2026-12-12 10:00:30', 'Europe/Belgrade'), { kind: 'zoned', value: '20261212T100030', tzid: 'Europe/Belgrade' })
  assert.deepEqual(parseDateInput('2026-07-01T10:00:00Z', 'Europe/Belgrade'), { kind: 'zoned', value: '20260701T120000', tzid: 'Europe/Belgrade' })
  assert.deepEqual(parseDateInput('2026-05-07T18:00:00+02:00'), { kind: 'utc', value: '20260507T160000Z' })
})

test('parseDateInput rejects invalid dates and time zones', () => {
  assert.throws(() => parseDateInput('2026-02-30'), code('invalid_datetime'))
  assert.throws(() => parseDateInput('2026-02-30T10:00', 'Europe/Belgrade'), code('invalid_datetime'))
  assert.throws(() => parseDateInput('2026-02-01T25:00', 'Europe/Belgrade'), code('invalid_datetime'))
  assert.throws(() => parseDateInput('soon'), code('invalid_datetime'))
  assert.throws(() => parseDateInput('2026-05-07T10:00', 'Mars/Olympus'), code('invalid_timezone'))
})

test('renderDateProperty and formatDateTime render every kind', () => {
  assert.equal(renderDateProperty('DTSTART', { kind: 'date', value: '20261212' }), 'DTSTART;VALUE=DATE:20261212')
  assert.equal(renderDateProperty('DTSTART', { kind: 'zoned', value: '20261212T100000', tzid: 'Europe/Belgrade' }), 'DTSTART;TZID=Europe/Belgrade:20261212T100000')
  assert.equal(renderDateProperty('DTEND', { kind: 'utc', value: '20261212T100000Z' }), 'DTEND:20261212T100000Z')
  assert.equal(formatDateTime({ kind: 'date', value: '20261212' }), '2026-12-12')
  assert.equal(formatDateTime({ kind: 'utc', value: '20261212T100000Z' }), '2026-12-12 10:00 UTC')
  assert.equal(formatDateTime({ kind: 'zoned', value: '20261212T100000', tzid: 'Europe/Belgrade' }), '2026-12-12 10:00 (Europe/Belgrade)')
  assert.equal(formatDateTime({ kind: 'floating', value: '20261212T100000' }), '2026-12-12 10:00')
  assert.equal(formatDateTime({ kind: 'floating', value: 'garbage' }), 'garbage')
})

test('resolveEventTimes handles defaults and inclusive all-day ends', () => {
  assert.deepEqual(resolveEventTimes('2026-12-12', undefined), {
    start: { kind: 'date', value: '20261212' }, end: { kind: 'date', value: '20261213' },
  })
  assert.deepEqual(resolveEventTimes('2026-12-30', '2027-01-02').end, { kind: 'date', value: '20270103' })
  assert.deepEqual(resolveEventTimes('2026-12-12T23:30', undefined, 'Europe/Belgrade').end, {
    kind: 'zoned', value: '20261213T003000', tzid: 'Europe/Belgrade',
  })
  assert.throws(() => resolveEventTimes('2026-12-12', '2026-12-11'), code('invalid_time_range'))
  assert.throws(() => resolveEventTimes('2026-12-12', '2026-12-12T10:00:00Z'), code('invalid_time_range'))
  assert.throws(() => resolveEventTimes('2026-12-12T10:00:00Z', '2026-12-13'), code('invalid_time_range'))
  assert.throws(() => resolveEventTimes('2026-12-12T10:00:00Z', '2026-12-12T09:00:00Z'), code('invalid_time_range'))
})

test('buildVTimezone derives DST rules from the runtime tz database', () => {
  const lines = buildVTimezone('Europe/Belgrade', 2026)
  const text = lines.join('\n')
  assert.equal(lines[0], 'BEGIN:VTIMEZONE')
  assert.match(text, /TZID:Europe\/Belgrade/)
  assert.match(text, /BEGIN:DAYLIGHT\nDTSTART:20250330T020000\nTZOFFSETFROM:\+0100\nTZOFFSETTO:\+0200\nRRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU/)
  assert.match(text, /BEGIN:STANDARD\nDTSTART:20251026T030000\nTZOFFSETFROM:\+0200\nTZOFFSETTO:\+0100\nRRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU/)

  const usa = buildVTimezone('America/New_York', 2026).join('\n')
  assert.match(usa, /BYMONTH=3;BYDAY=2SU/)
  assert.match(usa, /BYMONTH=11;BYDAY=1SU/)
  assert.match(usa, /TZOFFSETTO:-0400/)

  const tokyo = buildVTimezone('Asia/Tokyo', 2026).join('\n')
  assert.match(tokyo, /BEGIN:STANDARD\nDTSTART:19700101T000000\nTZOFFSETFROM:\+0900\nTZOFFSETTO:\+0900\nEND:STANDARD/)
  assert.equal(offsetMinutes(Date.UTC(2026, 0, 1), 'Asia/Kolkata'), 330)
})

test('parseRecurrenceRule accepts shortcuts and validated RRULEs', () => {
  assert.equal(parseRecurrenceRule('weekly'), 'FREQ=WEEKLY')
  assert.equal(parseRecurrenceRule('Weekdays'), 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR')
  assert.equal(parseRecurrenceRule('RRULE:freq=monthly;count=3'), 'FREQ=MONTHLY;COUNT=3')
  for (const bad of ['FREQ=SOMETIMES', 'COUNT=3', 'FREQ=DAILY;FOO=1', 'FREQ=DAILY;COUNT=1;UNTIL=20270101T000000Z', 'FREQ=DAILY;FREQ=WEEKLY', 'FREQ']) {
    assert.throws(() => parseRecurrenceRule(bad), code('invalid_rrule'), bad)
  }
})

test('parseAlarmOffset converts friendly offsets to ICS durations', () => {
  assert.equal(parseAlarmOffset('15m'), '-PT15M')
  assert.equal(parseAlarmOffset('1h30m'), '-PT1H30M')
  assert.equal(parseAlarmOffset('2d'), '-P2D')
  assert.equal(parseAlarmOffset('1d12h'), '-P1DT12H')
  assert.equal(parseAlarmOffset('1w'), '-P1W')
  assert.equal(parseAlarmOffset('1w2d'), '-P9D')
  assert.equal(parseAlarmOffset('0'), 'PT0S')
  for (const bad of ['', 'soon', '15', '-15m', 'm']) {
    assert.throws(() => parseAlarmOffset(bad), code('invalid_alarm'), bad)
  }
})
