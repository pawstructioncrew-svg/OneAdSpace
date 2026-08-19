import { getUtcDayNumber } from './date.mjs';

/** @typedef {import('./types.d.mts').AppConfig} AppConfig */
/** @param {AppConfig} config @param {string} dayKey */
export function getDailyQuestion(config, dayKey) {
  const questions = config.poll.questions;
  if (questions.length === 0) throw new Error('At least one pulse question is required.');
  const index = ((getUtcDayNumber(dayKey) % questions.length) + questions.length) % questions.length;
  return questions[index];
}
