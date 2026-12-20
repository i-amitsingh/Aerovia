#!/bin/sh
# Run from a new checkout at ~/aerovia/releases/<revision> on the target host.
set -eu
umask 077
root="$HOME/aerovia"
test -s "$root/.env.production"
grep -Fxq "SITE_HOST=${1:?Missing deployment domain}" "$root/.env.production"
test ! -e deploy/.env.production
ln -s "$root/.env.production" deploy/.env.production
compose() { docker compose --env-file deploy/.env.production -f deploy/compose.yml "$@"; }
compose config --quiet
compose build
if test -n "$(compose ps -q postgres)"; then
  sh deploy/backup.sh "$root/backups"
elif test -e "$root/current"; then
  echo "Existing deployment database unavailable. Check the server before upgrading." >&2
  exit 1
fi
compose up -d --scale api=2 --scale web=2
for attempt in $(seq 1 60); do
  if test "$(compose ps --status running -q api | wc -l)" -eq 2 &&
     test "$(compose ps --status running -q web | wc -l)" -eq 2 &&
     curl --resolve "$1:443:127.0.0.1" -fsS "https://$1/api/v1/flights/mode" -o /dev/null &&
     curl --resolve "$1:443:127.0.0.1" -fsS "https://$1/" -o /dev/null; then
    ln -sfn "$PWD" "$root/current"
    exit 0
  fi
  sleep 5
done
compose ps -a
echo "Delivery checks failed. Inspect services and use the rollback runbook." >&2
exit 1
