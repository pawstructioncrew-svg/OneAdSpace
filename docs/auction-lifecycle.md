# Auction and settlement lifecycle

All deadlines are UTC and Postgres is the sole authority.

```text
00:00                         23:00               23:45              00:00
  │                             │                   │                  │
  ├─ bidding open ──────────────┤                   │                  │
  │                             ├─ leader offered ──┤                  │
  │                             │   45 min USDT     ├─ runner-up ─────┤
  │                             │                   │   final 15 min   ├─ publish paid ad
  │                             │                   │                  └─ or house slot
```

## State transitions

1. **open** — bids are accepted only if they meet the current amount plus the configured increment.
2. **awaiting_payment / round 1** — the top bidder has 45 minutes. Settlement details are visible only to the browser visitor hash that placed that bid.
3. **awaiting_payment / round 2** — if round one expires, the next active bid gets the final 15 minutes.
4. **paid** — a unique, confirmed transfer has passed every server and database invariant. It waits for the UTC day boundary.
5. **published** — the paid bid becomes that date’s only ad.
6. **failed** — no bidder paid in time; the honest OneAdSpace house slot is shown and no sale is claimed.

Every transition is idempotent and protected by database row locks. Supabase Cron invokes advancement every minute inside Postgres; every state/bid/payment request also invokes it so a delayed job cannot leave stale state permanently.

## Direct-wallet verification

The winner sends the exact bid amount as USDT TRC-20 and submits the transaction hash. The server asks TronGrid for confirmed TRC-20 transfers to the configured public recipient and verifies:

- 64-character transaction hash match
- confirmed transfer record
- official configured USDT token contract
- configured receiving wallet
- exact amount in USDT’s six-decimal integer units
- block timestamp after the settlement opened
- transaction hash not previously used
- bid still belongs to the active offered visitor and has not expired

The application never receives a wallet private key and cannot transfer or refund funds.
