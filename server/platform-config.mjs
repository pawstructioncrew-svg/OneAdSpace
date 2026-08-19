import { createHash } from 'node:crypto';

/** @typedef {import('./types.d.mts').PlatformConfig} PlatformConfig */

const MINIMUM_SECRET_LENGTH = 32;
const DEFAULT_USDT_CONTRACT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const DEFAULT_TRONGRID_ORIGIN = 'https://api.trongrid.io';
const PAYMENT_MODES = new Set(['disabled', 'sandbox', 'mainnet']);
const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const TRON_ADDRESS_BYTE_LENGTH = 25;
const TRON_NETWORK_PREFIX = 0x41;
const CHECKSUM_BYTE_LENGTH = 4;

/** @param {unknown} address */
function isValidTronAddress(address) {
  if (typeof address !== 'string' || address.length !== 34) return false;
  let value = 0n;
  for (const character of address) {
    const index = BASE58_ALPHABET.indexOf(character);
    if (index < 0) return false;
    value = value * 58n + BigInt(index);
  }

  const decoded = Buffer.alloc(TRON_ADDRESS_BYTE_LENGTH);
  for (let index = decoded.length - 1; index >= 0; index -= 1) {
    decoded[index] = Number(value & 0xffn);
    value >>= 8n;
  }
  if (value !== 0n || decoded[0] !== TRON_NETWORK_PREFIX) return false;

  const payload = decoded.subarray(0, -CHECKSUM_BYTE_LENGTH);
  const checksum = decoded.subarray(-CHECKSUM_BYTE_LENGTH);
  const firstHash = createHash('sha256').update(payload).digest();
  const expected = createHash('sha256').update(firstHash).digest().subarray(0, CHECKSUM_BYTE_LENGTH);
  return checksum.equals(expected);
}

/** @param {string} name */
function readRequired(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required in the Vercel production runtime.`);
  return value;
}

/** @param {string} name */
function readSecret(name) {
  const value = readRequired(name);
  if (value.length < MINIMUM_SECRET_LENGTH || value.startsWith('replace-with-')) {
    throw new Error(`${name} must be a non-placeholder secret of at least ${MINIMUM_SECRET_LENGTH} characters.`);
  }
  return value;
}

/** @param {string} name @param {string | undefined} [fallback] */
function readUrl(name, fallback = undefined) {
  const value = process.env[name]?.trim() || fallback;
  if (!value) throw new Error(`${name} is required.`);
  const parsed = new URL(value);
  if (parsed.protocol !== 'https:') throw new Error(`${name} must use https.`);
  return parsed.origin;
}

/** @returns {PlatformConfig} */
export function readPlatformConfig() {
  const configuredMode = process.env.PAYMENTS_MODE?.trim() || 'disabled';
  const paymentsMode = /** @type {'disabled' | 'sandbox' | 'mainnet'} */ (configuredMode);
  if (!PAYMENT_MODES.has(paymentsMode)) {
    throw new Error('PAYMENTS_MODE must be disabled, sandbox, or mainnet.');
  }

  const config = {
    supabaseUrl: readUrl('SUPABASE_URL'),
    supabaseSecretKey: readSecret('SUPABASE_SECRET_KEY'),
    voterHashSalt: readSecret('VOTER_HASH_SALT'),
    paymentsMode,
    cronSecret: process.env.CRON_SECRET?.trim() || '',
    tron: {
      recipientAddress: process.env.TRON_RECIPIENT_ADDRESS?.trim() || '',
      usdtContract: process.env.TRON_USDT_CONTRACT?.trim() || DEFAULT_USDT_CONTRACT,
      apiOrigin: readUrl('TRONGRID_API_ORIGIN', DEFAULT_TRONGRID_ORIGIN),
      apiKey: process.env.TRONGRID_API_KEY?.trim() || '',
      explorerOrigin: 'https://tronscan.org',
    },
  };

  if (paymentsMode === 'mainnet') {
    if (process.env.LEGAL_MAINNET_ACKNOWLEDGED !== 'true') {
      throw new Error('LEGAL_MAINNET_ACKNOWLEDGED=true is required before mainnet payments can start.');
    }
    if (!isValidTronAddress(config.tron.recipientAddress)) {
      throw new Error('TRON_RECIPIENT_ADDRESS must be a valid TRON mainnet address.');
    }
    if (!isValidTronAddress(config.tron.usdtContract)) {
      throw new Error('TRON_USDT_CONTRACT must be a valid TRON mainnet address.');
    }
    if (config.tron.recipientAddress === config.tron.usdtContract) {
      throw new Error('TRON_RECIPIENT_ADDRESS must be a receiving wallet, not the token contract.');
    }
    if (!config.tron.apiKey) throw new Error('TRONGRID_API_KEY is required for mainnet verification.');
  }

  return config;
}

export const PLATFORM_CONSTANTS = Object.freeze({
  usdtDecimals: 6,
  centsPerUsdt: 100,
  txHashPattern: /^[a-fA-F0-9]{64}$/,
});
