# Free preview deployment

Use Netlify Free, Render Free, Neon Free and Render Key Value Free. No paid plans or automatic upgrades are required. The public preview uses a fresh database, separate runtime credentials and mock flight inventory.

The root netlify.toml sets apps/web as the base directory and explicitly enables the Next.js adapter. pnpm installs workspace dependencies. Set API_ORIGIN to the Render HTTPS origin before building. Leave CONTAINER_BUILD unset.

Render uses the root render.yaml. Supply DATABASE_URL from Neon, REDIS_URL using the Render Key Value internal connection URL in the same workspace and Singapore region, and WEB_ORIGIN as the exact Netlify HTTPS origin without a trailing slash. JWT_SECRET must be at least 48 characters with sufficient variety. METRICS_TOKEN must be a separate 32–128 character base64url or hexadecimal value. Generate each with node:crypto randomBytes(48).toString('hex') and enter them directly in the provider dashboard. Never commit their values.

Before starting the API, apply migrations and seed airport reference data against the new Neon database from a trusted terminal using its migration connection URL:

- pnpm db:generate
- pnpm db:migrate
- pnpm db:seed

Use a separate runtime database role with the permissions in deploy/grants.sql. That script assumes the aerovia_app role already exists. Create that login using a fresh private password, apply the grants, and use its credentials for Render DATABASE_URL. Keep the migration role credentials outside the web service.

Do not migrate local accounts, credentials or passenger data to the preview database. Register a dedicated account and verify it before assigning the administrator role through a controlled database session.

Keep FLIGHT_MODE=mock and ENABLE_LIVE_BOOKINGS=no. Checkout is disabled until sandbox payment credentials are configured. Production does not allow the local simulator.

Render Key Value uses noeviction. Its free instance does not persist data across restarts, so sessions, booking leases and cached offers may reset. Render sleeps during inactivity and pauses background payment polling. Free hosting is intended for previews.

After deployment, test login/logout, search, My Trips, Profile, charter quotation, operator fleet deletion, admin authorization and cookie behavior. Validate that private metrics and API documentation require protection before sharing the preview broadly.

## Current resources

- Frontend project: https://app.netlify.com/projects/aerovia-preview
- Frontend public address: https://aerovia-preview.netlify.app
- Backend: https://aerovia-api-ac5g.onrender.com
- Render service ID: srv-dck987dbedkc739u1v9g
- Neon project ID: royal-dust-70166862
- Render Key Value ID: red-dck97ed6e07s73f8u9g0

The frontend is deployed through the official Netlify source upload helper. GitHub pushes do not automatically redeploy that frontend. The backend is connected to main and auto-deploys on changes. No live payment credentials or default administrator accounts are provisioned.
