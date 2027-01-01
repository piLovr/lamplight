import assert from 'node:assert/strict';
import { test } from 'node:test';
import { events } from '../src/ics.ts';

const now = Date.parse('2027-01-01T12:00:00Z');
const file = (...entries: string[][]) => ['BEGIN:VCALENDAR', ...entries.flatMap((e) => ['BEGIN:VEVENT', ...e, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
const dates = (...entries: string[][]) => events(file(...entries), now).map((e) => e.at);

test('a date that was called off or moved leaves its series', () => {
  assert.deepEqual(dates(
    ['UID:1', 'DTSTART;TZID=Europe/Berlin:20270104T180000', 'RRULE:FREQ=WEEKLY;COUNT=4', 'EXDATE;TZID=Europe/Berlin:20270111T180000', 'SUMMARY:Choir'],
    ['UID:1', 'RECURRENCE-ID;TZID=Europe/Berlin:20270118T180000', 'DTSTART;TZID=Europe/Berlin:20270119T190000', 'SUMMARY:Choir'],
  ), ['2027-01-04T18:00', '2027-01-19T19:00', '2027-01-25T18:00']);
});

test('the second Tuesday, and the last day of a month', () => {
  assert.deepEqual(dates(['DTSTART;VALUE=DATE:20261208', 'RRULE:FREQ=MONTHLY;BYDAY=2TU', 'SUMMARY:x']), ['2027-01-12', '2027-02-09']);
  assert.deepEqual(dates(['DTSTART;VALUE=DATE:20261231', 'RRULE:FREQ=MONTHLY;BYMONTHDAY=-1', 'SUMMARY:x']), ['2026-12-31', '2027-01-31', '2027-02-28']);
  assert.deepEqual(dates(['DTSTART:20270104T180000', 'RRULE:FREQ=DAILY;UNTIL=20270105', 'SUMMARY:x']), ['2027-01-04T18:00', '2027-01-05T18:00']);
});

test('holidays cover every day, a party past midnight only one', () => {
  const list = events(file(['DTSTART;VALUE=DATE:20270105', 'DTEND;VALUE=DATE:20270108', 'SUMMARY:Holidays'], ['DTSTART:20270109T200000', 'DTEND:20270110T020000', 'SUMMARY:Party']), now);
  assert.deepEqual(list.map((e) => [e.at, e.more]), [['2027-01-05', undefined], ['2027-01-06', true], ['2027-01-07', true], ['2027-01-09T20:00', undefined]]);
  // Begun long ago and still going on.
  assert.ok(dates(['DTSTART;VALUE=DATE:20261101', 'DTEND;VALUE=DATE:20270103', 'SUMMARY:Exhibition']).includes('2027-01-02'));
});

test('a reminder within an event does not change it', () => {
  assert.deepEqual(dates(['BEGIN:VALARM', 'DTSTART:20200101T000000', 'END:VALARM', 'DTSTART:20270104T180000Z', 'SUMMARY:x']), ['2027-01-04T18:00Z']);
});
