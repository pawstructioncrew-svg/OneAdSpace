const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1_000;
const DAY_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** @param {Date} date */
export function getUtcDayKey(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new TypeError('A valid Date is required.');
  }
  return date.toISOString().slice(0, 10);
}

/** @param {string} dayKey */
export function parseUtcDayKey(dayKey) {
  if (!DAY_KEY_PATTERN.test(dayKey)) {
    throw new TypeError(`Invalid UTC day key: ${dayKey}`);
  }

  const date = new Date(`${dayKey}T00:00:00.000Z`);
  if (getUtcDayKey(date) !== dayKey) {
    throw new TypeError(`Invalid UTC calendar date: ${dayKey}`);
  }
  return date;
}

/** @param {string} dayKey @param {number} numberOfDays */
export function addUtcDays(dayKey, numberOfDays) {
  if (!Number.isInteger(numberOfDays)) {
    throw new TypeError('numberOfDays must be an integer.');
  }
  const date = parseUtcDayKey(dayKey);
  date.setUTCDate(date.getUTCDate() + numberOfDays);
  return getUtcDayKey(date);
}

/** @param {string} dayKey @param {number} hour */
export function getUtcDayAtHour(dayKey, hour) {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    throw new TypeError('hour must be an integer between 0 and 23.');
  }
  const date = parseUtcDayKey(dayKey);
  date.setUTCHours(hour);
  return date.toISOString();
}

/** @param {string} dayKey */
export function getUtcDayEnd(dayKey) {
  return parseUtcDayKey(addUtcDays(dayKey, 1)).toISOString();
}

/** @param {string} dayKey */
export function getUtcDayNumber(dayKey) {
  return Math.floor(parseUtcDayKey(dayKey).getTime() / MILLISECONDS_PER_DAY);
}
