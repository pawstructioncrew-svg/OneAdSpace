import { createHash, createHmac } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { APP_CONFIG } from './config.mjs';
import { getUtcDayKey } from './date.mjs';
import { AppError } from './errors.mjs';
import { readPlatformConfig } from './platform-config.mjs';
import { getDailyQuestion } from './questions.mjs';
import { SandboxTransferVerifier, TronTransferVerifier } from './tron-verifier.mjs';
import { normalizeVisitorId, validateBidInput, validateVoteInput } from './validation.mjs';

/** @typedef {import('@supabase/supabase-js').SupabaseClient} SupabaseClient */
/** @typedef {import('./types.d.mts').AppConfig} AppConfig */
/** @typedef {import('./types.d.mts').PaymentVerifier} PaymentVerifier */
/** @typedef {import('./types.d.mts').PlatformConfig} PlatformConfig */
/** @typedef {import('./types.d.mts').PollQuestion} PollQuestion */

/** @param {{ message?: string } | null | undefined} error @returns {never} */
function throwDatabaseError(error) {
  const message = error?.message ?? 'Database operation failed.';
  /** @type {Array<[string, string, number]>} */
  const mappings = [
    ['BID_TOO_LOW:', 'BID_TOO_LOW', 409],
    ['BID_TOO_HIGH:', 'BID_TOO_HIGH', 400],
    ['AUCTION_CLOSED', 'AUCTION_CLOSED', 409],
    ['RATE_LIMITED', 'RATE_LIMITED', 429],
    ['ALREADY_VOTED', 'ALREADY_VOTED', 409],
    ['SETTLEMENT_NOT_FOUND', 'SETTLEMENT_NOT_FOUND', 404],
    ['SETTLEMENT_EXPIRED', 'SETTLEMENT_EXPIRED', 409],
    ['TRANSACTION_ALREADY_USED', 'TRANSACTION_ALREADY_USED', 409],
    ['WRONG_PAYMENT_AMOUNT', 'WRONG_PAYMENT_AMOUNT', 409],
    ['TRANSFER_TOO_EARLY', 'TRANSFER_TOO_EARLY', 409],
    ['INVALID_BID_FIELDS', 'INVALID_BID_FIELDS', 400],
  ];
  const mapping = mappings.find(([needle]) => message.includes(needle));
  if (mapping) {
    const [, code, status] = mapping;
    const numericDetail = message.match(/:(\d+)/)?.[1];
    throw new AppError(
      code === 'BID_TOO_LOW'
        ? 'Another bidder moved first. Refresh the minimum and try again.'
        : code === 'RATE_LIMITED'
          ? 'Too many requests. Please wait before trying again.'
          : code === 'ALREADY_VOTED'
            ? 'You have already voted in today’s pulse.'
            : code === 'AUCTION_CLOSED'
              ? 'This auction is no longer accepting bids.'
              : 'The request could not be completed in the current auction state.',
      {
        code,
        status,
        ...(numericDetail ? { details: { value: Number(numericDetail) } } : {}),
      },
    );
  }
  throw new Error(`Supabase RPC failed: ${message}`);
}

/** @param {PlatformConfig} platformConfig */
function createDefaultClient(platformConfig) {
  return createClient(platformConfig.supabaseUrl, platformConfig.supabaseSecretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { 'X-Client-Info': 'one-ad-space-server' } },
  });
}

export class SupabaseAuctionService {
  /** @type {SupabaseClient} */
  #client;
  /** @type {PlatformConfig} */
  #platformConfig;
  /** @type {AppConfig} */
  #appConfig;
  /** @type {() => Date} */
  #now;
  /** @type {PaymentVerifier} */
  #paymentVerifier;

  /** @param {{ client: SupabaseClient, platformConfig: PlatformConfig, appConfig?: AppConfig, now?: () => Date, paymentVerifier: PaymentVerifier }} options */
  constructor({ client, platformConfig, appConfig = APP_CONFIG, now = () => new Date(), paymentVerifier }) {
    this.#client = client;
    this.#platformConfig = platformConfig;
    this.#appConfig = appConfig;
    this.#now = now;
    this.#paymentVerifier = paymentVerifier;
  }

