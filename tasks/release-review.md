# OneAdSpace release review

Date: 2026-08-19

This pass is intentionally separate from implementation and reviews the result against the acceptance criteria from each senior domain lens.

## Product strategy

**Verdict: approved for the credential-free MVP scope.**

- The scarcity promise is concrete: one rendered commercial placement and one auction target per UTC day.
- The Daily Internet Pulse adds a repeat-visit loop without creating another monetized slot.
- Empty state and public proof are derived from persisted activity; no sales or audience metrics are invented.
- Real payment collection remains an explicit launch boundary, not a hidden stub.

## Brand and UX

**Verdict: approved.**

- Today’s ad is the dominant hero object; tomorrow’s live auction remains visible in the first journey.
- Desktop, tablet, and mobile layouts have explicit breakpoints.
- Loading, no-bid, active-bid, voting, voted, validation, success, API error, and no-JavaScript states are represented.
- Keyboard focus, semantic landmarks/labels, live regions, target sizing, color contrast intent, and reduced motion are covered.

## Frontend engineering

**Verdict: approved after CSP correction.**

- Untrusted brand/headline/activity strings are inserted with `textContent`; advertiser URLs are validated by the server.
- SSE automatically reconnects and state revisions prevent older updates from replacing newer ones.
- The initial CSP blocked dynamic result-bar styling; the style policy now permits inline CSS while keeping scripts self-only.
- Development anti-framing headers were moved to production-only so the sandbox/live preview can render; production remains frame-protected.

## Backend and data

**Verdict: approved for a single-process deployment.**

- The service owns bid minimums, vote deduplication, rollover, winner publication, and public redaction.
- Mutations are serialized and persisted by write-plus-rename with private file permissions.
- Losing bidder records disappear on rollover; winner contact is retained only within capped auction history.
- File persistence is intentionally not multi-process safe. README now requires one process per data file and a database before horizontal scaling.

## Security and privacy

**Verdict: approved after two corrections; commercial hardening remains documented.**

- Bid body size, field length, amount, protocol, terms, same-origin, and rate limits are enforced server-side.
- Public DTO and SSE payloads exclude contact email and unpublished destination URLs.
- Browser voter IDs are salted and hashed before storage.
- `TRUST_PROXY` was changed from permissive to a secure `false` default.
- Production now refuses to start with a missing, short, or placeholder voter salt instead of silently using the development value.
- Real-money launch still requires payment settlement, transactional email, legal review, and advertiser moderation.

## QA and release

**Verdict: approved.**

Automated coverage includes:

- UTC date, month, and leap-day boundaries
- Explicit invalid-date failures
- Valid bids, stale bids, unsafe URL protocols, and private data redaction
- Midnight winner publication and clean next-day auction creation
- One-vote enforcement and per-visitor result state
- Persistent state
- Production configuration failure behavior
- HTTP health, static app, CSP, bid, pulse, content-type, and 404 contracts

Release gate: `npm run check`, production-process smoke test, asset/health/state smoke test, npm audit, diff check, and branch verification.

## Unresolved non-blockers

These are consciously outside the agreed scope, not silent fallbacks:

1. Payment authorization/capture and refunds
2. Automated winner/receipt email
3. Human or automated ad moderation
4. Multi-instance transactional storage
5. Legal auction terms and jurisdiction-specific compliance
