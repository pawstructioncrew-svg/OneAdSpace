# OneAdSpace

**One site. One ad. One day.**

OneAdSpace is a radically scarce media product: the page contains one commercial placement, and tomorrow’s entire slot is awarded through one live auction. Bidding closes at 23:00 UTC, the leader receives a private USDT settlement window, and only a confirmed payer becomes the next day’s ad.

## Production architecture

```text
Vercel (.vercel.app + API functions)
       │
       ├── Supabase Postgres — atomic auction authority
       ├── Supabase Realtime — sanitized live events
       └── TronGrid — read-only confirmed USDT TRC-20 verification
```

Production does not use browser state or a Vercel process as auction authority. Postgres row locks serialize concurrent bids and payment claims. Bidder email, bidder hashes, unpublished URLs, payment payloads, and Supabase server credentials are never exposed through public state or Realtime.

## Product capabilities

- One ad rendered for each UTC day
- Live, server-authoritative bidding for tomorrow’s slot
- 23:00 UTC close, 45-minute leader settlement, 15-minute runner-up fallback
- Direct-wallet USDT TRC-20 settlement without private-key custody
- Confirmed transaction, contract, recipient, exact amount, timestamp, and uniqueness verification
- Supabase Postgres persistence and Realtime browser refresh
- One anonymous Daily Internet Pulse response per browser/day
- Database-backed rate limits, RLS, least-privilege grants, and private-data redaction
- Vercel deployment config and free HTTPS subdomain; minute-precise Supabase Cron advancement
- Credential-free local fallback for development and tests
- Kinetic generative “one signal” visual identity with reduced-motion support
- Honest empty state with no invented sales, audience, or bidder numbers

## Local development

Requirements: Node.js 22 or newer.

```bash
npm install
npm run dev
```

Open [http://localhost:4173](http://localhost:4173). Local mode builds the same browser bundle but uses the JSON-backed Node adapter and SSE, so no external credentials are needed. Runtime state is stored in ignored `.data/` files.

```bash
npm run build      # bundle browser assets into dist/
npm run lint       # ESLint
npm run typecheck  # strict JS/JSDoc checking
npm run validate:sql # PostgreSQL + PL/pgSQL parser validation
npm test           # build + Node unit/integration tests
npm run check      # full automated gate
```

## Deploy and obtain the URL

Follow **[Production deployment: Supabase + Vercel](docs/deployment.md)**.

The required operator steps are:

1. Create/link a Supabase project and apply the included migration.
2. Import this GitHub repository into Vercel.
3. Set Supabase variables in Vercel without sharing secrets in chat or Git.
4. Deploy to receive the free HTTPS `.vercel.app` URL.
5. Test settlement in `sandbox` mode.
6. Configure a public TRON receiving address and server-only TronGrid key only when mainnet activation is legally and operationally approved.

This workspace has GitHub authentication but no connected Supabase or Vercel account, so code can be pushed here but an operator-owned live URL cannot be created until those accounts are connected.

## Settlement modes

| Mode | Behavior |
| --- | --- |
| `disabled` | No receiving address or payable action is exposed |
| `sandbox` | Full winner/payment/database state machine, but no funds move |
| `mainnet` | Confirmed USDT TRC-20 transfers are verified through TronGrid |

Mainnet fails closed unless Supabase secrets, voter salt, TronGrid key, a checksum-valid receiving address, and `LEGAL_MAINNET_ACKNOWLEDGED=true` are present. This flag is an operational guard, not a substitute for legal advice.

See [Auction and settlement lifecycle](docs/auction-lifecycle.md) for exact state transitions and verification invariants.

## Supabase security model

The migration in [`supabase/migrations`](supabase/migrations/202608190001_one_ad_space.sql) enables RLS on every table and revokes anonymous access to auctions, bids, ads, payments, pulse identities, and rate limits. Anonymous clients can only select sanitized rows from `oas_public_events` for Realtime fan-out. Mutations run through server-held Supabase credentials and tightly granted `SECURITY DEFINER` functions with an empty search path.

Contact retention is bounded: losing bidder email is removed when the auction completes; winner email is removed after 30 days. Public events are retained for seven days.

## Repository map

```text
api/                         Vercel production functions
public/                      Source HTML, CSS, and browser module
scripts/build.mjs            Browser bundle + public runtime config
server/supabase-service.mjs  Production Supabase adapter
server/tron-verifier.mjs     Read-only TRC-20 verification
server/                      Local fallback and shared validation
supabase/migrations/         Schema, RLS, RPC, state machine, Realtime
vercel.json                  Build, security headers, and API functions
test/                        Local, production-adapter, payment, and HTTP tests
tasks/                       Plans and independent reviews
```

## Commercial and legal boundary

Selling placement on an operator-owned page can still constitute advertising/service activity. Stablecoin settlement does not remove incorporation, tax, AML/sanctions, advertising, consumer, or payment-law obligations. Obtain jurisdiction-specific advice before enabling mainnet. The application deliberately defaults to no real-money collection.
