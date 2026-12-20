# AeroVia · From trip planning to airline confirmation

**Release review · 21 December 2026**

AeroVia lets a traveller compare scheduled flights or request a private aircraft. Both journeys use the same account, trip history and payment controls. A commercial ticket depends on a supplier confirmation. A charter depends on an available aircraft, an operator quote and a deposit.

**Current release decision.** The team can demonstrate both journeys locally. Commercial integration tests use simulated supplier and payment responses. Public launch still needs an approved server and DNS, a verified HTTPS release, provider acceptance and operational sign-off. Keep the live switches off until those checks pass. The [GitHub repository](https://github.com/i-amitsingh/Aerovia) hosts the source.

## 1. Manager’s view · Product and acceptance

A Bengaluru traveller might want a seat on a scheduled flight to Delhi, or a whole aircraft for a team. A seat has a quoted itinerary, price and airline locator. A charter requires an operator to promise a particular aircraft for a time window. Reusing the same purchasing model for both could sell unavailable charter capacity or imply an airline ticket exists when only payment succeeded.

| Role | Job to complete | Evidence of success |
| --- | --- | --- |
| Traveller | Compare, review, pay, recover a trip | My trips shows the amount, status and applicable reference or document |
| Operator | List aircraft, close maintenance windows, quote work | A conflicting reservation fails even under concurrent requests |
| Administrator | Review applicants, resolve payment exceptions and monitor service | A decision has an actor, target, reason and timestamp |
| Support | Assist through the approved escalation process | Support role has no administrator privileges |

### Delivery sequence

1. Establish a shared TypeScript workspace, account sessions, PostgreSQL and Redis.
2. Prove the commercial search, comparison and passenger flow using mock fares.
3. Add checkout, verified payment state, documents, email and refund tracking.
4. Add private aircraft, availability, competitive quotes, advances and balances.
5. Give administrators role controls, operator review, booking lookup and collections reporting.
6. Bound database and web resources, protect the browser and API, and instrument the service.
7. Integrate airline offers, PNRs, supplier ticket identifiers, signed Razorpay events and live-mode safeguards. Simulated acceptance passed. Provider acceptance remains open.
8. Build and exercise release gates, load checks and Docker delivery. A public deployment requires a named destination and verification.

### What management should monitor

Track the fraction of searches that return a usable offer, reviewed trips that reach checkout, captures that obtain an airline confirmation and reservations that receive ticket numbers. Also track unconfirmed paid orders by age, failed refunds, unanswered charter requests and time to first quote. These are recommended product measures. The current dashboard provides collections and operational health, not a complete funnel.

Gross collections include captured payments. Net collections subtract completed refunds from the original payment day in IST. Pending and failed refunds remain outstanding. A ₹4,00,000 charter with a ₹1,00,000 advance and ₹3,00,000 balance contributes two payment records and one trip. Supplier costs, gateway fees and tax liabilities require separate accounting. Live commercial collections are separated from test collections.

## 2. Designer’s view · Screens and decisions

### Scheduled flight walkthrough

1. On the home page choose Flights, BLR to DEL, a future date, travellers and cabin. Return trips add a second date. For supplier inventory enter child and infant ages at departure.
2. Compare full-party INR totals. Use departure time, airline, stops, maximum price and sorting. Mock fares allow independent leg selection. Supplier round trips use one selection for the whole bundle. Show each segment, operating carrier and local airport time so the traveller can check a connection.
3. Enter passenger data and inspect the review. Mock mode uses fictional names and dates of birth. Supplier checkout collects title, given names, family name, date of birth and international phone. Account email supplies the contact address. Unsupported passport-required offers are filtered out.
4. Sign in, continue to payment and check the environment label and amount. The pending reference lets the traveller return through My trips. If checkout closes, select Check status before repeating payment.
5. After capture, show the airline confirmation separately from ticket issuance. A passenger name record (PNR) locator identifies the airline reservation. A ticket download requires supplier electronic ticket identifiers. Test documents have no travel entitlement.

### Charter walkthrough

Select Private charter, enter the route, departure, guests and optional return, browse the aircraft catalogue and submit a request. Compare operator, aircraft, total and terms. Operators can revise an open quote. The traveller should review any revision before reserving. An accepted quote closes competing selection. The advance is 25% rounded up to the next whole rupee. The remaining balance becomes available after the advance is paid.

Open an operator account in a separate profile to test fleet changes, groundings and manual quotes. Instant bids come from demo aircraft. A paid advance is binding under the current product rules. Live commercial mode blocks payment on simulated charter inventory.

### Failure states and accessibility

| Observation | What the traveller should do | Product safeguard |
| --- | --- | --- |
| No flights | Adjust filters or search dates | No automatic substitution of mock fares on supplier failure |
| Price or itinerary changed | Search and review again | Server rejects stale selections |
| Payment received, airline uncertain | Keep the reference and check status | REVIEW prevents a second order submission |
| PNR present, no ticket number | Check status and seek assistance before travel | Ticket link stays hidden |
| Refund pending | Track the existing payment | Reconciliation checks the original refund |

Keep visible labels, a keyboard path through dialogs, clear focus, explicit text for status and payment errors, and controls reachable at narrow widths. Test airport swapping, date changes and review edits at 390 and 1440 pixels. Browser tests cover representative layouts. A full keyboard, screen reader and contrast audit is a launch task. Saved plans remain in browser storage across logout. On shared devices remove saved plans separately.

## 3. Engineer’s view · System and data design

A pnpm monorepo contains a Next.js App Router client and a modular NestJS API. TypeScript spans both. React Query manages requests and invalidation. Zustand controls panels. React Hook Form and Zod handle forms. Tailwind, Radix, DayPicker, Lucide and the bundled DM Sans font provide the interface.

In development Next proxies /api/v1 to the loopback API. In deployment Caddy routes that prefix to Nest and page requests to Next. The API uses Prisma and the PostgreSQL driver for durable records. Redis holds short-lived offers, public route metadata, rate counters and the worker lease. The browser never receives the airline access token or gateway signing secret.

| Code or record | Responsibility and invariant |
| --- | --- |
| apps/api/src/modules/auth | Argon2id password verification, access cookies, refresh rotation and current role checks |
| User and Session | One account has many sessions. Access lasts 15 minutes and refresh lasts seven days. Rotation compares the stored digest in the same update. Suspension revokes sessions. |
| Airport and Booking | Airport codes identify routes. A unique user and search pair makes repeated booking requests idempotent. Payment, supplier order and refund IDs are unique. |
| Aircraft and Grounding | Aircraft belong to operators. Overlapping maintenance blocks exclude aircraft from availability. |
| Charter and Quote | A request has many competing quotes. Each aircraft can have one current quote per request. Separate Booking records hold advance and balance. |
| AdminEvent | Records administrative decisions and actions. The deployment runtime role can insert and read audit entries. |
| apps/web/src/components | Home, planner, commercial, account, trips and charter interfaces |
| apps/web/src/app/admin | Revenue, users, operators, bookings, payments, activity and system health |

### Commercial sequence and failure recovery

The browser gets the configured mode, then posts the trip. Mock airport classifications are shared for five minutes. Every search has a separate 15-minute Redis snapshot. Airline offers can expire earlier. Duffel searches are limited to 50 supported offers. Pricing stays in INR. A non-INR supplier currency requires a merchant-maintained conversion rate and UTC expiry. The customer amount rounds up to whole rupees.

The server reloads the snapshot, validates ages, rechecks the supplier selection and stores an itinerary and offer fingerprint. It repeats the fare check before creating an INR gateway order. The checkout callback must match the stored order and merchant signature. A signed webhook prompts a fresh gateway lookup. Only a matching captured INR amount qualifies. Recurring polling covers missed notifications.

After capture, a conditional database update claims PENDING → ISSUING once. A final price check happens before spending the Duffel balance. A failed check at this point starts a full refund. An instant airline order carries the local reference in metadata. A confirmed response saves the order ID, PNR and available ticket numbers. An ambiguous response enters REVIEW. Recovery searches for one matching existing supplier order. Operators must investigate unresolved results before taking financial action. Confirmed airline changes and cancellations need supplier support.

Mock cancellations apply each leg’s refundability before departure. The refund lifecycle can include REFUND_PENDING, REFUNDED and REFUND_FAILED. Confirmation email is queued, submitted, previewed or marked failed. The account owner can retry eligible messages. The PDF and email endpoints check ownership.

### Charter concurrency and security

Search excludes suspended operators, unavailable aircraft, insufficient seats, the requester’s own aircraft and conflicting appointments. Quotes expire at departure or after 24 hours, whichever comes first. Reservation locks the request and aircraft, checks the latest quote and re-evaluates conflicts before creating the advance. The worker can release eligible unpaid local holds after 15 minutes. It preserves open gateway orders that could still capture.

Requests use HTTP-only cookies, input validation, CSRF protection on browser writes and database-resolved roles. Production requires HTTPS and secure cookies. The webhook uses a provider signature over the raw body. Redis enforces shared rate limits. HTML uses a per-response script nonce and prohibits framing. API logs use request IDs and omit request bodies. Limit access to passenger details, credentials, backups and audit notes.

### API map

All paths below follow /api/v1. Use the local Swagger interface for interactive route inspection. Production disables Swagger.

| Area | Routes and verbs |
| --- | --- |
| Access | GET auth/csrf, auth/session and auth/me. POST auth/register, auth/login, auth/refresh and auth/logout |
| Commercial | GET flights/mode. POST flights/search. GET and POST bookings |
| Payment | POST bookings/{ref}/order, verify, sync, cancel or email. GET bookings/{ref}/documents/{kind}. POST webhooks/razorpay |
| Charter | GET charter/aircraft. GET and POST charter/requests. POST charter/requests/{id}/close and charter/quotes/{id}/reserve or balance |
| Operator | GET and POST operator-application. GET operator. POST operator/aircraft, operator/aircraft/{id}/blocks, operator/blocks/{id}/remove and operator/quotes |
| Administration | GET admin/analytics, users, bookings, events and system under admin. POST admin/users/{id} and bookings/{ref}/admin/{action} |
| Probes | GET health and health/ready. The separately protected metrics path is /internal/metrics on the API network. |

## 4. DevOps view · From an empty machine to a release

### Start locally

Use Node 22.18+ on the Node 22 line or Node 24, pnpm 11.25.0, Git and Docker Compose v2. Run these commands in a clean directory. If local PostgreSQL and Redis already occupy 5432 and 6379, use those dedicated development services with matching settings or release the ports before starting Compose.

```sh
git clone https://github.com/i-amitsingh/Aerovia.git
cd Aerovia
pnpm install --frozen-lockfile
pnpm env:init
docker compose up -d --wait
pnpm db:generate
pnpm db:migrate
pnpm db:seed
pnpm db:fleet
pnpm db:admin
pnpm dev
```

The environment generator preserves existing settings. Local seeds create demo fleets and a development administrator. Their private credential files are .env.operators and .env.admin. Never promote those accounts to production. Use an isolated environment and fictional travellers for tests. Swagger is available only outside production.

| Local URL | Use |
| --- | --- |
| [Customer application](http://127.0.0.1:3000/) | Search, review, My trips and the operator Fleet action |
| [Administration](http://127.0.0.1:3000/admin) | Sign in on the home page as an administrator before opening |
| [API reference](http://127.0.0.1:4000/api/docs) | Explore request bodies, cookies and CSRF |
| [Readiness](http://127.0.0.1:4000/api/v1/health/ready) | Verify PostgreSQL and Redis connectivity |
| [Inventory mode](http://127.0.0.1:3000/api/v1/flights/mode) | Verify the environment before checkout |

### Verification record

Run pnpm lint, pnpm typecheck, pnpm test, pnpm test:e2e, pnpm build, pnpm test:production, pnpm exec playwright install chromium and pnpm test:browser in that order. Stop development servers before the optimized build and browser suite. Use pnpm test:load after restarting local mock services. Run the burst once per rate window.

The [GitHub release checks](https://github.com/i-amitsingh/Aerovia/actions/runs/50677471812) passed for application revision 2aa3aa6, including the Docker stack with two API replicas, HTTPS on a disposable runner, private route checks and PostgreSQL and Redis metrics from both API instances. That runner is temporary. The five local URLs above returned HTTP 200.

Local checks passed for 25 backend unit tests, nine frontend unit tests, seven PostgreSQL and Redis integration tests and eight Chrome scenarios. The separate production smoke check covered secure cookies, disabled production docs, protected metrics and dependency availability. The live-mode test used synthetic keys, intercepted HTTP and concurrent gateway notifications. It produced a single supplier order. No real ticket was purchased.

| Local operation | Requests | Median | 95th percentile | Maximum |
| --- | --- | --- | --- | --- |
| Mock search | 80 | 7 ms | 91 ms | 104 ms |
| Anonymous session | 80 | 3 ms | 5 ms | 7 ms |
| Readiness | 80 | 5 ms | 7 ms | 9 ms |

Eight clients completed 240 measured checks in 248 ms including setup. All 80 searches had distinct identifiers. The two-second p95 gate passed. This short loopback run excludes public networks, real supplier delays, checkout, email and sustained traffic. Establish launch capacity with a separate staging exercise and agreed traffic targets.

### Deployment and verification

The root Compose file runs local data services. The deployment Compose file defines PostgreSQL, Redis, a migration job, API, web, Caddy and Prometheus. The runtime database user has a restricted grant set. Caddy terminates TLS and routes by path. PostgreSQL and Redis have no public ports. Prometheus listens on server loopback. API and web replicas share the same database and Redis instance.

1. Provision an approved Docker host and point its domain to it. Verify DNS, trusted SSH host keys, ports 80 and 443, disk, memory, private network range and backup location. Each API process defaults to eight database connections. Two replicas can use 16 before maintenance connections.
2. Generate production settings with node scripts/deployment-env.mjs followed by the actual domain. Protect the file with mode 0600. Keep each environment’s database, Redis, signing, provider and webhook secrets separate. Never commit a resolved environment or substitute a real secret into the example.
3. For manual GitHub delivery place the environment on the server under ~/aerovia/.env.production. Configure DEPLOY_TARGET, DEPLOY_KEY and DEPLOY_KNOWN_HOSTS as protected production secrets. Configure SITE_HOST and optional DEPLOY_PORT as environment variables. Review the [runbook](https://github.com/i-amitsingh/Aerovia/blob/main/deploy/README.md) before the first run.
4. Require a successful Verify run on the exact main revision. Dispatch [Deploy verified AeroVia release](https://github.com/i-amitsingh/Aerovia/actions/workflows/deploy.yml). It transfers tracked files through SSH, builds images, backs up a running database, migrates, seeds reference data and starts two API and two web processes.
5. Check public HTTPS at the domain root, /admin and /api/v1/flights/mode. Inspect the browser login flow and search. Confirm anonymous access to admin data is denied and that /internal/metrics, /api/v1/health/ready and /api/docs-json return 404 at the edge. Keep admin accounts under controlled provisioning.
6. Record the final domain, release SHA, verification time, rollback revision and incident contact. The workflow publishes checked endpoints in the run summary. A source repository URL and a disposable CI endpoint are insufficient evidence of a public deployment.

### Provider activation

Keep FLIGHT_MODE=mock and ENABLE_LIVE_BOOKINGS=no for local demonstrations. Use FLIGHT_MODE=test, a Duffel test token and matching Razorpay test credentials in a separate staging environment. Configure automatic capture. Set RAZORPAY_WEBHOOK_SECRET and subscribe the HTTPS /api/v1/webhooks/razorpay endpoint to payment.captured, order.paid, refund.processed and refund.failed. Use a controlled SMTP inbox. Test provider errors, lost browser callbacks, delayed tickets, duplicate events and refunds.

Real purchases require production mode, HTTPS, FLIGHT_MODE=live, ENABLE_LIVE_BOOKINGS=yes, matching live credentials and a funded Duffel account. Confirm supported routes, commercial terms, fare rules, passenger information handling, settlement currency and support procedures with the account owners. If needed set DUFFEL_FX_CURRENCY, DUFFEL_FX_INR and DUFFEL_FX_UNTIL together. The project has no live exchange-rate feed.

### Incident response and recovery

| Symptom | First action | Recovery evidence |
| --- | --- | --- |
| Paid customer has no PNR | Locate the payment and check existing supplier orders by offer and reference. Avoid duplicate submission. | One matching order or a reviewed refund |
| Refund pending or failed | Check the existing gateway refund and amount. Reconcile before any retry. | Provider and local states agree |
| Elevated latency or errors | Check Prometheus targets, latency histogram, database pool and Redis readiness. | Error rate recovers and probes pass |
| Release failure | Pause writes when consistency is uncertain. Inspect service logs and the migration job. | Previous compatible revision serves the checked routes |
| Data loss | Isolate outbound mail and payments. Restore a verified archive to a clean instance. | Reconcile bookings and post-backup captures before accepting writes |

Prometheus scrapes every 15 seconds with a bearer token and keeps 15 days of data. Alert rules cover missing replicas, dependency loss, server errors, slow requests and payment poll failures. Configure an external receiver for paging. Run sh deploy/backup.sh with a private destination, encrypt archives, copy them off-host and drill pg_restore on an isolated database. The script checks the archive catalogue only. Single-host Compose still depends on one host, edge, PostgreSQL and Redis. Backups, host failover and a sustained load exercise require operational ownership.

## 5. Third-party websites and data boundaries

### Customer-facing services and backend integrations

| Service | Project use | Information boundary |
| --- | --- | --- |
| [Duffel](https://duffel.com/) · [Search](https://duffel.com/docs/api/v2/offer-requests) · [Offers](https://duffel.com/docs/api/v2/offers) · [Orders](https://duffel.com/docs/api/v2/orders) | Supplier search, repricing, instant order, existing order lookup and ticket identifiers through api.duffel.com | Route, dates, passenger composition, names, dates of birth, contact data and internal reference go to the supplier when enabled |
| [Razorpay](https://razorpay.com/) · [Dashboard](https://dashboard.razorpay.com/) · [Webhooks](https://razorpay.com/blog/payment-gateway-webhooks-india/) | Browser checkout from checkout.razorpay.com and server order, payment and refund checks through api.razorpay.com | Order amount and reference, payment IDs and checkout information. Credentials stay server-side except the public checkout key ID. |
| [Nodemailer](https://nodemailer.com/) | Optional SMTP transport and email previews | The selected SMTP host receives recipients and attachments. No specific email service is configured by default. |
| [Caddy](https://caddyserver.com/) | HTTPS, edge routing and automated certificate management | Public DNS and certificate issuance depend on the chosen domain and certificate authority. No registrar or cloud host has been selected in code. |

The mock application does not require an airline account, payment gateway or hosted email inbox. Airport reference data and artwork are local. DM Sans is distributed with the application through Fontsource. No external map, analytics tracker, live currency feed or public flight-tracking service is configured.

### Source, infrastructure and software references

- [GitHub repository](https://github.com/i-amitsingh/Aerovia), [GitHub Actions](https://github.com/i-amitsingh/Aerovia/actions) and [GitHub CLI](https://cli.github.com/) provide source hosting, test execution and deployment checks. The release target is an independently supplied Docker server.
- [Docker](https://www.docker.com/), [Docker Hub](https://hub.docker.com/), [Node.js](https://nodejs.org/), [Debian](https://www.debian.org/) and [Alpine](https://alpinelinux.org/) supply the build and container runtime foundations. Image sources include [Node](https://hub.docker.com/_/node), [PostgreSQL](https://hub.docker.com/_/postgres), [Redis](https://hub.docker.com/_/redis), [Caddy](https://hub.docker.com/_/caddy) and [Prometheus](https://hub.docker.com/r/prom/prometheus).
- [PostgreSQL](https://www.postgresql.org/), [Prisma](https://www.prisma.io/), [node-postgres](https://node-postgres.com/), [Redis](https://redis.io/) and [Prometheus](https://prometheus.io/) cover persistence, caching and monitoring. They can be self-hosted. Their documentation sites receive no passenger data from the app.
- [Next.js](https://nextjs.org/), [React](https://react.dev/), [TypeScript](https://www.typescriptlang.org/), [Tailwind CSS](https://tailwindcss.com/), [Radix](https://www.radix-ui.com/), [TanStack Query](https://tanstack.com/query), [React Hook Form](https://react-hook-form.com/), [Zustand](https://zustand.docs.pmnd.rs/), [DayPicker](https://daypicker.dev/), [Fontsource](https://fontsource.org/) and [Lucide](https://lucide.dev/) support the client.
- [NestJS](https://nestjs.com/), [Express](https://expressjs.com/), [Zod](https://zod.dev/), [Passport](https://www.passportjs.org/), [Helmet](https://helmetjs.github.io/), [Pino](https://getpino.io/), [Swagger](https://swagger.io/) and [PDFKit](https://pdfkit.org/) support the API and documents.
- [npm](https://www.npmjs.com/), [pnpm](https://pnpm.io/), [Jest](https://jestjs.io/), [Playwright](https://playwright.dev/), [ESLint](https://eslint.org/) and [Prettier](https://prettier.io/) support installation and verification. See the [dependency inventory](https://github.com/i-amitsingh/Aerovia/blob/main/docs/DEPENDENCIES.md) for each direct and transitive package and the [lockfile](https://github.com/i-amitsingh/Aerovia/blob/main/pnpm-lock.yaml) for the exact dependency graph.
