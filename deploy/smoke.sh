#!/bin/sh
# CI uses Caddy's local certificate and a private Compose project on a disposable runner.
set -eu
curl --retry 10 --retry-delay 2 --retry-all-errors -kfSs https://localhost/ -o /dev/null
echo "Checking admin page"
curl -kfSs https://localhost/admin -o /dev/null
echo "Checking secure CSRF cookie"
curl -kfSs -D - https://localhost/api/v1/auth/csrf -o /dev/null | grep -Ei '^set-cookie: * __Host-csrf=.*Secure' >/dev/null
for path in internal/metrics api/v1/health/ready api/docs-json; do
  status=$(curl -ksS -o /dev/null -w '%{http_code}' "https://localhost/$path")
  echo "$path returned HTTP $status"
  test "$status" = 404
done
for i in $(seq 1 30); do
  if curl -fsSG --data-urlencode 'query=sum(aerovia_dependency_up)' http://127.0.0.1:9090/api/v1/query |
    node -e 'const r=JSON.parse(require("fs").readFileSync(0,"utf8")); process.exit(Number(r.data.result[0]?.value[1])===4?0:1)' 2>/dev/null; then
    echo "Both API replicas report healthy PostgreSQL and Redis."
    exit 0
  fi
  sleep 3
done
echo "Missing healthy replicas in Prometheus" >&2
exit 1