  /** @param {unknown} [visitorId] */
  async getPublicState(visitorId = null) {
    const now = this.#now();
    const dayKey = getUtcDayKey(now);
    const question = getDailyQuestion(this.#appConfig, dayKey);
    const visitorHash = this.#hashVisitor(visitorId);
    const { data, error } = await this.#client.rpc('oas_public_state', {
      p_visitor_hash: visitorHash,
      p_question_id: question.id,
      p_now: now.toISOString(),
      p_house_brand: this.#appConfig.houseAd.brandName,
      p_house_headline: this.#appConfig.houseAd.headline,
      p_house_url: this.#appConfig.houseAd.destinationUrl,
      p_starting_bid_cents: this.#appConfig.auction.startingBidCents,
      p_increment_cents: this.#appConfig.auction.minimumIncrementCents,
      p_activity_limit: this.#appConfig.auction.publicActivityLimit,
    });
    if (error) throwDatabaseError(error);
    return this.#decorateState(data, question);
  }

  /** @param {unknown} input @param {{ visitorId: unknown, clientAddress: string }} context */
  async placeBid(input, { visitorId, clientAddress }) {
    const bid = validateBidInput(input, this.#appConfig.fields);
    const visitorHash = this.#requireVisitorHash(visitorId);
    const actorHash = this.#hashActor(visitorHash, clientAddress);
    const now = this.#now();
    const { error } = await this.#client.rpc('oas_place_bid', {
      p_brand_name: bid.brandName,
      p_headline: bid.headline,
      p_destination_url: bid.destinationUrl,
      p_contact_email: bid.contactEmail,
      p_amount_cents: bid.amountCents,
      p_bidder_hash: visitorHash,
      p_actor_hash: actorHash,
      p_starting_bid_cents: this.#appConfig.auction.startingBidCents,
      p_increment_cents: this.#appConfig.auction.minimumIncrementCents,
      p_maximum_bid_cents: this.#appConfig.auction.maximumBidCents,
      p_rate_limit: this.#appConfig.http.mutationLimitPerWindow,
      p_rate_window_seconds: Math.round(this.#appConfig.http.rateLimitWindowMs / 1_000),
      p_now: now.toISOString(),
    });
    if (error) throwDatabaseError(error);
    return this.getPublicState(visitorId);
  }

  /** @param {unknown} input @param {{ visitorId: unknown, clientAddress: string }} context */
  async castVote(input, { visitorId, clientAddress }) {
    const { optionId } = validateVoteInput(input);
    const visitorHash = this.#requireVisitorHash(visitorId);
    const now = this.#now();
    const question = getDailyQuestion(this.#appConfig, getUtcDayKey(now));
    if (!question.options.some((option) => option.id === optionId)) {
      throw new AppError('That option does not belong to today’s question.', {
        code: 'INVALID_OPTION',
        status: 400,
      });
    }

    const { error } = await this.#client.rpc('oas_cast_vote', {
      p_question_id: question.id,
      p_option_id: optionId,
      p_voter_hash: visitorHash,
      p_actor_hash: this.#hashActor(visitorHash, clientAddress),
      p_rate_limit: this.#appConfig.http.mutationLimitPerWindow,
      p_rate_window_seconds: Math.round(this.#appConfig.http.rateLimitWindowMs / 1_000),
      p_now: now.toISOString(),
    });
    if (error) throwDatabaseError(error);
    return this.getPublicState(visitorId);
  }

  /** @param {any} input @param {{ visitorId: unknown }} context */
  async verifyPayment(input, { visitorId }) {
    const visitorHash = this.#requireVisitorHash(visitorId);
    const state = await this.getPublicState(visitorId);
    const settlement = state.settlement;
    if (!settlement || settlement.status !== 'awaiting_payment') {
      throw new AppError('There is no payable winning bid for this browser.', {
        code: 'SETTLEMENT_NOT_FOUND',
        status: 404,
      });
    }
    if (this.#platformConfig.paymentsMode === 'disabled') {
      throw new AppError('USDT settlement is not enabled for this deployment.', {
        code: 'PAYMENTS_DISABLED',
        status: 503,
      });
    }

    const transactionHash = typeof input?.transactionHash === 'string' ? input.transactionHash : '';
    const expectedAmountMicroUsdt = BigInt(settlement.amountCents) * 10_000n;
    const verified = await this.#paymentVerifier.verify({
      transactionHash,
      expectedAmountMicroUsdt,
      notBefore: new Date(state.auction.closesAt),
    });
    const now = this.#now();
    const { error } = await this.#client.rpc('oas_claim_payment', {
      p_bid_id: settlement.bidId,
      p_bidder_hash: visitorHash,
      p_transaction_hash: verified.transactionHash,
      p_network: this.#platformConfig.paymentsMode === 'mainnet' ? 'tron-mainnet' : 'sandbox',
      p_amount_micro_usdt: verified.amountMicroUsdt,
      p_from_address: verified.fromAddress,
      p_to_address: verified.toAddress,
      p_block_timestamp: verified.blockTimestamp,
      p_verification_payload: verified.raw,
      p_now: now.toISOString(),
    });
    if (error) throwDatabaseError(error);
    return this.getPublicState(visitorId);
  }

  async advance() {
    const { data, error } = await this.#client.rpc('oas_advance_auctions', {
      p_now: this.#now().toISOString(),
    });
    if (error) throwDatabaseError(error);
    return { transitions: data };
  }

  async health() {
    const { error } = await this.#client.from('oas_settings').select('revision').limit(1);
    if (error) throwDatabaseError(error);
    return { status: 'ok', database: 'supabase', payments: this.#platformConfig.paymentsMode };
  }

  /** @param {any} databaseState @param {PollQuestion} question */
  #decorateState(databaseState, question) {
    const counts = databaseState.pulse?.counts ?? {};
    const settlement = databaseState.settlement
      ? {
          ...databaseState.settlement,
          mode: this.#platformConfig.paymentsMode,
          network: 'USDT · TRC-20',
          recipientAddress:
            this.#platformConfig.paymentsMode === 'mainnet'
              ? this.#platformConfig.tron.recipientAddress
              : null,
          amountUsdt: (databaseState.settlement.amountCents / 100).toFixed(2),
          explorerUrl:
            databaseState.settlement.transactionHash && this.#platformConfig.paymentsMode === 'mainnet'
              ? `${this.#platformConfig.tron.explorerOrigin}/#/transaction/${databaseState.settlement.transactionHash}`
              : null,
        }
      : null;

    return {
      ...databaseState,
      pulse: {
        date: databaseState.pulse.date,
        questionId: question.id,
        prompt: question.prompt,
        options: question.options.map((option) => ({
          ...option,
          votes: Number(counts[option.id] ?? 0),
        })),
        totalVotes: Number(databaseState.pulse.totalVotes ?? 0),
        selectedOptionId: databaseState.pulse.selectedOptionId ?? null,
      },
      settlement,
      config: {
        currency: this.#appConfig.auction.currency,
        locale: this.#appConfig.auction.locale,
        startingBidCents: this.#appConfig.auction.startingBidCents,
        minimumIncrementCents: this.#appConfig.auction.minimumIncrementCents,
        maximumBidCents: this.#appConfig.auction.maximumBidCents,
        timezone: this.#appConfig.auction.timezone,
        fields: { ...this.#appConfig.fields },
        paymentsMode: this.#platformConfig.paymentsMode,
      },
    };
  }

  /** @param {unknown} visitorId */
  #requireVisitorHash(visitorId) {
    const hash = this.#hashVisitor(visitorId);
    if (!hash) {
      throw new AppError('A valid visitor ID is required.', {
        code: 'VISITOR_ID_REQUIRED',
        status: 400,
      });
    }
    return hash;
  }

  /** @param {unknown} visitorId */
  #hashVisitor(visitorId) {
    const normalized = normalizeVisitorId(visitorId, this.#appConfig.fields);
    if (!normalized) return null;
    return createHmac('sha256', this.#platformConfig.voterHashSalt).update(normalized).digest('hex');
  }

  /** @param {string} visitorHash @param {string} clientAddress */
  #hashActor(visitorHash, clientAddress) {
    return createHash('sha256').update(`${visitorHash}:${clientAddress || 'unknown'}`).digest('hex');
  }
}

export function createProductionService() {
  const platformConfig = readPlatformConfig();
  const client = createDefaultClient(platformConfig);
  const paymentVerifier =
    platformConfig.paymentsMode === 'mainnet'
      ? new TronTransferVerifier({
          ...platformConfig.tron,
          fetchImplementation: fetch,
        })
      : new SandboxTransferVerifier();
  return new SupabaseAuctionService({ client, platformConfig, paymentVerifier });
}
