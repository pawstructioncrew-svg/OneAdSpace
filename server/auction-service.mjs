import { createHash, randomUUID } from 'node:crypto';
import { addUtcDays, getUtcDayAtHour, getUtcDayEnd, getUtcDayKey } from './date.mjs';
import { AppError } from './errors.mjs';
import { getDailyQuestion } from './questions.mjs';
import { normalizeVisitorId, validateBidInput, validateVoteInput } from './validation.mjs';

/** @typedef {import('./types.d.mts').AppConfig} AppConfig */
/** @typedef {import('./types.d.mts').Bid} Bid */
/** @typedef {import('./types.d.mts').DailyAd} DailyAd */
/** @typedef {import('./types.d.mts').PersistedState} PersistedState */
/** @typedef {import('./types.d.mts').PublicState} PublicState */
/** @typedef {import('./store.mjs').JsonStore<PersistedState>} StateStore */

/** @param {string} dayKey @param {AppConfig} config @returns {DailyAd} */
function createHouseAd(dayKey, config) {
  return {
    date: dayKey,
    brandName: config.houseAd.brandName,
    headline: config.houseAd.headline,
    destinationUrl: config.houseAd.destinationUrl,
    amountCents: null,
    wonAt: null,
  };
}

/** @param {AppConfig} config @param {Date} [date] @returns {PersistedState} */
export function createInitialState(config, date = new Date()) {
  const dayKey = getUtcDayKey(date);
  return {
    schemaVersion: config.stateSchemaVersion,
    revision: 0,
    currentAd: createHouseAd(dayKey, config),
    auction: {
      targetDate: addUtcDays(dayKey, 1),
      openedAt: date.toISOString(),
      bids: [],
    },
    history: [],
    polls: {},
  };
}

export class AuctionService {
  /** @type {StateStore} */
  #store;
  /** @type {AppConfig} */
  #config;
  /** @type {() => Date} */
  #now;

  /** @param {{ store: StateStore, config: AppConfig, now?: () => Date }} options */
  constructor({ store, config, now = () => new Date() }) {
    this.#store = store;
    this.#config = config;
    this.#now = now;
  }

