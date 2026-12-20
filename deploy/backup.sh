#!/bin/sh
# Run at the repository root. Keep backups outside the build context.
set -eu
umask 077
directory=${1:?Specify a private backup directory}
mkdir -p "$directory"
dest="$directory/aerovia-$(date -u +%Y%m%dT%H%M%SZ)-$$.dump"
compose() { docker compose --env-file deploy/.env.production -f deploy/compose.yml "$@"; }
compose exec -T postgres pg_dump -U aerovia -d aerovia -Fc > "$dest.partial"
compose exec -T postgres pg_restore --list < "$dest.partial" >/dev/null
mv "$dest.partial" "$dest"
printf 'Verified archive catalogue %s\n' "$dest"
