import { createClient } from '@supabase/supabase-js';

const CLIENT_CONFIG = Object.freeze({
  centsPerDollar: 100,
  countdownIntervalMs: 1_000,
  toastDurationMs: 3_200,
  stateRetryMs: 4_000,
  optionKeys: ['A', 'B', 'C', 'D', 'E', 'F'],
  visitorStorageKey: 'one-ad-space-visitor-id',
  signalPointCount: 72,
  signalMaximumPixelRatio: 2,
  signalRotationMs: 18_000,
});

/**
 * @typedef {{ id: string, label: string, votes: number }} PulseOption
 * @typedef {{ supabaseUrl: string, supabasePublishableKey: string, paymentsMode: string, deployment: string }} RuntimeConfig
 * @typedef {{ bidId: string, status: string, round: number, amountCents: number, amountUsdt: string, deadline: string, slotDate: string, mode: string, network: string, recipientAddress: string | null, transactionHash: string | null, explorerUrl: string | null, verifiedAt: string | null }} Settlement
 * @typedef {{
 *   revision: number,
 *   serverTime: string,
 *   currentAd: { date: string, brandName: string, headline: string, destinationUrl: string, amountCents: number | null, wonAt: string | null },
 *   auction: { targetDate: string, closesAt: string, publishAt?: string, status?: string, highestBidCents: number | null, leaderBrandName: string | null, minimumBidCents: number, bidCount: number, activity: Array<{ id: string, brandName: string, amountCents: number, placedAt: string }> },
 *   pulse: { date: string, questionId: string, prompt: string, options: PulseOption[], totalVotes: number, selectedOptionId: string | null },
 *   proof: { completedAuctions: number, lastSale: null | { date: string, brandName: string, amountCents: number } },
 *   settlement?: Settlement | null,
 *   config: { currency: string, locale: string, startingBidCents: number, minimumIncrementCents: number, maximumBidCents: number, timezone: string, paymentsMode?: string, fields: Record<string, number> }
 * }} PublicState
 */

const runtimeConfig =
  /** @type {Window & { __ONE_AD_CONFIG__?: RuntimeConfig }} */ (window).__ONE_AD_CONFIG__ ?? {
    supabaseUrl: '',
    supabasePublishableKey: '',
    paymentsMode: 'disabled',
    deployment: 'local',
  };

class ApiError extends Error {
  /** @param {string} message @param {string} code @param {Record<string, unknown> | undefined} details */
  constructor(message, code, details) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.details = details;
  }
}

/** @template {HTMLElement} T @param {string} id @returns {T} */
function getElement(id) {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Required element #${id} is missing.`);
  return /** @type {T} */ (element);
}

