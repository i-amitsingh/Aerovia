#!/bin/sh
(
set -eu
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" --set=runtime_password="$APP_PASSWORD" <<'SQL'
CREATE ROLE aerovia_app LOGIN PASSWORD :'runtime_password';
GRANT USAGE ON SCHEMA public TO aerovia_app;

ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO aerovia_app;
SQL
)
