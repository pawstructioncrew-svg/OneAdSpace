import test from 'node:test';
import assert from 'node:assert/strict';
import { APP_CONFIG } from '../server/config.mjs';
import { getDailyQuestion } from '../server/questions.mjs';
import { SupabaseAuctionService } from '../server/supabase-service.mjs';

/** @typedef {import('../server/types.d.mts').PlatformConfig} PlatformConfig */

const NOW = new Date('2026-08-19T12:00:00.000Z');
const VISITOR_ID = 'visitor_supabase_123456789';
const DAILY_QUESTION = getDailyQuestion(APP_CONFIG, '2026-08-19');

/** @returns {PlatformConfig} */
/** @param {'disabled' | 'sandbox' | 'mainnet'} [mode] @returns {PlatformConfig} */
function createPlatformConfig(mode = 'sandbox') {
  return {
    supabaseUrl: 'https://project.supabase.co',
    supabaseSecretKey: 'server-secret-key-that-is-never-sent-to-the-browser',
    voterHashSalt: 'test-voter-hash-salt-longer-than-thirty-two-characters',
    paymentsMode: mode,
    cronSecret: 'cron-secret',
    tron: {
      recipientAddress: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
      usdtContract: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
      apiOrigin: 'https://api.trongrid.io',
      apiKey: 'api-key',
      explorerOrigin: 'https://tronscan.org',
    },
  };
}

function databaseState(status = 'open') {
  return {
    revision: 7,
    serverTime: NOW.toISOString(),
    currentAd: {
      date: '2026-08-19',
      brandName: 'One Ad Space',
      headline: 'Waiting for one idea.',
      destinationUrl: '#auction',
      amountCents: null,
      wonAt: null,
    },
    auction: {
      targetDate: '2026-08-20',
      closesAt: '2026-08-19T23:00:00.000Z',
      publishAt: '2026-08-20T00:00:00.000Z',
      status,
      highestBidCents: 12_500,
      leaderBrandName: 'Signal Works',
      minimumBidCents: 17_500,
      bidCount: 1,
      activity: [],
    },
    pulse: {
      date: '2026-08-19',
      questionId: 'ignored-by-server-decoration',
      counts: { [DAILY_QUESTION.options[0].id]: 3 },
      totalVotes: 3,
      selectedOptionId: null,
    },
    proof: { completedAuctions: 0, lastSale: null },
    settlement:
      status === 'awaiting_payment'
        ? {
            bidId: '00000000-0000-4000-8000-000000000001',
            status,
            round: 1,
            amountCents: 12_500,
            deadline: '2026-08-19T23:45:00.000Z',
            slotDate: '2026-08-20',
            transactionHash: null,
            verifiedAt: null,
          }
        : null,
  };
}

/** @param {(name: string, parameters?: any) => Promise<{ data: any, error: any }>} handler */
function createMockClient(handler) {
  return /** @type {any} */ ({
    rpc: handler,
    from: () => ({ select: () => ({ limit: async () => ({ data: [{ revision: 1 }], error: null }) }) }),
  });
}

test('Supabase public state maps pulse data and exposes no server secret', async () => {
  const client = createMockClient(async (/** @type {string} */ name) => {
    assert.equal(name, 'oas_public_state');
    return { data: databaseState(), error: null };
  });
  const service = new SupabaseAuctionService({
    client,
    platformConfig: createPlatformConfig(),
    appConfig: APP_CONFIG,
    now: () => new Date(NOW),
    paymentVerifier: /** @type {any} */ ({}),
  });

  const state = await service.getPublicState(VISITOR_ID);
  assert.equal(state.pulse.totalVotes, 3);
  assert.equal(
    state.pulse.options.reduce(
      (/** @type {number} */ sum, /** @type {{ votes: number }} */ option) => sum + option.votes,
      0,
    ),
    3,
  );
  assert.equal(JSON.stringify(state).includes('server-secret-key'), false);
  assert.equal(state.config.paymentsMode, 'sandbox');
});

test('Supabase bid RPC receives hashes instead of raw visitor identity', async () => {
  /** @type {Array<{ name: string, parameters: any }>} */
  const calls = [];
  const client = createMockClient(async (/** @type {string} */ name, /** @type {any} */ parameters) => {
    calls.push({ name, parameters });
    if (name === 'oas_place_bid') return { data: { bidId: 'bid' }, error: null };
    return { data: databaseState(), error: null };
  });
  const service = new SupabaseAuctionService({
    client,
    platformConfig: createPlatformConfig(),
    appConfig: APP_CONFIG,
    now: () => new Date(NOW),
    paymentVerifier: /** @type {any} */ ({}),
  });

  await service.placeBid(
    {
      brandName: 'Signal Works',
      headline: 'A single message built to be remembered.',
      contactEmail: 'private@signal.example',
      destinationUrl: 'https://signal.example/',
      amountCents: 20_000,
      acceptedTerms: true,
    },
    { visitorId: VISITOR_ID, clientAddress: '203.0.113.7' },
  );

  const bidCall = calls.find((call) => call.name === 'oas_place_bid');
  assert.ok(bidCall);
  assert.equal(bidCall.parameters.p_bidder_hash.length, 64);
  assert.equal(bidCall.parameters.p_bidder_hash.includes(VISITOR_ID), false);
  assert.equal(bidCall.parameters.p_actor_hash.length, 64);
});

test('settlement verifies the transfer before atomically claiming payment', async () => {
  /** @type {Array<{ name: string, parameters: any }>} */
  const calls = [];
  const client = createMockClient(async (/** @type {string} */ name, /** @type {any} */ parameters) => {
    calls.push({ name, parameters });
    if (name === 'oas_public_state') return { data: databaseState('awaiting_payment'), error: null };
    if (name === 'oas_claim_payment') return { data: 8, error: null };
    throw new Error(`Unexpected RPC ${name}`);
  });
  /** @type {any} */
  let verifierInput;
  const service = new SupabaseAuctionService({
    client,
    platformConfig: createPlatformConfig(),
    appConfig: APP_CONFIG,
    now: () => new Date(NOW),
    paymentVerifier: {
      verify: async (input) => {
        verifierInput = input;
        return {
          transactionHash: 'sandbox-claim',
          fromAddress: 'payer',
          toAddress: 'recipient',
          amountMicroUsdt: String(input.expectedAmountMicroUsdt),
          blockTimestamp: '2026-08-19T23:01:00.000Z',
          raw: { confirmed: true },
        };
      },
    },
  });

  await service.verifyPayment({ transactionHash: '' }, { visitorId: VISITOR_ID });
  assert.equal(verifierInput.expectedAmountMicroUsdt, 125_000_000n);
  const claim = calls.find((call) => call.name === 'oas_claim_payment');
  assert.ok(claim);
  assert.equal(claim.parameters.p_amount_micro_usdt, '125000000');
  assert.equal(claim.parameters.p_network, 'sandbox');
});
