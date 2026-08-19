# OneAdSpace implementation plan

## Goal

Build and ship a production-shaped, locally self-contained site where one daily ad is displayed, tomorrow's single slot is sold through a live auction, and a daily public pulse gives people a reason to return.

## Out of scope

- Charging cards or transferring money without an explicitly configured payment provider
- Creating production email, payment, analytics, or hosting accounts
- User accounts, multi-slot campaigns, targeting, and ad exchanges
- Fabricated sales, traffic, or bidder numbers

## Senior review roles and decision record

Each review lens is treated as a senior domain owner and must sign off through its own acceptance criteria.

| Role | Assignment | Position raised | Resolved decision |
| --- | --- | --- | --- |
| Product strategy | Scarcity mechanic and repeat-visit loop | An ad-only page has no durable visitor value | Add one anonymous daily pulse question; keep it editorial and non-commercial |
| Brand / UX | Information hierarchy and visual identity | Auction urgency must not make the only live ad feel secondary | Put today's ad in the hero and tomorrow's auction immediately below the live signal |
| Frontend engineering | Responsive, accessible client | A framework would speed components but add build/runtime surface to an empty repo | Use semantic HTML, CSS, and small ES modules; render untrusted data with `textContent` only |
| Backend engineering | Authority, persistence, real-time updates | Browser-only state would make auctions fake and non-shared | Use one Node process, atomic JSON persistence, REST writes, and Server-Sent Events |
| Security / privacy | Abuse controls and data exposure | Public bids require contact details but those must never enter public responses | Validate server-side, hash voter IDs, redact contact/target data, rate-limit writes, add CSP/security headers |
| QA / release | Automated and manual proof | Visual polish alone cannot establish auction correctness | Test rollover, bid validation, privacy, duplicate votes, API behavior, static delivery, and run a browser-facing smoke server |

### Architecture resolution

KISS wins over framework/database adoption for the first shippable version: Node 22 provides the HTTP server, test runner, crypto, and file APIs. The server is the single authority. Runtime data lives outside Git in `.data/one-ad-space.json`, is written atomically, and can later be replaced behind the small store boundary. Meaningful business constants live in `server/config.mjs`; environment variables override deployment values. Silent fallbacks are not used for invalid persisted state or invalid requests.

## Ordered implementation

- [x] 1. Scaffold package scripts, static application shell, shared visual tokens, server configuration, and ignored runtime storage.
- [x] 2. Implement UTC auction-day calculation, atomic state storage, auction rollover, bid rules, daily pulse voting, and public-state redaction.
- [x] 3. Implement HTTP API, Server-Sent Events, rate limiting, body limits, secure static delivery, health endpoint, and graceful shutdown.
- [x] 4. Implement responsive UI, current-ad presentation, live auction/countdown, bid flow, daily pulse, loading/error/empty/success states, and reduced-motion/accessibility behavior.
- [x] 5. Add unit and integration tests for business rules and HTTP contracts; add lint, formatting/checking, and type-check configuration.
- [x] 6. Write operator-facing README and environment documentation.
- [x] 7. Run lint, type-check, tests, production start/health smoke test, responsive UI review, and `git diff --check`/`git diff --stat`.
- [x] 8. Perform an independent release-review pass over security, privacy, accessibility, state transitions, and scope; fix findings and repeat step 7 until clean.
- [x] 9. Commit and push only to `arena/01a01b80-oneadspace`.

## Risks and mitigations

1. **Concurrent JSON writes** — serialize all mutations through one store queue and use write-then-rename atomic replacement.
2. **Midnight rollover gaps** — roll over before every state read/write and schedule the next boundary while the process is alive.
3. **Private bidder leakage** — build an explicit public DTO rather than returning persisted records.
4. **Auction abuse** — server validation, minimum increments, request body cap, same-origin writes, and per-IP mutation limits.
5. **False commercial claims** — render only observed persisted numbers; start with a clearly available house slot rather than invented history.
6. **No payment settlement** — state plainly in documentation that bids are commitments and wire a payment provider before accepting real-money bids.

## Definition of done

- The only commercial placement on the page is today's single ad.
- A valid bid becomes the live leader for tomorrow and updates connected clients without reload.
- The highest bid rolls into the next day's live ad; private bidder fields are never public.
- One visitor ID can cast one pulse vote per UTC day.
- Empty state works without credentials or seeded fake activity.
- Lint/check, type-check, automated tests, production smoke test, diff review, and release review are clean.
