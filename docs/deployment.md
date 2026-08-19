# Production deployment: Supabase + Vercel

The production architecture has two operator-owned services:

- **Supabase** — Postgres authority and Realtime event fan-out
- **Vercel** — static website, same-origin API functions, HTTPS, scheduled auction advancement, and the free `.vercel.app` URL

No private key, seed phrase, Supabase secret, TronGrid key, or Vercel credential belongs in Git or chat.

## 1. Create and migrate Supabase

1. Create a Supabase project in the dashboard.
2. From your own trusted terminal, authenticate the CLI and link the project:

   ```bash
   npx supabase@latest login
   npx supabase@latest link --project-ref YOUR_PROJECT_REF
   npx supabase@latest db push
   ```

   Alternatively, copy [`supabase/migrations/202608190001_one_ad_space.sql`](../supabase/migrations/202608190001_one_ad_space.sql) into the Supabase SQL editor and run it once.
3. Confirm the migration created:
   - `oas_auctions`, `oas_bids`, `oas_ads`, `oas_payments`, and pulse/rate-limit tables
   - `oas_public_events` in the `supabase_realtime` publication
   - `one-ad-space-advance` in Supabase Cron with a one-minute schedule
   - RLS enabled on every table
   - anonymous `SELECT` only on `oas_public_events`
4. In **Project Settings → API Keys**, obtain:
   - Project URL
   - Publishable key (browser-safe)
   - Secret key (server-only)

Never put the secret key in a `VITE_*` variable.

## 2. Create a Vercel project and URL

1. Import `pawstructioncrew-svg/OneAdSpace` from GitHub in Vercel.
2. Until this branch is merged, select `arena/01a01b80-oneadspace` as the production branch. After merge, switch production to `main`.
3. Vercel reads [`vercel.json`](../vercel.json):
   - Build: `npm run build`
   - Static output: `dist`
   - Node API functions: `api/**/*.mjs`
   - Security headers and Node API function limits
4. Add all required variables from the tables below.
5. Deploy. Vercel assigns an HTTPS URL similar to:

   ```text
   https://one-ad-space.vercel.app
   ```

   The exact free subdomain depends on availability and the Vercel account namespace.

## 3. Required Vercel environment variables

### Server-only

| Variable | Value |
| --- | --- |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SECRET_KEY` | Supabase secret key; never public |
| `VOTER_HASH_SALT` | Random value of at least 32 characters |
| `CRON_SECRET` | Random value of at least 32 characters |
| `PAYMENTS_MODE` | Start with `sandbox` or `disabled` |

### Browser/build-time

| Variable | Value |
| --- | --- |
| `VITE_SUPABASE_URL` | Same Supabase project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key, not secret key |
| `VITE_PAYMENTS_MODE` | Match `PAYMENTS_MODE` for operator clarity |

A Vercel build fails when the two browser Supabase values are absent. API functions fail when server Supabase values are absent. Production never falls back to local JSON.

## 4. Test settlement without funds

Set both payment-mode variables to `sandbox`. A browser that leads when settlement starts sees a **Simulate confirmed payment** action. The same database claim, uniqueness, winner, and publish transitions run, but no wallet address is shown and no funds move.

Test at least:

1. A bid below the live minimum is rejected.
2. Two simultaneous bids serialize correctly.
3. At 23:00 UTC, the leader gets a deadline.
4. An unpaid first offer expires at 23:45 UTC and the runner-up receives the final window.
5. A sandbox-confirmed winner becomes the ad at 00:00 UTC.
6. Another browser never sees the winner’s settlement details.

## 5. Configure direct USDT TRC-20

The application is read-only with respect to the wallet. It verifies incoming transfers and has no code for signing or sending transactions.

1. Choose the receiving TRON wallet under the responsible entity’s control.
2. Create a TronGrid API key.
3. Add server-only variables:

   | Variable | Value |
   | --- | --- |
   | `TRON_RECIPIENT_ADDRESS` | Public receiving address; never a seed/private key |
   | `TRONGRID_API_KEY` | Server-only TronGrid key |
   | `TRONGRID_API_ORIGIN` | `https://api.trongrid.io` |
   | `TRON_USDT_CONTRACT` | Official mainnet USDT TRC-20 contract |

4. Complete jurisdiction, tax, AML/sanctions, advertising-content, and crypto-payment review.
5. Set:

   ```text
   PAYMENTS_MODE=mainnet
   VITE_PAYMENTS_MODE=mainnet
   LEGAL_MAINNET_ACKNOWLEDGED=true
   ```

Mainnet startup validates the TRON Base58Check address, legal activation gate, API key, Supabase secrets, and voter salt. A claim is accepted only if TronGrid returns a confirmed transfer whose transaction hash, token contract, recipient, exact six-decimal amount, and block time match the active settlement. Used hashes are rejected by a database uniqueness constraint.

## 6. Custom domain

The Vercel subdomain and TLS are free. A genuinely custom domain such as `oneadspace.com` must first be owned through a registrar; Vercel can then attach it and provision TLS. Hosting does not make an unowned domain free.

## 7. Operations

- Keep Supabase and Vercel usage within their current plan limits or upgrade before a press/traffic event.
- Monitor Vercel function failures and Supabase database/realtime/Cron health.
- Keep the `one-ad-space-advance` Supabase Cron job enabled. It runs every minute; reads and mutations also advance state idempotently if a run is delayed.
- Rotate Supabase/TronGrid secrets after any suspected disclosure.
- Losing bidder contact email is erased when an auction completes; winner email is erased after 30 days.
- Public Realtime events are retained for seven days.
- Back up Supabase before schema changes.