const elements = {
  signalCountdown: getElement('signal-countdown'),
  adDate: getElement('ad-date'),
  adLink: getElement('ad-link'),
  adMark: getElement('ad-mark'),
  adBrand: getElement('ad-brand'),
  adHeadline: getElement('ad-headline'),
  adCta: getElement('ad-cta'),
  ledgerBid: getElement('ledger-bid'),
  ledgerLeader: getElement('ledger-leader'),
  ledgerBids: getElement('ledger-bids'),
  ledgerTime: getElement('ledger-time'),
  pulseDate: getElement('pulse-date'),
  pulseCount: getElement('pulse-count'),
  pulseQuestion: getElement('pulse-question'),
  pulseOptions: getElement('pulse-options'),
  shareButton: /** @type {HTMLButtonElement} */ (getElement('share-button')),
  clockHours: getElement('clock-hours'),
  clockMinutes: getElement('clock-minutes'),
  clockSeconds: getElement('clock-seconds'),
  auctionPrice: getElement('auction-price'),
  auctionLeader: getElement('auction-leader'),
  activityList: /** @type {HTMLOListElement} */ (getElement('bid-activity-list')),
  liveConnection: getElement('live-connection'),
  bidTargetDate: getElement('bid-target-date'),
  bidPanel: getElement('bid-panel'),
  bidForm: /** @type {HTMLFormElement} */ (getElement('bid-form')),
  brandName: /** @type {HTMLInputElement} */ (getElement('brand-name')),
  contactEmail: /** @type {HTMLInputElement} */ (getElement('contact-email')),
  headline: /** @type {HTMLInputElement} */ (getElement('headline')),
  headlineCounter: getElement('headline-counter'),
  destinationUrl: /** @type {HTMLInputElement} */ (getElement('destination-url')),
  bidAmount: /** @type {HTMLInputElement} */ (getElement('bid-amount')),
  bidMinimum: getElement('bid-minimum'),
  acceptedTerms: /** @type {HTMLInputElement} */ (getElement('accepted-terms')),
  formMessage: getElement('form-message'),
  bidSubmit: /** @type {HTMLButtonElement} */ (getElement('bid-submit')),
  settlementPanel: getElement('settlement-panel'),
  settlementKicker: getElement('settlement-kicker'),
  settlementTitle: getElement('settlement-title'),
  settlementCopy: getElement('settlement-copy'),
  settlementAmount: getElement('settlement-amount'),
  settlementAddressWrap: getElement('settlement-address-wrap'),
  settlementAddress: getElement('settlement-address'),
  settlementWarning: getElement('settlement-warning'),
  settlementHashWrap: getElement('settlement-hash-wrap'),
  transactionHash: /** @type {HTMLInputElement} */ (getElement('transaction-hash')),
  settlementMessage: getElement('settlement-message'),
  copyAddress: /** @type {HTMLButtonElement} */ (getElement('copy-address')),
  verifyPayment: /** @type {HTMLButtonElement} */ (getElement('verify-payment')),
  settlementReceipt: /** @type {HTMLAnchorElement} */ (getElement('settlement-receipt')),
  signalCanvas: /** @type {HTMLCanvasElement} */ (getElement('signal-canvas')),
  toast: getElement('toast'),
  footerYear: getElement('footer-year'),
};

/** @type {PublicState | null} */
let state = null;
let serverClockOffsetMs = 0;
let toastTimer = 0;
let rolloverRefreshStarted = false;
let votePending = false;
let paymentPending = false;
let signalAnimationFrame = 0;
const visitorId = getVisitorId();

document.documentElement.classList.remove('no-js');
document.documentElement.classList.add('js');
elements.footerYear.textContent = String(new Date().getUTCFullYear());

function getVisitorId() {
  try {
    const stored = localStorage.getItem(CLIENT_CONFIG.visitorStorageKey);
    if (stored) return stored;
    const created = crypto.randomUUID();
    localStorage.setItem(CLIENT_CONFIG.visitorStorageKey, created);
    return created;
  } catch {
    return crypto.randomUUID();
  }
}

/** @param {number} cents */
function formatMoney(cents) {
  if (!state) return '—';
  return new Intl.NumberFormat(state.config.locale, {
    style: 'currency',
    currency: state.config.currency,
    maximumFractionDigits: cents % CLIENT_CONFIG.centsPerDollar === 0 ? 0 : 2,
  }).format(cents / CLIENT_CONFIG.centsPerDollar);
}

