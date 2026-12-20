# AeroVia deployment runbook

This is a single-host Docker Compose deployment for staging simulated flights. It provides HTTPS, multiple application replicas and isolated service ports. The host, edge, PostgreSQL and Redis remain single points of failure. The default environment has no provider credentials. Review Phase 7 in the root README before connecting external accounts.

## Provision

Use a clean Linux host with Docker Compose v2, Node 22.18+ and a domain pointing at the host. Allow inbound TCP 80 and 443. Keep 9090 on loopback. Check that 172.29.54.0/24 is free. If changing it, update both the edge address and TRUSTED_PROXY_IP. Caddy must be the direct public ingress. Do not expose the application ports or trust arbitrary forwarded headers.

From the repository root, replace the sample hostname with your DNS name. The generator refuses to overwrite an existing secrets file.

```sh
node scripts/deployment-env.mjs flights.example.org
docker compose --env-file deploy/.env.production -f deploy/compose.yml config --quiet
docker compose --env-file deploy/.env.production -f deploy/compose.yml up -d --build --scale api=2 --scale web=2
docker compose --env-file deploy/.env.production -f deploy/compose.yml ps -a
```

Store the generated file in a secret manager and restrict access to the Docker daemon. Keep database passwords URL-safe. Preserve the original credentials across upgrades. Changing an environment file does not change passwords inside an existing database volume. Avoid printing resolved Compose configuration. Set both RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET for sandbox checkout. Production disables simulator checkout. Live keys require both live switches and matching Duffel credentials. Leave both unset to disable checkout. For test email delivery use SMTP_URL and MAIL_FROM with a controlled test inbox. Leave them unset for previews.

The initial PostgreSQL volume creates the runtime login. The migration job applies Prisma migrations, seeds airport reference data and grants runtime access. It should exit with code zero before API startup. Application credentials cannot edit admin audit history or run migrations. Review grants when adding tables. No demo accounts are provisioned. For first admin access, an authorized database operator must verify a dedicated registered account and assign ADMIN by its exact user UUID through a controlled database session. Public registration does not verify email ownership.

## Check the release

- Check the HTTPS home page and admin route, CSRF cookie flags, account sign-in and a simulated search. Verify that external requests to /internal/metrics, /api/docs-json and /api/v1/health/ready return 404. Internal container checks use /api/v1/health/ready.
- Use **Admin → System** or access Prometheus through a secure tunnel to host loopback port 9090. Confirm one healthy `up{job="aerovia"}` target per API replica, and two healthy dependency series per target. Scrapes require a distinct bearer token. Counters reset when processes restart. Prometheus stores 15 days of samples.
- Review the Alerts page for missing replicas, dependency loss, high server error rates, p95 latency above two seconds and failed payment polls. Alert rules evaluate locally. Configure your own Alertmanager destination for paging. If gateway polling fails, check the provider state before initiating any new payment or refund.
- Budget the database connection limit for replicas multiplied by DB_POOL_SIZE plus migrations, monitoring and maintenance. Watch Redis memory and failed writes. The no-eviction policy preserves active leases, limits and offers. Scale memory before capacity is reached.
- CI builds images on a clean runner and tests two replicas with localhost TLS. The localhost-only smoke script skips certificate validation for that disposable environment. Use a trusted certificate for public DNS.

## Backup, recovery and updates

Run `sh deploy/backup.sh /private/backup/directory` before upgrades and from a scheduled job on the host. The script writes a restricted PostgreSQL custom archive and validates its catalogue. Encrypt and copy archives off-host. Set retention and test restoration on a separate database before relying on them. Keep deployment secrets, infrastructure configuration and TLS state separately protected.

For a restore drill, create a clean isolated PostgreSQL instance with the same roles. Use `pg_restore --exit-on-error --no-owner -U aerovia -d aerovia /path/to/archive.dump` against the empty drill database. Reapply deployment grants and validate counts, access restrictions and booking totals. Keep payment polling and outbound email disconnected during the drill. After an actual recovery, invalidate old sessions and cached offers and reconcile payments before allowing new writes.

Record the deployed revision and image digests. Review migration locking on large tables and schedule index creation during a maintenance window. Build and test the candidate before switching traffic. To roll back application code, redeploy the previous compatible revision using the same secrets and volumes. If the schema is incompatible, pause writes and use a reviewed forward migration or restore to a separate instance and reconcile post-backup transactions. Avoid deleting persistent volumes.

## GitHub delivery to an existing Docker server

The manual **Deploy verified AeroVia release** workflow accepts only main with a green Verify push run for that commit. On the server, provision a dedicated SSH user with Docker Compose v2 access, curl, tar and a protected home directory. Docker access is privileged. Use a trusted host key obtained independently. The destination needs free ports 80 and 443 and the DNS record must already point there. Keep the deployment project name and network unique on that host.

Store the generated environment at `~/aerovia/.env.production` on the server with mode 0600. Set the GitHub production environment secrets DEPLOY_TARGET (user@host), DEPLOY_KEY (dedicated SSH private key), DEPLOY_KNOWN_HOSTS (verified known_hosts entry) and variables SITE_HOST and optional DEPLOY_PORT. Require environment review before launch. The workflow exports only tracked files, builds on the host, backs up an existing running database, starts two replicas of each app and verifies HTTPS. Release files stay under ~/aerovia/releases. The current link records the last locally checked release. This Compose update can interrupt traffic. It does not perform automatic database rollback. Retain a tested backup and a known compatible release.
