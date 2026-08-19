# OneAdSpace production V2 plan

## Goal

Ship OneAdSpace as a Vercel-hosted, Supabase-backed live auction with an extraordinary editorial/exchange interface and verifiable direct-wallet USDT TRC-20 winner settlement.

## Out of scope / external gates

- Creating or taking control of the operator’s Vercel, Supabase, TronGrid, wallet, domain registrar, or legal entity accounts
- Receiving private wallet keys, seed phrases, API keys, or platform passwords in chat or Git
- Enabling mainnet USDT collection before the operator explicitly accepts jurisdiction, tax, AML/sanctions, and crypto-payment obligations
- Purchasing a paid custom domain; the first public URL will use Vercel’s free `.vercel.app` subdomain
- Custody, automatic refunds, or sending blockchain transactions from the application

## Senior review roles and decision record

| Domain owner | Assignment | Concern raised | Resolution |
| --- | --- | --- | --- |
| Product / auction design | Scarcity and settlement rules | A midnight close leaves no time to settle before the next ad day | Close at 23:00 UTC; leader gets 45 minutes, runner-up gets the final 15 minutes |
| Payments / blockchain | Direct USDT TRC-20 verification | A shared wallet cannot attribute equal payments by amount alone | Winner submits tx hash; verify confirmed USDT contract event, recipient, exact amount, time window, and uniqueness through TronGrid |
| Data architecture | Atomic bidding and rollover | Serverless instances cannot own auction state | Move authority to Postgres transactions/RPC; Supabase is the durable source of truth |
| Realtime engineering | Live browser updates | Vercel function duration makes long-lived SSE a poor fit | Publish sanitized database events and subscribe through Supabase Realtime |
| Security / privacy | RLS, secrets, bidder identity | Service-role data and bidder contacts must never reach the browser | Deny direct private-table access, expose only sanitized events/state, keep service credentials server-only, hash visitor IDs |
| Legal / operations | Mainnet payment gate | Stablecoin payment does not remove operating-jurisdiction obligations | Default to sandbox/disabled mode; production config must explicitly enable mainnet and pass strict validation |
| Brand / experience | Distinctive professional interface | A standard auction dashboard is not newsworthy | Build a kinetic “one signal” identity: generative live field, editorial typography, single-ad stage, transparent settlement timeline |
| QA / release | Verifiable production readiness | External credentials are unavailable in this workspace | Test SQL contracts structurally, API logic with adapters, chain verification fixtures, build output, local fallback, and deployment config; report account connection as the only URL blocker |

## Architecture

```text
Vercel static frontend
  ├─ Supabase Realtime subscription (sanitized public_events only)
  └─ /api/* Vercel Functions
        ├─ Supabase service client (server only)
        ├─ Postgres RPC for atomic bid/vote/auction transitions
        └─ TronGrid read-only verification (mainnet feature flag)

Supabase Postgres
  ├─ auctions / bids / ads / payments / pulse_votes (private, RLS denied)
  ├─ public_events (anonymous SELECT + Realtime only)
  ├─ Supabase Cron → idempotent advancement every minute
  └─ SECURITY DEFINER functions with explicit grants and locked search_path
```

Local development keeps the existing JSON-backed Node server as a credential-free fallback. Production fails closed if Supabase variables are absent; it never silently falls back to local files.

## Ordered implementation

- [x] 1. Add Vercel build/runtime configuration, environment contract, and production fail-closed validation.
- [x] 2. Add idempotent Supabase migration: tables, indexes, constraints, RLS, grants, Realtime publication, atomic bid/vote/state/settlement RPC functions, and bootstrap data.
- [x] 3. Add Supabase server adapter and Vercel API functions for public state, bids, pulse votes, settlement status, tx verification, health, and scheduled auction advancement.
- [x] 4. Add direct TRC-20 verifier with dependency injection, confirmed-transfer checks, exact six-decimal arithmetic, recipient/contract/time/tx uniqueness checks, and no signing capability.
- [x] 5. Replace browser SSE in production with Supabase Realtime; retain local SSE fallback and add winner-specific settlement UI, tx submission, payment deadline, and explorer receipt.
- [x] 6. Elevate the visual system with a generative signal canvas, stronger single-ad stage, live exchange choreography, responsive motion, accessible reduced-motion fallback, and complete navigation/actions.
- [x] 7. Add Supabase/Vercel setup instructions, deployment button/config, SQL migration workflow, secret handling, mainnet activation checklist, and custom-domain path.
- [x] 8. Expand unit/integration tests for server adapters, auction payment transitions, TRC-20 verification, privacy, feature flags, build output, and existing local mode.
- [x] 9. Run lint, typecheck, tests, production build, HTML validation, SQL/PLpgSQL parsing, npm audit, local smoke, fail-closed Vercel build validation, diff check/stat, and independent release review; iterate until clean.
- [x] 10. Commit and push only to `arena/01a01b80-oneadspace`; record live deployment as an operator-owned external gate until Vercel and Supabase are connected without sharing secrets in chat.

## Key risks and mitigations

1. **Two bids race at the same amount** — row lock/advisory lock inside a single Postgres function computes and inserts against the latest leader.
2. **Forged payment claim** — never trust client amount/status; query confirmed TronGrid transfer data and compare all invariants server-side.
3. **Reused transaction** — unique normalized tx hash plus database constraint and transactional verification record.
4. **Shared-wallet ambiguity** — tx hash is the payment identifier; amount alone is never accepted as proof.
5. **Missed scheduled invocation** — Supabase Cron advances inside Postgres every minute, and every state-changing/read API also calls the same idempotent function.
6. **Service-role leak** — only Vercel functions read it; browser receives publishable Supabase key and sanitized event rows.
7. **Free-tier limitations** — document cold/usage limits and keep deployment portable; database remains authoritative across function instances.
8. **Illegal activation** — mainnet requires explicit environment activation and wallet/network variables; disabled mode presents no payable address.

## Definition of done

- Production code uses Supabase, not JSON state, and fails closed when Supabase configuration is missing.
- Public clients cannot select bidder contacts, payment internals, or service credentials.
- Concurrent bids are serialized and minimum increments are enforced by Postgres.
- Auction closes at 23:00 UTC, offers settlement in order, and publishes only a confirmed payer at 00:00 UTC.
- A TRC-20 claim is accepted only after confirmed USDT transfer verification to the configured wallet.
- Connected browsers refresh from Supabase Realtime without Vercel SSE.
- Local mode remains fully testable without credentials.
- The interface communicates one ad, live scarcity, settlement state, and trust evidence at every breakpoint.
- Automated gates are clean; the sole remaining deployment blocker, if any, is explicitly the operator-owned account connection.