/** @param {string} dayKey @param {'short' | 'long'} [style] */
function formatDay(dayKey, style = 'short') {
  const date = new Date(`${dayKey}T12:00:00.000Z`);
  return new Intl.DateTimeFormat('en-US', {
    month: style === 'long' ? 'long' : 'short',
    day: 'numeric',
    ...(style === 'long' ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  }).format(date);
}

/** @param {number} value */
function pad(value) {
  return String(value).padStart(2, '0');
}

/** @param {HTMLElement} element @param {string} value */
function setText(element, value) {
  element.textContent = value;
}

/** @param {PublicState} nextState */
function adoptState(nextState) {
  if (
    state?.pulse.selectedOptionId &&
    !nextState.pulse.selectedOptionId &&
    state.pulse.date === nextState.pulse.date
  ) {
    nextState.pulse.selectedOptionId = state.pulse.selectedOptionId;
  }

  if (state && nextState.revision < state.revision) return;
  state = nextState;
  serverClockOffsetMs = new Date(nextState.serverTime).getTime() - Date.now();
  renderState();
}

function renderState() {
  if (!state) return;

  renderCurrentAd();
  renderAuction();
  renderPulse();
  renderSettlement();
  configureBidForm();
  updateCountdown();
}

function renderCurrentAd() {
  if (!state) return;
  const { currentAd } = state;
  setText(elements.adDate, `${formatDay(currentAd.date)} · UTC`);
  setText(elements.adMark, currentAd.brandName.trim().at(0)?.toUpperCase() ?? '1');
  setText(elements.adBrand, currentAd.brandName);
  setText(elements.adHeadline, currentAd.headline);
  setText(elements.adCta, currentAd.amountCents === null ? 'Bid for tomorrow' : 'Visit advertiser');

  const adLink = /** @type {HTMLAnchorElement} */ (elements.adLink);
  adLink.href = currentAd.destinationUrl;
  if (currentAd.destinationUrl.startsWith('#')) {
    adLink.removeAttribute('target');
    adLink.removeAttribute('rel');
  } else {
    adLink.target = '_blank';
    adLink.rel = 'noopener sponsored';
  }
}

function renderAuction() {
  if (!state) return;
  const { auction } = state;
  const displayBid = auction.highestBidCents ?? auction.minimumBidCents;

  setText(elements.ledgerBid, formatMoney(displayBid));
  setText(
    elements.ledgerLeader,
    auction.leaderBrandName ? `${auction.leaderBrandName} leads` : 'Opening bid',
  );
  setText(elements.ledgerBids, String(auction.bidCount));
  setText(elements.auctionPrice, formatMoney(displayBid));
  const auctionStatus = auction.status ?? 'open';
  const leaderMessage =
    auctionStatus === 'awaiting_payment'
      ? 'Bidding closed · winner settlement is in progress.'
      : auctionStatus === 'paid'
        ? 'USDT confirmed · tomorrow’s ad is secured.'
        : auction.leaderBrandName
          ? `${auction.leaderBrandName} currently owns the room.`
          : 'No bids yet · opening price shown.';
  setText(elements.auctionLeader, leaderMessage);
  setText(elements.bidTargetDate, `${formatDay(auction.targetDate, 'long')} · UTC`);
  elements.bidPanel.classList.toggle('is-closed', auctionStatus !== 'open');

  elements.activityList.replaceChildren();
  if (auction.activity.length === 0) {
    const emptyItem = document.createElement('li');
    emptyItem.className = 'bid-activity__empty';
    emptyItem.textContent = 'No bids yet. The first move is yours.';
    elements.activityList.append(emptyItem);
    return;
  }

  for (const bid of auction.activity) {
    const item = document.createElement('li');
    const brand = document.createElement('strong');
    const amount = document.createElement('b');
    const time = document.createElement('time');
    brand.textContent = bid.brandName;
    amount.textContent = formatMoney(bid.amountCents);
    time.dateTime = bid.placedAt;
    time.textContent = new Intl.DateTimeFormat('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'UTC',
    }).format(new Date(bid.placedAt));
    item.append(brand, amount, time);
    elements.activityList.append(item);
  }
}

