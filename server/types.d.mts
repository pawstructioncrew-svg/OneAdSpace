export interface PollOption {
  id: string;
  label: string;
}

export interface PollQuestion {
  id: string;
  prompt: string;
  options: PollOption[];
}

export interface FieldLimits {
  brandMinimumLength: number;
  brandMaximumLength: number;
  headlineMinimumLength: number;
  headlineMaximumLength: number;
  emailMaximumLength: number;
  urlMaximumLength: number;
  visitorIdMinimumLength: number;
  visitorIdMaximumLength: number;
}

export interface PlatformConfig {
  supabaseUrl: string;
  supabaseSecretKey: string;
  voterHashSalt: string;
  paymentsMode: 'disabled' | 'sandbox' | 'mainnet';
  cronSecret: string;
  tron: {
    recipientAddress: string;
    usdtContract: string;
    apiOrigin: string;
    apiKey: string;
    explorerOrigin: string;
  };
}

export interface VerifiedTransfer {
  transactionHash: string;
  fromAddress: string;
  toAddress: string;
  amountMicroUsdt: string;
  blockTimestamp: string;
  raw: Record<string, unknown>;
}

export interface PaymentVerifier {
  verify(input: {
    transactionHash: string;
    expectedAmountMicroUsdt: bigint;
    notBefore: Date;
  }): Promise<VerifiedTransfer>;
}

export interface AppConfig {
  appName: string;
  host: string;
  port: number;
  environment: string;
  isProduction: boolean;
  publicOrigin: string;
  trustProxy: boolean;
  rootDirectory: string;
  publicDirectory: string;
  dataFile: string;
  stateSchemaVersion: number;
  auction: {
    currency: string;
    locale: string;
    startingBidCents: number;
    minimumIncrementCents: number;
    maximumBidCents: number;
    historyLimit: number;
    publicActivityLimit: number;
    closeHourUtc: number;
    winnerSettlementMinutes: number;
    runnerUpSettlementMinutes: number;
    timezone: string;
  };
  fields: FieldLimits;
  http: {
    jsonBodyLimitBytes: number;
    rateLimitWindowMs: number;
    mutationLimitPerWindow: number;
    sseHeartbeatMs: number;
    shutdownTimeoutMs: number;
  };
  poll: {
    questions: PollQuestion[];
    retentionDays: number;
    voterSalt: string;
  };
  houseAd: {
    brandName: string;
    headline: string;
    destinationUrl: string;
  };
}

export interface BidInput {
  brandName: string;
  headline: string;
  contactEmail: string;
  destinationUrl: string;
  amountCents: number;
}

export interface Bid extends BidInput {
  id: string;
  placedAt: string;
}

export interface DailyAd {
  date: string;
  brandName: string;
  headline: string;
  destinationUrl: string;
  amountCents: number | null;
  wonAt: string | null;
}

export interface AuctionRecord {
  targetDate: string;
  openedAt: string;
  bids: Bid[];
}

export interface HistoryRecord {
  date: string;
  openedAt: string;
  closedAt: string;
  bidCount: number;
  winner: Bid | null;
}

export interface PollRecord {
  questionId: string;
  answers: Record<string, number>;
  voters: Record<string, string>;
}

export interface PersistedState {
  schemaVersion: number;
  revision: number;
  currentAd: DailyAd;
  auction: AuctionRecord;
  history: HistoryRecord[];
  polls: Record<string, PollRecord>;
}

export interface PublicState {
  revision: number;
  serverTime: string;
  currentAd: DailyAd;
  auction: {
    targetDate: string;
    closesAt: string;
    publishAt?: string;
    status?: string;
    highestBidCents: number | null;
    leaderBrandName: string | null;
    minimumBidCents: number;
    bidCount: number;
    activity: Array<{
      id: string;
      brandName: string;
      amountCents: number;
      placedAt: string;
    }>;
  };
  pulse: {
    date: string;
    questionId: string;
    prompt: string;
    options: Array<PollOption & { votes: number }>;
    totalVotes: number;
    selectedOptionId: string | null;
  };
  proof: {
    completedAuctions: number;
    lastSale: null | {
      date: string;
      brandName: string;
      amountCents: number;
    };
  };
  config: {
    currency: string;
    locale: string;
    startingBidCents: number;
    minimumIncrementCents: number;
    maximumBidCents: number;
    timezone: string;
    fields: FieldLimits;
  };
}
