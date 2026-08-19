import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addUtcDays,
  getUtcDayAtHour,
  getUtcDayEnd,
  getUtcDayKey,
  getUtcDayNumber,
  parseUtcDayKey,
} from '../server/date.mjs';

test('UTC day helpers cross month and leap-day boundaries deterministically', () => {
  assert.equal(getUtcDayKey(new Date('2028-02-29T23:59:59.999Z')), '2028-02-29');
  assert.equal(addUtcDays('2028-02-29', 1), '2028-03-01');
  assert.equal(addUtcDays('2026-01-01', -1), '2025-12-31');
  assert.equal(getUtcDayAtHour('2026-08-19', 23), '2026-08-19T23:00:00.000Z');
  assert.equal(getUtcDayEnd('2026-08-19'), '2026-08-20T00:00:00.000Z');
  assert.equal(getUtcDayNumber('1970-01-01'), 0);
});

test('invalid dates fail explicitly instead of rolling over silently', () => {
  assert.throws(() => parseUtcDayKey('2026-02-30'), /Invalid UTC calendar date/);
  assert.throws(() => parseUtcDayKey('not-a-date'), /Invalid UTC day key/);
  assert.throws(() => getUtcDayKey(new Date('invalid')), /valid Date/);
});