function renderPulse() {
  if (!state) return;
  const { pulse } = state;
  const hasVoted = Boolean(pulse.selectedOptionId);
  setText(elements.pulseDate, `${formatDay(pulse.date, 'long')} · UTC`);
  setText(
    elements.pulseCount,
    `${pulse.totalVotes.toLocaleString()} ${pulse.totalVotes === 1 ? 'person' : 'people'} answered`,
  );
  setText(elements.pulseQuestion, pulse.prompt);
  elements.pulseOptions.replaceChildren();

  pulse.options.forEach((option, index) => {
    const percentage = pulse.totalVotes === 0 ? 0 : Math.round((option.votes / pulse.totalVotes) * 100);
    const button = document.createElement('button');
    const bar = document.createElement('span');
    const key = document.createElement('span');
    const label = document.createElement('span');
    const percent = document.createElement('span');

    button.type = 'button';
    button.className = 'pulse-option';
    button.disabled = hasVoted || votePending;
    button.dataset.optionId = option.id;
    button.setAttribute('aria-label', hasVoted ? `${option.label}: ${percentage}%` : `Vote for ${option.label}`);
    if (option.id === pulse.selectedOptionId) button.classList.add('is-selected');

    bar.className = 'pulse-option__bar';
    bar.style.width = hasVoted ? `${percentage}%` : '0%';
    key.className = 'pulse-option__key';
    key.textContent = CLIENT_CONFIG.optionKeys[index] ?? String(index + 1);
    label.className = 'pulse-option__label';
    label.textContent = option.label;
    percent.className = 'pulse-option__percent';
    percent.textContent = hasVoted ? `${percentage}%` : '→';

    button.append(bar, key, label, percent);
    button.addEventListener('click', () => void submitVote(option.id));
    elements.pulseOptions.append(button);
  });
}

function renderSettlement() {
  if (!state) return;
  const settlement = state.settlement ?? null;
  const auctionStatus = state.auction.status ?? 'open';
  const amountContainer = elements.settlementAmount.parentElement;

  elements.bidPanel.classList.toggle('is-settling', Boolean(settlement));
  elements.bidForm.hidden = auctionStatus !== 'open' || Boolean(settlement);
  elements.settlementPanel.hidden = auctionStatus === 'open' && !settlement;
  elements.settlementMessage.classList.remove('is-visible', 'is-success');
  elements.settlementMessage.textContent = '';

  if (!settlement) {
    if (auctionStatus === 'open') return;
    setText(elements.settlementKicker, 'Auction sealed');
    setText(elements.settlementTitle, auctionStatus === 'paid' ? 'Tomorrow is claimed.' : 'Settlement in progress.');
    setText(
      elements.settlementCopy,
      auctionStatus === 'paid'
        ? 'A confirmed winner has secured tomorrow’s only ad.'
        : 'The leading bidder is inside a private payment window. The public result appears at 00:00 UTC.',
    );
    if (amountContainer) amountContainer.hidden = true;
    elements.settlementAddressWrap.hidden = true;
    elements.settlementWarning.hidden = true;
    elements.settlementHashWrap.hidden = true;
    elements.verifyPayment.hidden = true;
    elements.settlementReceipt.hidden = true;
    return;
  }

  if (amountContainer) amountContainer.hidden = false;
  setText(elements.settlementAmount, settlement.amountUsdt);
  elements.settlementReceipt.hidden = !settlement.explorerUrl;
  if (settlement.explorerUrl) elements.settlementReceipt.href = settlement.explorerUrl;

  if (settlement.status === 'paid') {
    setText(elements.settlementKicker, 'Payment confirmed');
    setText(elements.settlementTitle, 'Tomorrow is yours.');
    setText(elements.settlementCopy, 'Your USDT transfer is verified. The ad publishes automatically at 00:00 UTC.');
    elements.settlementAddressWrap.hidden = true;
    elements.settlementWarning.hidden = true;
    elements.settlementHashWrap.hidden = true;
    elements.verifyPayment.hidden = true;
    return;
  }

  setText(elements.settlementKicker, `You lead · settlement round ${settlement.round}`);
  setText(elements.settlementTitle, 'Settle your one shot.');
  setText(
    elements.settlementCopy,
    `Send the exact amount before ${new Intl.DateTimeFormat('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'UTC',
    }).format(new Date(settlement.deadline))} UTC.`,
  );
  elements.verifyPayment.hidden = false;
  elements.verifyPayment.disabled = paymentPending || settlement.mode === 'disabled';

  if (settlement.mode === 'mainnet' && settlement.recipientAddress) {
    elements.settlementAddressWrap.hidden = false;
    elements.settlementWarning.hidden = false;
    elements.settlementHashWrap.hidden = false;
    setText(elements.settlementAddress, settlement.recipientAddress);
    setText(elements.settlementWarning, 'Only send the exact amount as USDT on TRC-20. Other networks cannot be credited.');
    const label = elements.verifyPayment.querySelector('span');
    if (label) label.textContent = paymentPending ? 'Checking TronGrid…' : 'Verify on-chain payment';
    return;
  }

  elements.settlementAddressWrap.hidden = true;
  elements.settlementHashWrap.hidden = true;
  elements.settlementWarning.hidden = false;
  const label = elements.verifyPayment.querySelector('span');
  if (settlement.mode === 'sandbox') {
    setText(elements.settlementWarning, 'Sandbox mode: no funds move. Use the verifier to simulate a confirmed transfer.');
    if (label) label.textContent = paymentPending ? 'Confirming sandbox…' : 'Simulate confirmed payment';
  } else {
    setText(elements.settlementWarning, 'Mainnet settlement is disabled for this deployment. No payment address is exposed.');
    if (label) label.textContent = 'Payments disabled';
  }
}

