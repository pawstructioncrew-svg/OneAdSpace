import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const READ_CONFIG = "import('./server/platform-config.mjs').then(m => m.readPlatformConfig())";
const LONG_SECRET = 'a-production-secret-longer-than-thirty-two-characters';

/** @returns {NodeJS.ProcessEnv} */
function baseEnvironment() {
  return {
    ...process.env,
    SUPABASE_URL: 'https://project.supabase.co',
    SUPABASE_SECRET_KEY: LONG_SECRET,
    VOTER_HASH_SALT: `${LONG_SECRET}-salt`,
    PAYMENTS_MODE: 'disabled',
  };
}

/** @param {NodeJS.ProcessEnv} environment */
function run(environment) {
  return spawnSync(process.execPath, ['--input-type=module', '--eval', READ_CONFIG], {
    cwd: process.cwd(),
    encoding: 'utf8',
    env: environment,
  });
}

test('Vercel runtime fails closed when Supabase credentials are missing', () => {
  const environment = baseEnvironment();
  delete environment.SUPABASE_SECRET_KEY;
  const result = run(environment);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /SUPABASE_SECRET_KEY is required/);
});

test('mainnet cannot start without explicit legal gate and chain configuration', () => {
  const noAcknowledgement = run({ ...baseEnvironment(), PAYMENTS_MODE: 'mainnet' });
  assert.notEqual(noAcknowledgement.status, 0);
  assert.match(noAcknowledgement.stderr, /LEGAL_MAINNET_ACKNOWLEDGED=true/);

  const noApiKey = run({
    ...baseEnvironment(),
    PAYMENTS_MODE: 'mainnet',
    LEGAL_MAINNET_ACKNOWLEDGED: 'true',
    TRON_RECIPIENT_ADDRESS: 'TXLAQ63Xg1NAzckPwKHvzw7CSEmLMEqcdj',
  });
  assert.notEqual(noApiKey.status, 0);
  assert.match(noApiKey.stderr, /TRONGRID_API_KEY is required/);

  const validMainnet = run({
    ...baseEnvironment(),
    PAYMENTS_MODE: 'mainnet',
    LEGAL_MAINNET_ACKNOWLEDGED: 'true',
    TRON_RECIPIENT_ADDRESS: 'TXLAQ63Xg1NAzckPwKHvzw7CSEmLMEqcdj',
    TRONGRID_API_KEY: 'server-only-trongrid-key',
  });
  assert.equal(validMainnet.status, 0, validMainnet.stderr);
});

test('disabled payments need no wallet and expose no accidental mainnet fallback', () => {
  const result = run(baseEnvironment());
  assert.equal(result.status, 0, result.stderr);
});
