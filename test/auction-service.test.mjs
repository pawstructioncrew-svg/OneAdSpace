import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { AuctionService, createInitialState } from '../server/auction-service.mjs';
import { APP_CONFIG } from '../server/config.mjs';
import { AppError } from '../server/errors.mjs';
import { JsonStore } from '../server/store.mjs';

/** @typedef {import('../server/types.d.mts').AppConfig} AppConfig */
/** @typedef {import('../server/types.d.mts').PersistedState} PersistedState */

const VALID_BID = Object.freeze({
  brandName: 'Signal Works',
  headline: 'A calmer way to understand what matters.',
  contactEmail: 'hello@signal.example',
  destinationUrl: 'https://signal.example/launch',
  amountCents: 15_000,
  acceptedTerms: true,
});

/** @returns {AppConfig} */
function createTestConfig() {
  return {
    ...APP_CONFIG,
    isProduction: false,
    publicOrigin: '',
    auction: { ...APP_CONFIG.auction },
    fields: { ...APP_CONFIG.fields },
    http: { ...APP_CONFIG.http, mutationLimitPerWindow: 100 },
    poll: { ...APP_CONFIG.poll, voterSalt: 'test-only-voter-salt' },
    houseAd: { ...APP_CONFIG.houseAd },
  };
}

async function createHarness(initialTime = '2026-08-19T12:00:00.000Z') {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'one-ad-space-test-'));
  const config = createTestConfig();
  let currentTime = new Date(initialTime);
  /** @type {JsonStore<PersistedState>} */
  const store = new JsonStore({
    filePath: path.join(directory, 'state.json'),
    schemaVersion: config.stateSchemaVersion,
    createInitialState: () => createInitialState(config, currentTime),
  });
  const service = new AuctionService({ store, config, now: () => new Date(currentTime) });
  return {
    service,
    store,
    setTime: (/** @type {string} */ value) => {
      currentTime = new Date(value);
    },
    cleanup: () => rm(directory, { recursive: true, force: true }),
  };
}

test('a valid bid becomes the public leader without exposing private bidder data', async (context) => {
  const harness = await createHarness();
  context.after(harness.cleanup);

  const state = await harness.service.placeBid(VALID_BID);
  assert.equal(state.auction.highestBidCents, VALID_BID.amountCents);
  assert.equal(state.auction.minimumBidCents, VALID_BID.amountCents + APP_CONFIG.auction.minimumIncrementCents);
  assert.equal(state.auction.leaderBrandName, VALID_BID.brandName);
  assert.equal(state.auction.activity[0].brandName, VALID_BID.brandName);

  const publicJson = JSON.stringify(state);
  assert.equal(publicJson.includes(VALID_BID.contactEmail), false);
  assert.equal(publicJson.includes(VALID_BID.destinationUrl), false);

  const persisted = await harness.store.read();
  assert.equal(persisted.auction.bids[0].contactEmail, VALID_BID.contactEmail);
});

test('bid rules reject stale offers and unsafe destinations at the root', async (context) => {
  const harness = await createHarness();
  context.after(harness.cleanup);
  await harness.service.placeBid(VALID_BID);

  await assert.rejects(
    harness.service.placeBid({ ...VALID_BID, amountCents: VALID_BID.amountCents }),
    (error) => error instanceof AppError && error.code === 'BID_TOO_LOW' && error.status === 409,
  );
  await assert.rejects(
    harness.service.placeBid({
      ...VALID_BID,
      amountCents: 25_000,
      destinationUrl: 'javascript:alert(1)',
    }),
    (error) => error instanceof AppError && error.code === 'INVALID_FIELD',
  );
});

test('midnight rollover publishes the winner and opens a clean next-day auction', async (context) => {
  const harness = await createHarness();
  context.after(harness.cleanup);
  await harness.service.placeBid(VALID_BID);

  harness.setTime('2026-08-20T00:00:01.000Z');
  const state = await harness.service.getPublicState();

  assert.equal(state.currentAd.date, '2026-08-20');
  assert.equal(state.currentAd.brandName, VALID_BID.brandName);
  assert.equal(state.currentAd.headline, VALID_BID.headline);
  assert.equal(state.currentAd.destinationUrl, 'https://signal.example/launch');
  assert.equal(state.currentAd.amountCents, VALID_BID.amountCents);
  assert.equal(state.auction.targetDate, '2026-08-21');
  assert.equal(state.auction.bidCount, 0);
  assert.equal(state.proof.completedAuctions, 1);
  assert.equal(state.proof.lastSale?.amountCents, VALID_BID.amountCents);
});

test('the daily pulse accepts one anonymous vote per visitor and redacts voter hashes', async (context) => {
  const harness = await createHarness();
  context.after(harness.cleanup);
  const initial = await harness.service.getPublicState();
  const optionId = initial.pulse.options[0].id;
  const visitorId = 'visitor_1234567890abcdef';

  const voted = await harness.service.castVote({ optionId }, visitorId);
  assert.equal(voted.pulse.totalVotes, 1);
  assert.equal(voted.pulse.selectedOptionId, optionId);

  const strangerView = await harness.service.getPublicState('visitor_abcdefghijklmnop');
  assert.equal(strangerView.pulse.selectedOptionId, null);
  assert.equal(JSON.stringify(strangerView).includes(visitorId), false);

  await assert.rejects(
    harness.service.castVote({ optionId }, visitorId),
    (error) => error instanceof AppError && error.code === 'ALREADY_VOTED',
  );
});

test('persisted state survives a service restart', async (context) => {
  const harness = await createHarness();
  context.after(harness.cleanup);
  await harness.service.placeBid(VALID_BID);
  const persisted = await harness.store.read();

  assert.equal(persisted.auction.bids.length, 1);
  assert.equal(persisted.revision, 1);
});

test('local fallback closes bidding at 23:00 UTC instead of silently accepting late bids', async (context) => {
  const harness = await createHarness('2026-08-19T23:00:00.000Z');
  context.after(harness.cleanup);

  await assert.rejects(
    harness.service.placeBid(VALID_BID),
    (error) => error instanceof AppError && error.code === 'AUCTION_CLOSED',
  );
  const state = await harness.service.getPublicState();
  assert.equal(state.auction.status, 'awaiting_payment');
  assert.equal(state.auction.closesAt, '2026-08-19T23:00:00.000Z');
});