function configureBidForm() {
  if (!state) return;
  const { fields } = state.config;
  elements.brandName.minLength = fields.brandMinimumLength;
  elements.brandName.maxLength = fields.brandMaximumLength;
  elements.headline.minLength = fields.headlineMinimumLength;
  elements.headline.maxLength = fields.headlineMaximumLength;
  elements.contactEmail.maxLength = fields.emailMaximumLength;
  elements.destinationUrl.maxLength = fields.urlMaximumLength;

  const minimumDollars = state.auction.minimumBidCents / CLIENT_CONFIG.centsPerDollar;
  const incrementDollars = state.config.minimumIncrementCents / CLIENT_CONFIG.centsPerDollar;
  const maximumDollars = state.config.maximumBidCents / CLIENT_CONFIG.centsPerDollar;
  elements.bidAmount.min = String(minimumDollars);
  elements.bidAmount.step = String(incrementDollars);
  elements.bidAmount.max = String(maximumDollars);
  elements.bidAmount.placeholder = minimumDollars.toLocaleString(state.config.locale);
  if (document.activeElement !== elements.bidAmount && Number(elements.bidAmount.value) < minimumDollars) {
    elements.bidAmount.value = String(minimumDollars);
  }
  setText(elements.bidMinimum, `Minimum next bid: ${formatMoney(state.auction.minimumBidCents)}`);
  updateHeadlineCounter();
}

function updateCountdown() {
  if (!state) return;
  const auctionStatus = state.auction.status ?? 'open';
  const countdownTarget =
    auctionStatus === 'open'
      ? state.auction.closesAt
      : state.settlement?.status === 'awaiting_payment'
        ? state.settlement.deadline
        : state.auction.publishAt ?? state.auction.closesAt;
  const remainingMs = Math.max(
    0,
    new Date(countdownTarget).getTime() - (Date.now() + serverClockOffsetMs),
  );
  const totalSeconds = Math.floor(remainingMs / CLIENT_CONFIG.countdownIntervalMs);
  const hours = Math.floor(totalSeconds / (60 * 60));
  const minutes = Math.floor((totalSeconds % (60 * 60)) / 60);
  const seconds = totalSeconds % 60;

  setText(elements.clockHours, pad(hours));
  setText(elements.clockMinutes, pad(minutes));
  setText(elements.clockSeconds, pad(seconds));
  setText(elements.ledgerTime, `${pad(hours)}h ${pad(minutes)}m`);
  const countdownPhase = auctionStatus === 'open' ? 'to close' : 'to publish';
  setText(elements.signalCountdown, `${pad(hours)}:${pad(minutes)}:${pad(seconds)} ${countdownPhase} · UTC`);

  if (remainingMs === 0 && !rolloverRefreshStarted) {
    rolloverRefreshStarted = true;
    window.setTimeout(() => void loadState(), CLIENT_CONFIG.countdownIntervalMs);
  }
}

