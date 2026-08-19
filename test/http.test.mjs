import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { APP_CONFIG } from '../server/config.mjs';
import { createOneAdServer } from '../server/http.mjs';

/** @typedef {import('node:http').Server} Server */
/** @typedef {import('../server/types.d.mts').AppConfig} AppConfig */

/** @param {string} directory @returns {AppConfig} */
function createTestConfig(directory) {
  return {
    ...APP_CONFIG,
    host: '127.0.0.1',
    port: 4173,
    isProduction: false,
    publicOrigin: '',
    dataFile: path.join(directory, 'state.json'),
    auction: { ...APP_CONFIG.auction },
    fields: { ...APP_CONFIG.fields },
    http: { ...APP_CONFIG.http, mutationLimitPerWindow: 100 },
    poll: { ...APP_CONFIG.poll, voterSalt: 'http-test-voter-salt' },
    houseAd: { ...APP_CONFIG.houseAd },
  };
}

/** @param {Server} server */
function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('Test server did not bind to a TCP port.'));
        return;
      }
      resolve(`http://127.0.0.1:${address.port}`);
    });
  });
}

/** @param {Server} server */
function close(server) {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve(undefined)));
  });
}

test('HTTP server delivers the app, secure API state, bids, and pulse votes', async (context) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'one-ad-space-http-'));
  const config = createTestConfig(directory);
  const fixedNow = new Date('2026-08-19T12:00:00.000Z');
  const { server } = createOneAdServer({ config, now: () => new Date(fixedNow) });
  const baseUrl = await listen(server);
  context.after(async () => {
    await close(server);
    await rm(directory, { recursive: true, force: true });
  });

  const healthResponse = await fetch(`${baseUrl}/health`);
  assert.equal(healthResponse.status, 200);
  assert.deepEqual(await healthResponse.json(), { status: 'ok', service: 'One Ad Space' });

  const runtimeConfigResponse = await fetch(`${baseUrl}/runtime-config.js`);
  assert.equal(runtimeConfigResponse.status, 200);
  assert.match(await runtimeConfigResponse.text(), /__ONE_AD_CONFIG__/);

  const pageResponse = await fetch(baseUrl);
  assert.equal(pageResponse.status, 200);
  assert.match(pageResponse.headers.get('content-security-policy') ?? '', /default-src 'self'/);
  assert.match(await pageResponse.text(), /The internet[\s\S]*gets <em>one ad/);

  const stateResponse = await fetch(`${baseUrl}/api/state`, {
    headers: { 'X-Visitor-Id': 'visitor_http_123456789' },
  });
  const initialState = await stateResponse.json();
  assert.equal(initialState.auction.targetDate, '2026-08-20');

  const bidPayload = {
    brandName: 'HTTP Studio',
    headline: 'One focused message for one focused day.',
    contactEmail: 'private@http.example',
    destinationUrl: 'https://http.example/campaign',
    amountCents: 20_000,
    acceptedTerms: true,
  };
  const bidResponse = await fetch(`${baseUrl}/api/bids`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: baseUrl,
      'X-Visitor-Id': 'visitor_http_123456789',
    },
    body: JSON.stringify(bidPayload),
  });
  assert.equal(bidResponse.status, 201);
  const bidState = await bidResponse.json();
  assert.equal(bidState.auction.highestBidCents, bidPayload.amountCents);
  assert.equal(JSON.stringify(bidState).includes(bidPayload.contactEmail), false);
  assert.equal(JSON.stringify(bidState).includes(bidPayload.destinationUrl), false);

  const optionId = initialState.pulse.options[0].id;
  const voteResponse = await fetch(`${baseUrl}/api/pulse/votes`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: baseUrl,
      'X-Visitor-Id': 'visitor_http_123456789',
    },
    body: JSON.stringify({ optionId }),
  });
  assert.equal(voteResponse.status, 201);
  const votedState = await voteResponse.json();
  assert.equal(votedState.pulse.selectedOptionId, optionId);
  assert.equal(votedState.pulse.totalVotes, 1);

  const invalidResponse = await fetch(`${baseUrl}/api/bids`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain', Origin: baseUrl },
    body: 'not json',
  });
  assert.equal(invalidResponse.status, 415);
  assert.equal((await invalidResponse.json()).error.code, 'UNSUPPORTED_MEDIA_TYPE');

  assert.equal((await fetch(`${baseUrl}/missing`)).status, 404);
  assert.equal((await fetch(`${baseUrl}/api/missing`)).status, 404);
});
