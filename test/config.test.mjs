import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const IMPORT_CONFIG = "import('./server/config.mjs')";

function cleanEnvironment() {
  const environment = { ...process.env };
  delete environment.VOTER_HASH_SALT;
  delete environment.PORT;
  return environment;
}

test('production startup fails explicitly when its voter salt is missing', () => {
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', IMPORT_CONFIG], {
    cwd: process.cwd(),
    encoding: 'utf8',
    env: { ...cleanEnvironment(), NODE_ENV: 'production' },
  });

  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /VOTER_HASH_SALT must be a non-placeholder value/);
});

test('valid production configuration loads and malformed numbers do not fall back', () => {
  const validEnvironment = {
    ...cleanEnvironment(),
    NODE_ENV: 'production',
    VOTER_HASH_SALT: 'test-production-salt-that-is-longer-than-thirty-two-characters',
  };
  const valid = spawnSync(process.execPath, ['--input-type=module', '--eval', IMPORT_CONFIG], {
    cwd: process.cwd(),
    encoding: 'utf8',
    env: validEnvironment,
  });
  assert.equal(valid.status, 0, valid.stderr);

  const invalid = spawnSync(process.execPath, ['--input-type=module', '--eval', IMPORT_CONFIG], {
    cwd: process.cwd(),
    encoding: 'utf8',
    env: { ...validEnvironment, PORT: 'not-a-number' },
  });
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.stderr, /PORT must be an integer/);
});