function updateHeadlineCounter() {
  const maximum = state?.config.fields.headlineMaximumLength ?? elements.headline.maxLength;
  setText(elements.headlineCounter, `${elements.headline.value.length} / ${maximum}`);
}

/** @param {string} message @param {'error' | 'success'} [kind] */
function showFormMessage(message, kind = 'error') {
  elements.formMessage.textContent = message;
  elements.formMessage.classList.toggle('is-success', kind === 'success');
  elements.formMessage.classList.add('is-visible');
}

function hideFormMessage() {
  elements.formMessage.classList.remove('is-visible', 'is-success');
  elements.formMessage.textContent = '';
}

/** @param {string} message */
function showToast(message) {
  window.clearTimeout(toastTimer);
  elements.toast.textContent = message;
  elements.toast.classList.add('is-visible');
  toastTimer = window.setTimeout(() => {
    elements.toast.classList.remove('is-visible');
  }, CLIENT_CONFIG.toastDurationMs);
}

/** @param {string} path @param {unknown} body @returns {Promise<PublicState>} */
async function postJson(path, body) {
  const response = await fetch(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Visitor-Id': visitorId,
    },
    body: JSON.stringify(body),
  });
  const payload = await response.json();
  if (!response.ok) {
    throw new ApiError(
      payload.error?.message ?? 'The request could not be completed.',
      payload.error?.code ?? 'REQUEST_FAILED',
      payload.error?.details,
    );
  }
  return payload;
}

async function loadState() {
  try {
    const response = await fetch('/api/state', {
      headers: { 'X-Visitor-Id': visitorId },
    });
    if (!response.ok) throw new Error(`State request failed with ${response.status}.`);
    adoptState(await response.json());
    rolloverRefreshStarted = false;
  } catch (error) {
    console.error(error);
    showToast('Live data is temporarily unavailable. Retrying…');
    window.setTimeout(() => void loadState(), CLIENT_CONFIG.stateRetryMs);
  }
}

/** @param {string} optionId */
async function submitVote(optionId) {
  if (votePending || state?.pulse.selectedOptionId) return;
  votePending = true;
  renderPulse();

  try {
    adoptState(await postJson('/api/pulse/votes', { optionId }));
    showToast('Your voice is in. Here’s how the internet answered.');
  } catch (error) {
    if (error instanceof ApiError && error.code === 'ALREADY_VOTED') {
      await loadState();
      showToast('This browser has already joined today’s pulse.');
    } else {
      console.error(error);
      showToast(error instanceof Error ? error.message : 'Your vote could not be recorded.');
    }
  } finally {
    votePending = false;
    renderPulse();
  }
}

/** @param {SubmitEvent} event */
async function submitBid(event) {
  event.preventDefault();
  hideFormMessage();
  if (!state) {
    showFormMessage('Live auction data is not ready yet.');
    return;
  }
  if (!elements.bidForm.reportValidity()) return;

  const dollarAmount = Number(elements.bidAmount.value);
  const amountCents = Math.round(dollarAmount * CLIENT_CONFIG.centsPerDollar);
  if (!Number.isSafeInteger(amountCents) || amountCents < state.auction.minimumBidCents) {
    showFormMessage(`Enter at least ${formatMoney(state.auction.minimumBidCents)}.`);
    elements.bidAmount.focus();
    return;
  }

  elements.bidSubmit.disabled = true;
  const submitLabel = elements.bidSubmit.querySelector('span');
  if (submitLabel) submitLabel.textContent = 'Placing bid…';

  try {
    const nextState = await postJson('/api/bids', {
      brandName: elements.brandName.value,
      contactEmail: elements.contactEmail.value,
      headline: elements.headline.value,
      destinationUrl: elements.destinationUrl.value,
      amountCents,
      acceptedTerms: elements.acceptedTerms.checked,
    });
    adoptState(nextState);
    elements.bidForm.reset();
    configureBidForm();
    showFormMessage('Bid accepted—you are the live leader for tomorrow.', 'success');
    showToast('Your bid is live. You currently own tomorrow.');
  } catch (error) {
    console.error(error);
    if (error instanceof ApiError && error.code === 'BID_TOO_LOW') {
      await loadState();
      showFormMessage(`Another bidder moved first. The new minimum is ${formatMoney(state.auction.minimumBidCents)}.`);
    } else {
      showFormMessage(error instanceof Error ? error.message : 'Your bid could not be placed.');
    }
  } finally {
    elements.bidSubmit.disabled = false;
    if (submitLabel) submitLabel.textContent = 'Place live bid';
  }
}

