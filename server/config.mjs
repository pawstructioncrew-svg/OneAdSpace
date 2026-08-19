import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIRECTORY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_PORT = 4173;
const CENTS_PER_DOLLAR = 100;
const MINIMUM_PRODUCTION_SALT_LENGTH = 32;
const DEVELOPMENT_VOTER_SALT = 'one-ad-space-local-development-salt';
const ENVIRONMENT = process.env.NODE_ENV ?? 'development';

/**
 * @param {string} name
 * @param {number} fallback
 * @param {{ minimum?: number, maximum?: number }} [limits]
 */
function readInteger(
  name,
  fallback,
  { minimum = 0, maximum = Number.MAX_SAFE_INTEGER } = {},
) {
  const rawValue = process.env[name];
  if (rawValue === undefined) return fallback;

  const value = Number(rawValue);
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${name} must be an integer between ${minimum} and ${maximum}.`);
  }
  return value;
}

/** @param {string} name @param {boolean} fallback */
function readBoolean(name, fallback) {
  const rawValue = process.env[name];
  if (rawValue === undefined) return fallback;
  if (rawValue === 'true') return true;
  if (rawValue === 'false') return false;
  throw new Error(`${name} must be either "true" or "false".`);
}

/** @param {string} name @param {string} fallback */
function readNonEmptyString(name, fallback) {
  const value = process.env[name] ?? fallback;
  if (value.trim().length === 0) throw new Error(`${name} must not be empty.`);
  return value;
}

/** @param {string} name */
function readOptionalOrigin(name) {
  const value = process.env[name];
  if (value === undefined || value === '') return '';

  /** @type {URL} */
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid absolute URL.`);
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.origin !== value.replace(/\/$/, '')) {
    throw new Error(`${name} must be an http(s) origin without a path.`);
  }
  return parsed.origin;
}

/** @param {string} filePath */
function resolveFromRoot(filePath) {
  return path.isAbsolute(filePath) ? filePath : path.resolve(ROOT_DIRECTORY, filePath);
}

const pollQuestions = [
  {
    id: 'energy-check',
    prompt: 'What kind of energy is the internet giving today?',
    options: [
      { id: 'hopeful', label: 'Oddly hopeful' },
      { id: 'chaotic', label: 'Beautiful chaos' },
      { id: 'focused', label: 'Locked in' },
      { id: 'offline', label: 'Take me offline' },
    ],
  },
  {
    id: 'extra-hour',
    prompt: 'If the internet gave you one extra hour today, where would it go?',
    options: [
      { id: 'make', label: 'Make something' },
      { id: 'learn', label: 'Learn something' },
      { id: 'people', label: 'Call someone' },
      { id: 'nothing', label: 'Absolutely nothing' },
    ],
  },
  {
    id: 'tiny-win',
    prompt: 'What counts as a real win today?',
    options: [
      { id: 'finished', label: 'Finishing the thing' },
      { id: 'started', label: 'Finally starting' },
      { id: 'rested', label: 'Resting without guilt' },
      { id: 'kind', label: 'Being kind on purpose' },
    ],
  },
  {
    id: 'future-feeling',
    prompt: 'The future feels most like…',
    options: [
      { id: 'door', label: 'An open door' },
      { id: 'fog', label: 'A beautiful fog' },
      { id: 'deadline', label: 'A deadline' },
      { id: 'draft', label: 'A rough first draft' },
    ],
  },
  {
    id: 'web-need',
    prompt: 'What does the web need more of right now?',
    options: [
      { id: 'wonder', label: 'Wonder' },
      { id: 'context', label: 'Context' },
      { id: 'quiet', label: 'Quiet' },
      { id: 'weirdness', label: 'Good weirdness' },
    ],
  },
  {
    id: 'attention',
    prompt: 'Where is your attention trying to go?',
    options: [
      { id: 'work', label: 'The important work' },
      { id: 'outside', label: 'Somewhere outside' },
      { id: 'rabbit-hole', label: 'A new rabbit hole' },
      { id: 'sleep', label: 'Back to sleep' },
    ],
  },
  {
    id: 'risk',
    prompt: 'What is worth a small risk today?',
    options: [
      { id: 'idea', label: 'Sharing the idea' },
      { id: 'ask', label: 'Making the ask' },
      { id: 'change', label: 'Changing the plan' },
      { id: 'honesty', label: 'Saying the true thing' },
    ],
  },
];

const dataFile = resolveFromRoot(readNonEmptyString('DATA_FILE', '.data/one-ad-space.json'));
const configuredVoterSalt = process.env.VOTER_HASH_SALT;
if (
  ENVIRONMENT === 'production' &&
  (!configuredVoterSalt ||
    configuredVoterSalt.length < MINIMUM_PRODUCTION_SALT_LENGTH ||
    configuredVoterSalt.startsWith('replace-with-'))
) {
  throw new Error(
    `VOTER_HASH_SALT must be a non-placeholder value of at least ${MINIMUM_PRODUCTION_SALT_LENGTH} characters in production.`,
  );
}
const voterSalt = configuredVoterSalt ?? DEVELOPMENT_VOTER_SALT;

export const APP_CONFIG = Object.freeze({
  appName: 'One Ad Space',
  host: readNonEmptyString('HOST', '0.0.0.0'),
  port: readInteger('PORT', DEFAULT_PORT, { minimum: 1, maximum: 65_535 }),
  environment: ENVIRONMENT,
  isProduction: ENVIRONMENT === 'production',
  publicOrigin: readOptionalOrigin('PUBLIC_ORIGIN'),
  trustProxy: readBoolean('TRUST_PROXY', false),
  rootDirectory: ROOT_DIRECTORY,
  publicDirectory: path.join(ROOT_DIRECTORY, 'dist'),
  dataFile,
  stateSchemaVersion: 1,
  auction: Object.freeze({
    currency: 'USD',
    locale: 'en-US',
    startingBidCents: 100 * CENTS_PER_DOLLAR,
    minimumIncrementCents: 50 * CENTS_PER_DOLLAR,
    maximumBidCents: 1_000_000 * CENTS_PER_DOLLAR,
    historyLimit: 30,
    publicActivityLimit: 5,
    closeHourUtc: 23,
    winnerSettlementMinutes: 45,
    runnerUpSettlementMinutes: 15,
    timezone: 'UTC',
  }),
  fields: Object.freeze({
    brandMinimumLength: 2,
    brandMaximumLength: 40,
    headlineMinimumLength: 5,
    headlineMaximumLength: 90,
    emailMaximumLength: 254,
    urlMaximumLength: 2_048,
    visitorIdMinimumLength: 16,
    visitorIdMaximumLength: 128,
  }),
  http: Object.freeze({
    jsonBodyLimitBytes: 16 * 1_024,
    rateLimitWindowMs: 60 * 1_000,
    mutationLimitPerWindow: 12,
    sseHeartbeatMs: 25 * 1_000,
    shutdownTimeoutMs: 10 * 1_000,
  }),
  poll: Object.freeze({
    questions: pollQuestions,
    retentionDays: 90,
    voterSalt,
  }),
  houseAd: Object.freeze({
    brandName: 'One Ad Space',
    headline: 'This space is waiting for one remarkable idea.',
    destinationUrl: '#auction',
  }),
});