  /** @param {string | null} [visitorId] @returns {Promise<PublicState>} */
  async getPublicState(visitorId = null) {
    const now = this.#now();
    return this.#store.transact((state) => {
      const changed = this.#rollOver(state, now);
      return {
        changed,
        value: this.#toPublicState(state, now, visitorId),
      };
    });
  }

  /** @param {unknown} input @returns {Promise<PublicState>} */
  async placeBid(input) {
    const bidInput = validateBidInput(input, this.#config.fields);
    const now = this.#now();

    return this.#store.transact((state) => {
      this.#rollOver(state, now);
      const closesAt = new Date(
        getUtcDayAtHour(getUtcDayKey(now), this.#config.auction.closeHourUtc),
      );
      if (now >= closesAt) {
        throw new AppError('This auction is no longer accepting bids.', {
          code: 'AUCTION_CLOSED',
          status: 409,
        });
      }
      const highestBid = this.#getHighestBid(state.auction.bids);
      const minimumBidCents = highestBid
        ? highestBid.amountCents + this.#config.auction.minimumIncrementCents
        : this.#config.auction.startingBidCents;

      if (bidInput.amountCents < minimumBidCents) {
        throw new AppError(`The minimum bid is ${minimumBidCents} cents.`, {
          code: 'BID_TOO_LOW',
          status: 409,
          details: { minimumBidCents },
        });
      }
      if (bidInput.amountCents > this.#config.auction.maximumBidCents) {
        throw new AppError('The bid exceeds the maximum accepted amount.', {
          code: 'BID_TOO_HIGH',
          status: 400,
          details: { maximumBidCents: this.#config.auction.maximumBidCents },
        });
      }

      state.auction.bids.push({
        id: randomUUID(),
        ...bidInput,
        placedAt: now.toISOString(),
      });
      state.revision += 1;

      return {
        changed: true,
        value: this.#toPublicState(state, now, null),
      };
    });
  }

  /** @param {unknown} input @param {unknown} visitorId @returns {Promise<PublicState>} */
  async castVote(input, visitorId) {
    const { optionId } = validateVoteInput(input);
    const normalizedVisitorId = normalizeVisitorId(visitorId, this.#config.fields);
    if (!normalizedVisitorId) {
      throw new AppError('A valid visitor ID is required to vote.', {
        code: 'VISITOR_ID_REQUIRED',
        status: 400,
      });
    }

    const now = this.#now();
    const dayKey = getUtcDayKey(now);
    const question = this.#getQuestion(dayKey);
    if (!question.options.some((option) => option.id === optionId)) {
      throw new AppError('That option does not belong to today’s question.', {
        code: 'INVALID_OPTION',
        status: 400,
      });
    }

    const voterHash = this.#hashVisitor(normalizedVisitorId);
    return this.#store.transact((state) => {
      this.#rollOver(state, now);
      const poll = state.polls[dayKey] ?? {
        questionId: question.id,
        answers: Object.fromEntries(question.options.map((option) => [option.id, 0])),
        voters: {},
      };

      if (poll.questionId !== question.id) {
        throw new Error(`Persisted poll question does not match configured question for ${dayKey}.`);
      }
      if (poll.voters[voterHash]) {
        throw new AppError('You have already voted in today’s pulse.', {
          code: 'ALREADY_VOTED',
          status: 409,
        });
      }

      poll.answers[optionId] += 1;
      poll.voters[voterHash] = optionId;
      state.polls[dayKey] = poll;
      state.revision += 1;

      return {
        changed: true,
        value: this.#toPublicState(state, now, normalizedVisitorId),
      };
    });
  }

  /** @param {PersistedState} state @param {Date} now */
  #rollOver(state, now) {
    const today = getUtcDayKey(now);
    let changed = false;

    while (state.auction.targetDate <= today) {
      const completedAuction = state.auction;
      const winner = this.#getHighestBid(completedAuction.bids);

      state.currentAd = winner
        ? {
            date: completedAuction.targetDate,
            brandName: winner.brandName,
            headline: winner.headline,
            destinationUrl: winner.destinationUrl,
            amountCents: winner.amountCents,
            wonAt: winner.placedAt,
          }
        : createHouseAd(completedAuction.targetDate, this.#config);

      state.history.push({
        date: completedAuction.targetDate,
        openedAt: completedAuction.openedAt,
        closedAt: `${completedAuction.targetDate}T00:00:00.000Z`,
        bidCount: completedAuction.bids.length,
        winner: winner ? { ...winner } : null,
      });
      state.history = state.history.slice(-this.#config.auction.historyLimit);
      state.auction = {
        targetDate: addUtcDays(completedAuction.targetDate, 1),
        openedAt: now.toISOString(),
        bids: [],
      };
      state.revision += 1;
      changed = true;
    }

    if (state.currentAd.date !== today) {
      state.currentAd = createHouseAd(today, this.#config);
      state.revision += 1;
      changed = true;
    }

    const oldestRetainedDay = addUtcDays(today, -this.#config.poll.retentionDays);
    for (const dayKey of Object.keys(state.polls)) {
      if (dayKey < oldestRetainedDay) {
        delete state.polls[dayKey];
        state.revision += 1;
        changed = true;
      }
    }

    return changed;
  }

  /** @param {PersistedState} state @param {Date} now @param {string | null} visitorId @returns {PublicState} */
  #toPublicState(state, now, visitorId) {
    const today = getUtcDayKey(now);
    const question = this.#getQuestion(today);
    const poll = state.polls[today];
    const highestBid = this.#getHighestBid(state.auction.bids);
    const minimumBidCents = highestBid
      ? highestBid.amountCents + this.#config.auction.minimumIncrementCents
      : this.#config.auction.startingBidCents;
    const normalizedVisitorId = normalizeVisitorId(visitorId, this.#config.fields);
    const voterHash = normalizedVisitorId ? this.#hashVisitor(normalizedVisitorId) : null;
    const selectedOptionId = voterHash && poll ? (poll.voters[voterHash] ?? null) : null;
    const lastSale = [...state.history].reverse().find((entry) => entry.winner !== null) ?? null;
    const lastWinner = lastSale?.winner ?? null;
    const closesAt = getUtcDayAtHour(today, this.#config.auction.closeHourUtc);
    const publishAt = getUtcDayEnd(today);

    return {
      revision: state.revision,
      serverTime: now.toISOString(),
      currentAd: { ...state.currentAd },
      auction: {
        targetDate: state.auction.targetDate,
        closesAt,
        publishAt,
        status: now.toISOString() < closesAt ? 'open' : 'awaiting_payment',
        highestBidCents: highestBid?.amountCents ?? null,
        leaderBrandName: highestBid?.brandName ?? null,
        minimumBidCents,
        bidCount: state.auction.bids.length,
        activity: [...state.auction.bids]
          .reverse()
          .slice(0, this.#config.auction.publicActivityLimit)
          .map((bid) => ({
            id: bid.id,
            brandName: bid.brandName,
            amountCents: bid.amountCents,
            placedAt: bid.placedAt,
          })),
      },
      pulse: {
        date: today,
        questionId: question.id,
        prompt: question.prompt,
        options: question.options.map((option) => ({
          ...option,
          votes: poll?.answers[option.id] ?? 0,
        })),
        totalVotes: poll
          ? Object.values(poll.answers).reduce((total, votes) => total + votes, 0)
          : 0,
        selectedOptionId,
      },
      proof: {
        completedAuctions: state.history.length,
        lastSale:
          lastSale && lastWinner
            ? {
                date: lastSale.date,
                brandName: lastWinner.brandName,
                amountCents: lastWinner.amountCents,
              }
            : null,
      },
      config: {
        currency: this.#config.auction.currency,
        locale: this.#config.auction.locale,
        startingBidCents: this.#config.auction.startingBidCents,
        minimumIncrementCents: this.#config.auction.minimumIncrementCents,
        maximumBidCents: this.#config.auction.maximumBidCents,
        timezone: this.#config.auction.timezone,
        fields: { ...this.#config.fields },
      },
    };
  }

  /** @param {string} dayKey */
  #getQuestion(dayKey) {
    return getDailyQuestion(this.#config, dayKey);
  }

  /** @param {Bid[]} bids @returns {Bid | null} */
  #getHighestBid(bids) {
    /** @type {Bid | null} */
    let highest = null;
    for (const bid of bids) {
      if (!highest || bid.amountCents > highest.amountCents) highest = bid;
    }
    return highest;
  }

  /** @param {string} visitorId */
  #hashVisitor(visitorId) {
    return createHash('sha256')
      .update(`${this.#config.poll.voterSalt}:${visitorId}`)
      .digest('hex');
  }
}