async function verifySettlementPayment() {
  if (!state?.settlement || paymentPending) return;
  paymentPending = true;
  renderSettlement();

  try {
    const nextState = await postJson('/api/payments/verify', {
      transactionHash: elements.transactionHash.value.trim(),
    });
    paymentPending = false;
    adoptState(nextState);
    showToast('USDT confirmed on-chain. Tomorrow’s one ad is secured.');
  } catch (error) {
    console.error(error);
    paymentPending = false;
    renderSettlement();
    elements.settlementMessage.textContent =
      error instanceof Error ? error.message : 'The transfer could not be verified.';
    elements.settlementMessage.classList.add('is-visible');
  }
}

async function copySettlementAddress() {
  const address = state?.settlement?.recipientAddress;
  if (!address) return;
  try {
    await navigator.clipboard.writeText(address);
    showToast('TRON receiving address copied.');
  } catch (error) {
    console.error(error);
    showToast('The receiving address could not be copied.');
  }
}

async function sharePulse() {
  if (!state) return;
  const shareData = {
    title: 'The Daily Internet Pulse',
    text: `${state.pulse.prompt} Add your one answer to today’s internet pulse.`,
    url: `${window.location.origin}/#pulse`,
  };

  try {
    if (navigator.share) {
      await navigator.share(shareData);
    } else {
      await navigator.clipboard.writeText(`${shareData.text} ${shareData.url}`);
      showToast('Today’s pulse link copied.');
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return;
    console.error(error);
    showToast('The share link could not be copied.');
  }
}

/** @param {string} label @param {'connected' | 'delayed'} status */
function setLiveConnection(label, status) {
  const labelNode = elements.liveConnection.lastChild;
  if (labelNode) labelNode.textContent = ` ${label}`;
  elements.liveConnection.classList.toggle('is-connected', status === 'connected');
  elements.liveConnection.classList.toggle('is-delayed', status === 'delayed');
}

function connectLiveUpdates() {
  if (runtimeConfig.supabaseUrl && runtimeConfig.supabasePublishableKey) {
    const supabase = createClient(runtimeConfig.supabaseUrl, runtimeConfig.supabasePublishableKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    supabase
      .channel('one-ad-space-public-feed')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'oas_public_events' },
        () => void loadState(),
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') setLiveConnection('Supabase live', 'connected');
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setLiveConnection('Reconnecting', 'delayed');
        }
      });
    return;
  }

  const events = new EventSource(`/api/events?visitorId=${encodeURIComponent(visitorId)}`);
  events.addEventListener('state', (event) => {
    try {
      adoptState(JSON.parse(event.data));
      setLiveConnection('Local live', 'connected');
    } catch (error) {
      console.error('Invalid live update.', error);
    }
  });
  events.addEventListener('error', () => setLiveConnection('Reconnecting', 'delayed'));
}

