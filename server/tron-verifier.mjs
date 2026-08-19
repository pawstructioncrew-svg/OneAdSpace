import { randomUUID } from 'node:crypto';
import { AppError } from './errors.mjs';
import { PLATFORM_CONSTANTS } from './platform-config.mjs';

/** @typedef {import('./types.d.mts').VerifiedTransfer} VerifiedTransfer */
/** @typedef {{ transaction_id?: unknown, token_info?: { address?: unknown }, to?: unknown, from?: unknown, value?: unknown, block_timestamp?: unknown }} TronTransfer */

/** @param {unknown} value */
function normalizeTronAddress(value) {
  return typeof value === 'string' ? value.trim() : '';
}

export class TronTransferVerifier {
  /** @type {string} */
  #apiOrigin;
  /** @type {string} */
  #apiKey;
  /** @type {string} */
  #recipientAddress;
  /** @type {string} */
  #usdtContract;
  /** @type {typeof fetch} */
  #fetch;

  /** @param {{ apiOrigin: string, apiKey: string, recipientAddress: string, usdtContract: string, fetchImplementation?: typeof fetch }} options */
  constructor({ apiOrigin, apiKey, recipientAddress, usdtContract, fetchImplementation = fetch }) {
    this.#apiOrigin = apiOrigin;
    this.#apiKey = apiKey;
    this.#recipientAddress = recipientAddress;
    this.#usdtContract = usdtContract;
    this.#fetch = fetchImplementation;
  }

  /** @param {{ transactionHash: string, expectedAmountMicroUsdt: bigint, notBefore: Date }} input @returns {Promise<VerifiedTransfer>} */
  async verify({ transactionHash, expectedAmountMicroUsdt, notBefore }) {
    const normalizedHash = transactionHash.trim().toLowerCase();
    if (!PLATFORM_CONSTANTS.txHashPattern.test(normalizedHash)) {
      throw new AppError('Enter a valid 64-character TRON transaction hash.', {
        code: 'INVALID_TRANSACTION_HASH',
        status: 400,
      });
    }

    const url = new URL(
      `/v1/accounts/${encodeURIComponent(this.#recipientAddress)}/transactions/trc20`,
      this.#apiOrigin,
    );
    url.searchParams.set('only_confirmed', 'true');
    url.searchParams.set('only_to', 'true');
    url.searchParams.set('contract_address', this.#usdtContract);
    url.searchParams.set('min_timestamp', String(notBefore.getTime()));
    url.searchParams.set('limit', '200');

    const response = await this.#fetch(url, {
      headers: { 'TRON-PRO-API-KEY': this.#apiKey },
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) {
      throw new AppError('TRON verification service is temporarily unavailable.', {
        code: 'CHAIN_PROVIDER_UNAVAILABLE',
        status: 503,
      });
    }

    const payload = /** @type {{ data?: TronTransfer[] }} */ (await response.json());
    if (!payload || !Array.isArray(payload.data)) {
      throw new AppError('TRON verification returned an invalid response.', {
        code: 'CHAIN_PROVIDER_INVALID_RESPONSE',
        status: 502,
      });
    }

    const transfer = payload.data.find(
      (candidate) => String(candidate.transaction_id).toLowerCase() === normalizedHash,
    );
    if (!transfer) {
      throw new AppError('That confirmed USDT transfer was not found for the receiving wallet yet.', {
        code: 'TRANSFER_NOT_CONFIRMED',
        status: 409,
      });
    }

    const tokenAddress = normalizeTronAddress(transfer.token_info?.address);
    const recipient = normalizeTronAddress(transfer.to);
    const amount = String(transfer.value ?? '');
    const blockTimestamp = Number(transfer.block_timestamp);

    if (tokenAddress !== this.#usdtContract) {
      throw new AppError('The transaction uses the wrong token contract.', {
        code: 'WRONG_TOKEN_CONTRACT',
        status: 409,
      });
    }
    if (recipient !== this.#recipientAddress) {
      throw new AppError('The transaction was sent to a different wallet.', {
        code: 'WRONG_RECIPIENT',
        status: 409,
      });
    }
    if (amount !== String(expectedAmountMicroUsdt)) {
      throw new AppError('The confirmed USDT amount does not exactly match the winning bid.', {
        code: 'WRONG_PAYMENT_AMOUNT',
        status: 409,
      });
    }
    if (!Number.isSafeInteger(blockTimestamp) || blockTimestamp < notBefore.getTime()) {
      throw new AppError('The transaction predates this settlement window.', {
        code: 'TRANSFER_TOO_EARLY',
        status: 409,
      });
    }

    return {
      transactionHash: normalizedHash,
      fromAddress: normalizeTronAddress(transfer.from),
      toAddress: recipient,
      amountMicroUsdt: amount,
      blockTimestamp: new Date(blockTimestamp).toISOString(),
      raw: /** @type {Record<string, unknown>} */ (transfer),
    };
  }
}

export class SandboxTransferVerifier {
  /** @param {{ transactionHash: string, expectedAmountMicroUsdt: bigint, notBefore: Date }} input @returns {Promise<VerifiedTransfer>} */
  async verify({ expectedAmountMicroUsdt }) {
    return {
      transactionHash: `sandbox-${randomUUID()}`,
      fromAddress: 'sandbox-payer',
      toAddress: 'sandbox-recipient',
      amountMicroUsdt: String(expectedAmountMicroUsdt),
      blockTimestamp: new Date().toISOString(),
      raw: { mode: 'sandbox' },
    };
  }
}
