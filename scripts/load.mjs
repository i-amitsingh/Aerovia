// Bounded local smoke load. Never spend a supplier search or create an order.
import assert from 'node:assert/strict';
const base = 'http://127.0.0.1:4000/api/v1/';
async function read(path, options = {}) {
  const response = await fetch(base + path, {
    signal: AbortSignal.timeout(5000),
    redirect: 'error',
    ...options,
  });
  assert.equal(response.status, options.method ? 201 : 200);
  const body = await response.json();
  assert.equal(body.success, true);
  return { response, data: body.data };
}
assert.equal((await read('flights/mode')).data.inventory, 'mock', 'Use local mock inventory only');
const trip = {
  mode: 'flight',
  origin: 'BLR',
  destination: 'DEL',
  departure: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
  returning: null,
  adults: 1,
  children: 0,
  infants: 0,
  cabin: 'Economy',
};
const samples = { search: [], session: [], ready: [] };
const ids = new Set();
const start = performance.now();
await Promise.all(
  Array.from({ length: 8 }, async () => {
    const csrf = await read('auth/csrf');
    const headers = {
      'Content-Type': 'application/json',
      'X-CSRF-Token': csrf.data.token,
      Cookie: csrf.response.headers.get('set-cookie').split(';')[0],
    };
    for (let n = 0; n < 30; n++) {
      const key = ['search', 'session', 'ready'][n % 3],
        t = performance.now();
      if (key === 'search') {
        const { data } = await read('flights/search', {
          method: 'POST',
          headers,
          body: JSON.stringify(trip),
        });
        assert.ok(data.legs[0].length > 0);
        ids.add(data.searchId);
      } else if (key === 'session') assert.equal((await read('auth/session')).data.user, null);
      else assert.equal((await read('health/ready')).data.status, 'ok');
      samples[key].push(performance.now() - t);
    }
  }),
);
assert.equal(ids.size, 80);
console.log(
  'Eight concurrent clients, 240 checks, 80 distinct searches. Elapsed ms',
  Math.round(performance.now() - start),
);
for (const [name, times] of Object.entries(samples)) {
  times.sort((a, b) => a - b);
  const quantile = (p) => Math.ceil(times[Math.ceil(times.length * p) - 1]);
  console.log(name, 'p50', quantile(0.5), 'ms, p95', quantile(0.95), 'ms, max', quantile(1), 'ms');
  assert.ok(quantile(0.95) < 2000, name + ' exceeded the 2 s smoke threshold');
}