function startSignalCanvas() {
  const canvas = elements.signalCanvas;
  const context = canvas.getContext('2d');
  if (!context) return;
  const drawingContext = context;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function resize() {
    const bounds = canvas.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, CLIENT_CONFIG.signalMaximumPixelRatio);
    canvas.width = Math.max(1, Math.round(bounds.width * ratio));
    canvas.height = Math.max(1, Math.round(bounds.height * ratio));
    drawingContext.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  /** @param {number} timestamp */
  function draw(timestamp) {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const centerX = width * 0.54;
    const centerY = height * 0.48;
    const baseRadius = Math.min(width, height) * 0.31;
    const rotation = (timestamp % CLIENT_CONFIG.signalRotationMs) / CLIENT_CONFIG.signalRotationMs;
    const activity = Math.min(1, (state?.auction.bidCount ?? 0) / 12);

    drawingContext.clearRect(0, 0, width, height);
    drawingContext.lineWidth = 0.7;
    drawingContext.strokeStyle = 'rgba(23, 23, 19, 0.18)';
    drawingContext.beginPath();

    for (let index = 0; index < CLIENT_CONFIG.signalPointCount; index += 1) {
      const progress = index / CLIENT_CONFIG.signalPointCount;
      const angle = progress * Math.PI * 6 + rotation * Math.PI * 2;
      const pulse = Math.sin(angle * 2.3 + timestamp / 1_900) * (8 + activity * 13);
      const radius = baseRadius * (0.22 + progress * 0.86) + pulse;
      const x = centerX + Math.cos(angle) * radius * 1.18;
      const y = centerY + Math.sin(angle) * radius * 0.72;

      if (index === 0) drawingContext.moveTo(x, y);
      else drawingContext.lineTo(x, y);
    }
    drawingContext.stroke();

    for (let index = 0; index < CLIENT_CONFIG.signalPointCount; index += 1) {
      const progress = index / CLIENT_CONFIG.signalPointCount;
      const angle = progress * Math.PI * 6 + rotation * Math.PI * 2;
      const radius = baseRadius * (0.22 + progress * 0.86);
      const x = centerX + Math.cos(angle) * radius * 1.18;
      const y = centerY + Math.sin(angle) * radius * 0.72;
      const pointRadius = index % 9 === 0 ? 4.2 : index % 3 === 0 ? 2 : 1.1;
      drawingContext.beginPath();
      drawingContext.fillStyle = index % 9 === 0 ? '#ff6138' : index % 3 === 0 ? '#7062f0' : '#171713';
      drawingContext.arc(x, y, pointRadius, 0, Math.PI * 2);
      drawingContext.fill();
    }

    drawingContext.beginPath();
    drawingContext.fillStyle = '#d9ff43';
    drawingContext.strokeStyle = '#171713';
    drawingContext.lineWidth = 1;
    drawingContext.arc(centerX, centerY, 19 + activity * 9, 0, Math.PI * 2);
    drawingContext.fill();
    drawingContext.stroke();
    drawingContext.fillStyle = '#171713';
    drawingContext.font = '900 11px ui-sans-serif, sans-serif';
    drawingContext.textAlign = 'center';
    drawingContext.textBaseline = 'middle';
    drawingContext.fillText('1/1', centerX, centerY + 0.5);

    if (!reducedMotion) signalAnimationFrame = window.requestAnimationFrame(draw);
  }

  resize();
  if (reducedMotion) draw(0);
  else signalAnimationFrame = window.requestAnimationFrame(draw);
  window.addEventListener('resize', resize, { passive: true });
}

function observeReveals() {
  const reveals = document.querySelectorAll('.reveal');
  if (!('IntersectionObserver' in window)) {
    reveals.forEach((element) => element.classList.add('is-visible'));
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      }
    },
    { threshold: 0.12 },
  );
  reveals.forEach((element) => observer.observe(element));
}

elements.headline.addEventListener('input', updateHeadlineCounter);
elements.bidForm.addEventListener('submit', (event) => void submitBid(event));
elements.shareButton.addEventListener('click', () => void sharePulse());
elements.verifyPayment.addEventListener('click', () => void verifySettlementPayment());
elements.copyAddress.addEventListener('click', () => void copySettlementAddress());
window.setInterval(updateCountdown, CLIENT_CONFIG.countdownIntervalMs);
window.addEventListener('pagehide', () => window.cancelAnimationFrame(signalAnimationFrame), { once: true });

observeReveals();
startSignalCanvas();
void loadState();
connectLiveUpdates();
