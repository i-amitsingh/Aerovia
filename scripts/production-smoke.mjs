import { strict as assert } from 'node:assert';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';

const token = randomBytes(32).toString('hex');
const port = 4149;
const base = 'http://127.0.0.1:' + port;
const child = spawn(process.execPath, ['apps/api/dist/main.js'], {
  env: {
    ...process.env,
    NODE_ENV: 'production',
    PORT: String(port),
    BIND_ADDRESS: '127.0.0.1',
    JWT_SECRET: randomBytes(48).toString('hex'),
    WEB_ORIGIN: 'https://localhost',
    METRICS_TOKEN: token,
  },
  stdio: ['ignore', 'ignore', 'inherit'],
});
const closed = once(child, 'exit');
try {
  for (let attempt = 0; attempt < 80; attempt++) {
    if (child.exitCode !== null) throw Error('API failed to start');
    if ((await fetch(base + '/api/v1/health/ready').catch(() => null))?.ok) break;
    await wait(150);
  }
  assert.equal(child.exitCode, null);
  const csrf = await fetch(base + '/api/v1/auth/csrf');
  assert.equal(csrf.status, 200);
  const cookie = csrf.headers.get('set-cookie');
  for (const part of ['__Host-csrf=', 'Secure', 'HttpOnly', 'SameSite=Lax'])
    assert.ok(cookie?.includes(part));
  assert.equal((await fetch(base + '/api/docs-json')).status, 404);
  assert.equal(
    (await fetch(base + '/internal/metrics', { headers: { Authorization: 'Bearer wrong' } }))
      .status,
    404,
  );
  const scrape = await fetch(base + '/internal/metrics', {
    headers: { Authorization: 'Bearer ' + token },
  });
  assert.equal(scrape.status, 200);
  const body = await scrape.text();
  for (const service of ['postgres', 'redis'])
    assert.ok(body.includes('aerovia_dependency_up{service="' + service + '"} 1'));
  assert.ok(body.includes('aerovia_http_duration_seconds_bucket'));
  assert.ok(!body.includes(token));
  console.log(
    'Production cookies, private metrics, dependency checks and disabled API docs passed.',
  );
} finally {
  child.kill('SIGTERM');
  await closed;
}
