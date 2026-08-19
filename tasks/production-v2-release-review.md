# OneAdSpace production V2 independent release review

Date: 2026-08-19

## Product and settlement

**Verdict: approved for sandbox deployment; mainnet remains operator-gated.**

- One scarce placement and one next-day auction remain the only commercial inventory.
- The prior midnight-close contradiction is resolved: bidding ends at 23:00 UTC, the leader has 45 minutes, and the runner-up has the final 15 minutes.
- Ads publish only from a database `paid` state; an unpaid auction falls back to the honest house slot and never creates a fake sale.
- The browser that placed the offered bid receives private settlement details through its HMAC visitor identity; other browsers see only public settlement status.

## Payment and chain verification

**Verdict: approved after address and attribution hardening.**

- Direct wallet was selected, so a transaction hash—not amount alone—is the payment identifier.
- Mainnet verification requires a confirmed account TRC-20 record, configured USDT contract, checksum-valid recipient, exact integer amount, block time after close, and an unused tx hash.
- The app has no signing, private-key, seed, refund, or withdrawal capability.
- Initial address validation checked only shape; it was replaced with full TRON Base58Check validation and rejects the USDT contract itself as a recipient.
- Sandbox invokes the same database claim/winner transition but creates no address and moves no funds.

## Supabase data and privacy

**Verdict: approved subject to applying the migration to an operator project.**

- Postgres functions lock the auction row before calculating and inserting a bid.
- RLS is enabled on every table. Anonymous grants are revoked from bids, contacts, payments, votes, and rate limits.
- Realtime exposes only `oas_public_events`, whose payloads contain no contact, destination-before-publication, visitor hash, wallet claim, or raw chain payload.
- Transaction hashes and bid payment rows are unique.
- Losing bidder contact is erased at completion; winner contact after 30 days; public events after seven days.
- SQL is parsed by the PostgreSQL parser and each PL/pgSQL declaration is parsed separately in the automated gate. Execution against hosted Supabase still requires the operator-owned project.

## Scheduling and serverless architecture

**Verdict: approved after a critical scheduling correction.**

- The first V2 design used three Vercel Hobby crons. Independent review found Hobby timing is only per-hour precision, which cannot enforce 23:00/23:45 settlement windows.
- Scheduled authority was moved inside Postgres using Supabase Cron every minute.
- Every state, bid, vote, and payment path also calls the same idempotent advancement function.
- Vercel functions are stateless HTTP boundaries; Supabase is the only production authority and Realtime fan-out layer.

## Frontend, UX, and accessibility

**Verdict: approved.**

- The kinetic generative `1/1` signal gives the site a recognizable live-media identity without introducing a second ad or third-party visual dependency.
- Production Realtime uses Supabase; local development retains SSE.
- Open, closed, private winner settlement, public settlement-in-progress, disabled, sandbox, mainnet, verified, error, and receipt states are represented.
- Untrusted advertiser strings continue to use `textContent`; destination protocols remain server-validated.
- HTML validation is clean; canvas is decorative/hidden from assistive tech; focus and reduced-motion behavior remain.
- Production browser bundle is approximately 233 KB raw / 63 KB gzip in the reviewed build.

## Deployment and secrets

**Verdict: code-complete, externally blocked.**

- Vercel build fails if browser Supabase values are missing.
- Vercel API functions fail if Supabase secret configuration is missing; no JSON fallback exists in production.
- Mainnet additionally fails without explicit activation, TronGrid key, and checksum-valid receiving wallet.
- `.env.example` contains placeholders only. A repository scan found no credentials or private key material.
- The repository contains exact Supabase/Vercel deployment instructions, but this environment has no authenticated account for either provider. Therefore no truthful public URL can be claimed yet.

## Automated evidence

The release gate covers:

- ESLint and strict JSDoc type checking, including API/build files
- HTML conformance
- PostgreSQL and PL/pgSQL parsing
- Local auction/pulse/API behavior
- 23:00 local close behavior
- Supabase adapter hashing/redaction/RPC mapping
- Migration RLS/grant/realtime/cron invariants
- TRC-20 success and wrong hash/token/recipient/amount/time/provider cases
- Production/mainnet fail-closed configuration
- Browser production build and runtime public-config emission
- npm high-severity audit
- health/static/state smoke tests

## Remaining external gates

1. Connect/create the operator’s Supabase project and apply the migration.
2. Connect the GitHub repository to the operator’s Vercel account and deploy the selected branch.
3. Test the complete lifecycle in sandbox on that hosted environment.
4. Obtain jurisdiction-specific legal/tax/AML/advertising review.
5. Configure only the public receiving address and server-side TronGrid key; never provide a private key.
6. Explicitly enable mainnet only after the prior gates are complete.
