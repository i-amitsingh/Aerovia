# AeroVia

[End-to-end project guide](docs/PROJECT.md) · [Third-party package inventory](docs/DEPENDENCIES.md) · [Deployment runbook](deploy/README.md)

Phase 2 adds simulated commercial flight search and booking to the trip planner and customer accounts. Open [the web app](http://127.0.0.1:3000), choose **Sign up**, and create a customer account with a password of 12–128 characters. Reload the page to check the session. Select your name to view the account or log out.

The **Flights** and **Private charter** tabs let you choose airports, dates and travellers. The airport picker uses a local list of 17 airports. You can preview a trip and save up to 20 plans under **My trips**. Plans stay in this browser across sign-outs and are visible to anyone using the same browser profile. Accounts and sessions are stored in PostgreSQL. Commercial reservations use simulated inventory by default. See Phase 7 for Duffel and Razorpay configuration.

## Try a commercial booking

Choose a route and future dates, then **Search flights**. Compare options by price, duration, time, airline, stops and refundability. Select each leg, enter fictional passenger names and dates of birth, review, and sign in to confirm. Open **My trips** to see the stored booking reference and itinerary. Saved plans remain browser-only.

Mock times use IST. Duffel itineraries show local airport times. The generated schedules, durations, baggage rules and fares are illustrative. Each leg has up to six offers. The price includes passenger and cabin factors plus a simulated 12% tax. Redis holds the search for 15 minutes. The server resolves selected IDs against that snapshot and stores one reservation per account per search in PostgreSQL. No airline inventory is decremented. Start a new search for a separate booking.

- POST `/api/v1/flights/search` takes `{"mode":"flight","origin":"BLR","destination":"DEL","departure":"2027-06-15","returning":null,"adults":1,"children":0,"infants":0,"cabin":"Economy"}`. Use future dates.
- POST `/api/v1/bookings` takes `{"searchId":"<returned UUID>","choices":[0],"passengers":[{"name":"Test Person","dob":"1995-01-01"}]}`. Send one offer ID per leg, with adults followed by children and infants.
- GET `/api/v1/bookings` returns the authenticated customer’s bookings, newest first.

## Start from a fresh checkout

Use Node.js 22.18+ on the 22 line or Node.js 24, pnpm 11.25.0, and Docker Compose v2. Run these commands from the repository root.

```sh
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

The environment script generates random local database and JWT secrets in a private, Git-ignored `.env`. It preserves an existing file. The database password must match both `POSTGRES_PASSWORD` and the password in `DATABASE_URL`. Changing the environment file alone does not rotate credentials on an existing PostgreSQL volume.

For later runs use `docker compose up -d --wait` and `pnpm dev`. Stop the apps with Ctrl+C and run `docker compose down` to stop the services. The PostgreSQL volume persists. If ports 5432 or 6379 are already in use, stop your other development services first or point the root `.env` to your own development database and Redis.

### This Mac without Docker

The original development checkout has a machine-specific, Git-ignored `.local/services` helper and its own PostgreSQL 17 data directory and Redis 7.4 binaries. On that checkout only, use the following commands instead of Docker Compose. The two setups use the same ports and separate databases.

```sh
.local/services start
.local/services status
pnpm dev
```

When finished, stop the apps with Ctrl+C, then use `.local/services stop`. Keep `.local/data` and `.env` together. The helper and data are local to this Mac and are excluded from clones.

## Application layout

| Path                             | Responsibility                                                                                                   |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `apps/web`                       | Next.js App Router, TypeScript, Tailwind CSS, Radix primitives, React Hook Form, Zod, Zustand and TanStack Query |
| `apps/api/src/modules`           | NestJS authentication, account access controls and health probes                                                 |
| `apps/api/src/common`            | HTTP response handling, CSRF checks and Redis-backed request limits                                              |
| `apps/api/src/infrastructure`    | Prisma PostgreSQL client and Redis connection lifecycle                                                          |
| `apps/api/prisma`                | Schema, versioned SQL migration and repeatable airport seed                                                      |
| `apps/api/test`, `tests/browser` | Supertest integration suite and Playwright browser tests                                                         |

The two applications are separate processes. The browser calls same-origin `/api/v1` routes through a Next.js rewrite to NestJS. The default upstream is `http://127.0.0.1:4000`. To override it, set `API_ORIGIN` in the web process environment before starting development or building. No database credentials or JWT secrets belong in the web application.

## API

Open [Swagger UI](http://127.0.0.1:4000/api/docs) or the [OpenAPI description](http://127.0.0.1:4000/api/docs-json) in development. For writes, run **GET /api/v1/auth/csrf** first. Paste the returned `data.token` into the **csrf** field under **Authorize**. Keep the same browser and hostname so the corresponding cookie is sent. The web application handles this automatically.

| Method | Path under `/api/v1`     | Purpose                                                                            |
| ------ | ------------------------ | ---------------------------------------------------------------------------------- |
| GET    | `/health`                | Liveness, independent of external services                                         |
| GET    | `/health/ready`          | Checks the migrated users table and Redis. Returns HTTP 503 if either fails        |
| GET    | `/auth/csrf`             | Set the CSRF cookie and return the value for the X-CSRF-Token header               |
| POST   | `/auth/register`         | Create a customer and start a session with firstName, lastName, email and password |
| POST   | `/auth/login`            | Authenticate with email and password                                               |
| GET    | `/auth/session`          | Get current user or anonymous state and whether refresh is possible                |
| GET    | `/auth/me`               | Fetch the signed-in account. Returns HTTP 401 without an active session            |
| POST   | `/auth/refresh`          | Rotate the refresh token atomically and issue new cookies                          |
| POST   | `/auth/logout`           | Revoke this session and clear its cookies                                          |
| GET    | `/users?page=1&limit=20` | Paginated account list for ADMIN only                                              |

Public registration creates CUSTOMER accounts. The API reads roles from PostgreSQL on every authenticated request. Use the development administrator below for local tests.

## Checks

Run these with a dedicated local development database. The API integration suite and browser suite create temporary accounts and use the real services. The browser suite starts built servers when they are not already running.

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm test:e2e
pnpm build
pnpm exec playwright install chromium
pnpm test:browser
```

To use an existing Chrome installation, substitute `PLAYWRIGHT_CHANNEL=chrome pnpm test:browser` for the last two commands. The GitHub Actions workflow runs the checks on pushes and pull requests.

Run `pnpm --filter @aerovia/api exec prisma migrate dev --name <change>` to create a migration in a development database. Review its SQL before committing. Apply checked-in migrations with `pnpm db:migrate` and refresh the generated client with `pnpm db:generate`.

## Security and operational boundaries

- Passwords use Argon2id. Access tokens last 15 minutes. Refresh tokens last seven days and rotate on use. The server stores only their digest. Logout revokes the session, including outstanding access tokens.
- The API accepts only declared DTO fields. Mutations require a matching CSRF cookie and header, and check any supplied Origin. Production requires an HTTPS web origin, uses Secure cookies and disables Swagger.
- Login and registration each allow 10 requests per IP per minute. Other non-health routes default to 120 per IP per route per minute. Redis outages block these requests while liveness remains available.
- Before deployment, route API traffic through a trusted reverse proxy and configure `TRUSTED_PROXY_IP` only if the proxy replaces untrusted forwarding headers. Otherwise the API uses its direct peer as the client IP, so requests through a shared proxy share a quota.
- Use unique secrets and managed databases for deployment. Local development settings, loopback services and the example Compose file are for local use only.
- Logs contain request IDs, methods, paths without query strings and response status. Credentials, cookies and request bodies are excluded from the normal HTTP logs.

## Phase 3 · Test payments and documents

After review, select **Continue to payment**. A pending booking appears under **My trips**. Choose **Pay**. Without keys in development you can simulate a decline, retry, then simulate success. Download the ticket, invoice and email from the booking. Use fictional names and an account you control. PDFs use standard Latin fonts. No document authorizes actual travel.

For Razorpay Standard Checkout, add both test credentials from the Razorpay dashboard to the root `.env` as `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`. Enable automatic capture for the test account. Live key IDs are rejected outside the explicitly enabled live airline mode. Restart NestJS and create a fresh booking after changing modes. The simulator is disabled in production. The browser tests expect local simulation and no SMTP.

The server creates orders in INR paise, checks the checkout signature, and verifies captured amount, currency and order against Razorpay. **Check status** recovers interrupted checkout. The API also checks up to ten outstanding Razorpay orders per minute, cycling through pending records. An unsettled Razorpay order cannot be cancelled locally while it could still capture. If a refund submission times out, verify the payment in the test dashboard before manually retrying there. The app reconciles provider refunds and does not blindly resubmit.

Before the first departure, **Cancel booking** shows the whole-trip refund before confirmation. Each refundable leg returns its full fare including tax. Non-refundable legs return zero. Cancellation disables ticket downloads and preserves the invoice. Pre-migration simulated reservations remain marked legacy.

For email delivery, configure `SMTP_URL` and `MAIL_FROM` in the root environment and restart the API. Use a sandbox SMTP inbox for development. The server submits confirmations with PDF attachments to the account email. Failed submissions can be retried. Without SMTP the authenticated download produces an RFC 822 email preview with attachments.

Authenticated routes under `/api/v1/bookings/{reference}/` include POST `order`, `verify`, `sync`, `cancel`, `email` and GET `documents/{ticket|invoice|email}`. Use the existing cookie session and CSRF header for writes.

## Phase 4 · Private charter

Run `pnpm db:fleet` after the migrations and airport seed on a local development PostgreSQL database. This creates two demo operators and five aircraft. Their random credentials are saved once in the private, ignored `.env.operators` file. Keep it out of version control. Public sign-up creates customers only.

1. As a customer, choose **Private charter**, set a future route and guest count, then **Browse aircraft**. Select a preferred aircraft or compare all matching options. Times are IST. Demo legs take three hours and the aircraft stays reserved between legs. Range is informational. Real dispatch, permits and crew scheduling are outside this simulation.
2. Submit a request with fictional notes. All operators can see open routes and notes. Leave instant offers enabled for simulated bids, or disable them to request manual quotes. Offers expire after 24 hours or at departure, whichever comes first.
3. In a separate browser profile sign in with a demo operator account and open **Fleet**. Add an aircraft, block maintenance periods, submit or revise a quote and check outstanding balances. Quoting again replaces the earlier offer. Only that operator can manage its own aircraft.
4. Compare prices, terms, advance and balance under **My trips**. Reserve one offer. Unpaid local holds expire after about 15 minutes. To prevent double booking, open Razorpay orders stay reserved while capture is possible. Maintenance and competing reservations are checked under an aircraft row lock.
5. Pay the 25% advance rounded up to the next rupee to confirm, then pay the remainder before departure. Both payments use the Phase 3 test checkout. A pending local advance can be cancelled. Paid charter reservations are binding in this demo. Each payment has its own reference and receipt.

The API exposes public `GET /api/v1/charter/aircraft`, customer `GET/POST /api/v1/charter/requests`, request withdrawal, quote reservation and balance creation. Operator-only paths under `/api/v1/operator` provide the dashboard, fleet, availability blocks and quotations.

## Phase 5 administration

Run `pnpm db:migrate`, `pnpm db:generate` and `pnpm db:admin` when upgrading a local checkout. Restart both apps. The admin seed only accepts a development environment and a loopback database. It writes a random login to the private, Git-ignored `.env.admin` on first creation. It leaves existing credentials unchanged and refuses to promote an existing customer. Keep this file private. Sign in on [AeroVia](http://127.0.0.1:3000) and choose [Admin](http://127.0.0.1:3000/admin).

- **Users** supports account search, customer and support role changes, session revocation, suspension and restoration. Administrators cannot change themselves or other admins here. Support has no admin access. Suspensions revoke existing sessions and remove aircraft from new searches and reservations.
- **Operators** shows pending applications by default. In a separate customer account, open the profile and apply with a fictional company and certificate number. A reviewer manually checks these details and records a decision. There is no registry lookup or document authentication. Rejected applicants can read the reason and reapply. Approved operators sign in again to access Fleet. Existing operator accounts carry forward as approved.
- **Bookings** shows commercial reservations, charter advances and balances. Cancellation follows the existing departure, fare and charter rules. Email retries are limited to queued or failed confirmations. All booking actions require a reason.
- **Payments** searches orders, captures and refunds. Reconcile checks a single order against the configured Razorpay account and updates matching pending captures or refunds. Mismatches require investigation. Simulator checks only compare local identifiers and state. Reconciliation never creates a capture or retries a refund payout. After a gateway error, check current status before taking further action. There is no bank settlement import.
- **Revenue** groups simulated and sandbox INR collections by capture date in IST. Processed refunds reduce that day's net amount. Pending and failed refunds remain outstanding. Charter invoices count as separate payments. These figures describe collections before costs and fees.
- **Activity** records admin IDs, target IDs or references, timestamps, actions and notes. Keep secrets and sensitive personal details out of notes.

The protected API exposes GET `/api/v1/admin/{analytics,users,bookings,events}`, POST `/api/v1/admin/users/:id` and POST `/api/v1/bookings/:ref/admin/{sync,cancel,email}`. Lists use 15 records per page with `page` and `q`. Users and bookings accept `status`. Use `payments=yes` for payment records and `days=7`, `30` or `90` for analytics. Applications use GET and POST `/api/v1/operator-application`. Writes require the same CSRF protection as checkout.

## Phase 6 operations

After upgrading, run `pnpm db:migrate` and `pnpm db:generate`, then restart development servers. Sign in as a local admin and open **Admin → System** for dependency status, request latency, errors, memory and payment poll failures. The dashboard samples one process every 15 seconds. Use Prometheus for historical and cross-replica analysis.

The API accepts `DB_POOL_SIZE` (1–50, default 8). Commercial searches share only a five-minute Redis cache of public route classifications. Each search retains a separate 15-minute offer snapshot. Charter availability is filtered in SQL and checked again under a lock at reservation. The payment poller uses a renewable Redis lease and a shared cursor. Conditional database writes protect state transitions if a lease expires.

Run `pnpm build` and `pnpm test:production` against local development services for the production-mode smoke test. It starts an isolated loopback API on port 4149 with ephemeral secrets. The [deployment runbook](deploy/README.md) covers HTTPS, replicas, private monitoring, backup and rollback.

## Phase 7 · Airline inventory and payment integration

Start with the root `.env` for local development or the restricted `deploy/.env.production` on the server. Restart the API after changing these settings. Keep separate databases and Redis instances per environment. Switching providers with unresolved payments can strand orders.

| Mode | Server settings | Result |
| --- | --- | --- |
| Mock | FLIGHT_MODE=mock and ENABLE_LIVE_BOOKINGS=no | Local generated inventory. Development has a payment simulator when Razorpay is absent. |
| Supplier sandbox | FLIGHT_MODE=test, DUFFEL_TOKEN from a Duffel test account and matching Razorpay test credentials | Supplier test offers and test PNRs. Use fictional passenger details. |
| Live | NODE_ENV=production, HTTPS WEB_ORIGIN, FLIGHT_MODE=live, ENABLE_LIVE_BOOKINGS=yes, live DUFFEL_TOKEN, RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET | Captures real money and purchases airline orders from the funded Duffel balance. Disabled by default. Simulated charter payments are blocked in this mode. |

1. Configure a [Duffel](https://duffel.com/docs/api/v2/offer-requests) account and a [Razorpay](https://dashboard.razorpay.com/) merchant account with automatic capture. Keep all secret values server-side. The browser receives only the Razorpay key ID, order ID and amount for checkout.
2. INR offers use their quoted amount. For another settlement currency, set DUFFEL_FX_CURRENCY, DUFFEL_FX_INR (INR per settlement unit) and DUFFEL_FX_UNTIL (ISO UTC timestamp ending in Z). The merchant supplies the rate. The app rounds up to whole rupees. Unsupported currencies and expired rates are excluded. Refresh rates before expiry.
3. Set a distinct random RAZORPAY_WEBHOOK_SECRET of at least 16 characters. Configure POST `/api/v1/webhooks/razorpay` at the HTTPS application origin for payment.captured, order.paid, refund.processed and refund.failed. The server verifies the raw request signature and rechecks the gateway. Polling recovers missed events.
4. Test a search, price change, payment, duplicate callback, airline locator, ticket and refund in a separate sandbox before enabling live mode. Keep all integration and browser tests on local mock settings with SMTP disabled. They use intercepted requests and do not verify merchant account activation.

A search returns up to 50 supported offers. Return segments stay bundled. Airline offers that require identity documents are excluded. Search selections are repriced at booking, checkout and after capture. A failed check before airline submission after capture starts a refund. An uncertain supplier response moves the booking to REVIEW. Use **Check status** or **Admin → Bookings → Reconcile** to retrieve an existing [Duffel order](https://duffel.com/docs/api/v2/orders) without submitting a second one. For unresolved cases compare the reference, order and payment in both provider consoles before manual resolution. Paid airline changes and cancellations require supplier support. A PNR confirms the reservation. Only supplier-issued electronic ticket identifiers unlock airline ticket downloads.

## Phase 8 · Release checks

Run `pnpm test:load` against local mock servers once per rate-limit window. It verifies 240 search, session and readiness responses across eight clients and fails above a two-second p95. This is a local regression check. Measure production capacity separately. See the [deployment guide](deploy/README.md).
