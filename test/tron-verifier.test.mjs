import test from 'node:test';
import assert from 'node:assert/strict';
import { AppError } from '../server/errors.mjs';
import { SandboxTransferVerifier, TronTransferVerifier } from '../server/tron-verifier.mjs';

const TRANSACTION_HASH = 'a'.repeat(64);
const RECIPIENT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const CONTRACT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const NOT_BEFORE = new Date('2026-08-19T23:00:00.000Z');
const EXPECTED_AMOUNT = 125_000_000n;

/** @param {Record<string, unknown>} [overrides] */
function createTransfer(overrides = {}) {
  return {
    transaction_id: TRANSACTION_HASH,
    token_info: { address: CONTRACT },
    from: 'TXLAQ63Xg1NAzckPwKHvzw7CSEmLMEqcdj',
    to: RECIPIENT,
    value: String(EXPECTED_AMOUNT),
    block_timestamp: NOT_BEFORE.getTime() + 10_000,
    ...overrides,
  };
}

/** @param {Record<string, unknown> | null} transfer @param {number} [status] */
function createVerifier(transfer, status = 200) {
  return new TronTransferVerifier({
    apiOrigin: 'https://api.trongrid.io',
    apiKey: 'test-api-key',
    recipientAddress: RECIPIENT,
    usdtContract: CONTRACT,
    fetchImplementation: async (input) => {
      const url = new URL(String(input));
      assert.equal(url.searchParams.get('only_confirmed'), 'true');
      assert.equal(url.searchParams.get('contract_address'), CONTRACT);
      return new Response(JSON.stringify({ data: transfer ? [transfer] : [] }), { status });
    },
  });
}

test('TRON verifier accepts only the exact confirmed USDT transfer', async () => {
  const verified = await createVerifier(createTransfer()).verify({
    transactionHash: TRANSACTION_HASH.toUpperCase(),
    expectedAmountMicroUsdt: EXPECTED_AMOUNT,
    notBefore: NOT_BEFORE,
  });

  assert.equal(verified.transactionHash, TRANSACTION_HASH);
  assert.equal(verified.toAddress, RECIPIENT);
  assert.equal(verified.amountMicroUsdt, String(EXPECTED_AMOUNT));
});

test('TRON verifier rejects wrong amount, recipient, token, time, and unknown hashes', async () => {
  /** @type {Array<[Record<string, unknown> | null, string]>} */
  const cases = [
    [createTransfer({ value: '1' }), 'WRONG_PAYMENT_AMOUNT'],
    [createTransfer({ to: 'TXLAQ63Xg1NAzckPwKHvzw7CSEmLMEqcdj' }), 'WRONG_RECIPIENT'],
    [createTransfer({ token_info: { address: 'TXLAQ63Xg1NAzckPwKHvzw7CSEmLMEqcdj' } }), 'WRONG_TOKEN_CONTRACT'],
    [createTransfer({ block_timestamp: NOT_BEFORE.getTime() - 1 }), 'TRANSFER_TOO_EARLY'],
    [null, 'TRANSFER_NOT_CONFIRMED'],
  ];

  for (const [transfer, code] of cases) {
    await assert.rejects(
      createVerifier(transfer).verify({
        transactionHash: TRANSACTION_HASH,
        expectedAmountMicroUsdt: EXPECTED_AMOUNT,
        notBefore: NOT_BEFORE,
      }),
      (error) => error instanceof AppError && error.code === code,
    );
  }
});

test('TRON verifier fails closed on malformed hashes and provider errors', async () => {
  await assert.rejects(
    createVerifier(createTransfer()).verify({
      transactionHash: 'not-a-hash',
      expectedAmountMicroUsdt: EXPECTED_AMOUNT,
      notBefore: NOT_BEFORE,
    }),
    (error) => error instanceof AppError && error.code === 'INVALID_TRANSACTION_HASH',
  );

  await assert.rejects(
    createVerifier(null, 503).verify({
      transactionHash: TRANSACTION_HASH,
      expectedAmountMicroUsdt: EXPECTED_AMOUNT,
      notBefore: NOT_BEFORE,
    }),
    (error) => error instanceof AppError && error.code === 'CHAIN_PROVIDER_UNAVAILABLE',
  );
});

test('sandbox verifier moves no funds and produces a unique claim identifier', async () => {
  const verified = await new SandboxTransferVerifier().verify({
    transactionHash: '',
    expectedAmountMicroUsdt: EXPECTED_AMOUNT,
    notBefore: NOT_BEFORE,
  });
  assert.match(verified.transactionHash, /^sandbox-/);
  assert.equal(verified.amountMicroUsdt, String(EXPECTED_AMOUNT));
  assert.deepEqual(verified.raw, { mode: 'sandbox' });
});
