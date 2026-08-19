# OneAdSpace

**One site. One ad. One day.**

OneAdSpace is a deliberately scarce media product: today’s page contains one commercial placement, and tomorrow’s single slot is awarded through a live UTC auction. A new anonymous “Daily Internet Pulse” gives visitors one small reason to return each day without adding feeds, tracking, or more inventory.

## What works

- One server-authoritative auction for the next UTC day
- Atomic file persistence with no database or cloud account required
- Minimum-bid and increment enforcement on the server
- Automatic midnight rollover: the winner becomes the next day’s only ad
- Live bid and pulse updates through Server-Sent Events
- One anonymous pulse response per browser/day using salted voter hashes
- Explicit public DTOs that never expose bidder email or future destination URL
- Request size limits, mutation rate limits, same-origin writes, CSP, and production security headers
- Responsive, keyboard-accessible UI with reduced-motion support
- Honest empty state—no invented bidders, traffic, or sale history

## Product boundary

This repository implements the auction, winner publication, and private capture of the winning bidder’s contact data. It **does not charge cards, send invoices, or send email**. Before accepting real-money bids, connect a payment/settlement provider and have the bid commitment reviewed for the jurisdictions where the product will operate. Until then, the operator can settle with the winner using the private contact stored in the protected runtime data file.

## Quick start

Requirements: Node.js 22 or newer.

```bash
npm install
npm run dev
```

Open [http://localhost:4173](http://localhost:4173). Runtime state is created at `.data/one-ad-space.json` on first request.

For a production-style start:

```bash
cp .env.example .env
# Export the values from .env through your host/process manager.
NODE_ENV=production npm start
```

The server binds to `0.0.0.0` by default so it works in containers and behind a reverse proxy.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | Bind address |
| `PORT` | `4173` | HTTP port |
| `NODE_ENV` | `development` | Enables production-only HSTS and anti-framing headers when set to `production` |
| `DATA_FILE` | `.data/one-ad-space.json` | Persistent state path; relative paths resolve from the repository root |
| `TRUST_PROXY` | `false` | Uses the first proxy-provided client address for mutation limiting when explicitly enabled |
| `PUBLIC_ORIGIN` | empty | Optional canonical origin accepted for same-origin writes |
| `VOTER_HASH_SALT` | local development value | Salt used before browser voter IDs are persisted; replace in production |

Business rules and field limits are centralized in [`server/config.mjs`](server/config.mjs). Invalid numeric or boolean environment values fail at startup instead of silently falling back.

### Production checklist

1. Use a long random `VOTER_HASH_SALT` and keep it out of Git.
2. Put the service behind TLS and a trusted reverse proxy; set `TRUST_PROXY=false` if clients connect directly.
3. Run exactly one application process against a given `DATA_FILE`; use a transactional database before scaling horizontally.
4. Mount the directory containing `DATA_FILE` on durable storage and back it up.
5. Restrict operating-system access to the state file—it contains bidder contact emails.
6. Connect payment settlement and transactional email before marketing bids as paid purchases.
7. Add moderation/approval policy for advertiser copy and destination URLs.
8. Run `npm ci && npm run check` in CI before deployment.

## Commands

```bash
npm run dev        # restart the Node server when source files change
npm start          # run the server once
npm run lint       # ESLint
npm run typecheck  # strict TypeScript checking over JavaScript/JSDoc
npm test           # Node unit and HTTP integration tests
npm run check      # lint + typecheck + tests
```

## HTTP surface

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/` | Product page |
| `GET` | `/health` | Liveness response |
| `GET` | `/api/state` | Redacted current ad, auction, pulse, and public proof |
| `GET` | `/api/events` | SSE stream of live state |
| `POST` | `/api/bids` | Validate and place a bid |
| `POST` | `/api/pulse/votes` | Cast one daily pulse vote |

The browser sends a random `X-Visitor-Id` for vote deduplication. Only its salted SHA-256 digest is persisted. Bidder emails and unpublished campaign URLs never appear in the public auction state or SSE feed.

## Architecture

```text
Browser (semantic HTML + CSS + ES module)
       │  REST writes / SSE reads
       ▼
Node HTTP server
       │
AuctionService (validation, UTC rollover, public redaction)
       │
JsonStore (serialized mutations, atomic write + rename)
       ▼
.data/one-ad-space.json
```

The intentionally small architecture follows KISS: one deployable process, no runtime packages, and one replaceable persistence boundary. If write volume or multi-instance deployment requires a database later, `JsonStore` is the seam to replace; that complexity is not included before it is needed.

## Verification

Tests cover date boundaries, invalid dates, bid privacy, stale bids, unsafe URLs, midnight winner publication, one-vote enforcement, persistence, security headers, static delivery, and API errors. The full local gate is:

```bash
npm run check
```

See [`tasks/one-ad-space-todo.md`](tasks/one-ad-space-todo.md) for the implementation decisions, risk analysis, and release checklist.
