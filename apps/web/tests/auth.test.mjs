import assert from 'node:assert/strict';
import test from 'node:test';
import { currentUser, mutateAccount, registrationSchema } from '../src/lib/auth.ts';

const user = {
  id: 'demo',
  firstName: 'Alex',
  lastName: 'Shah',
  email: 'alex@example.org',
  role: 'CUSTOMER',
};
const ok = (data) => Response.json({ success: true, data });
const signal = new AbortController().signal;

test('registration validates the password and trims names before sending', () => {
  const input = { ...user, firstName: '  Alex ', password: 'a-secure-passphrase' };
  assert.equal(registrationSchema.parse(input).firstName, 'Alex');
  assert.equal(registrationSchema.safeParse({ ...input, password: 'short' }).success, false);
});

test('anonymous visitors never trigger a refresh', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', async () =>
    ok({ user: null, canRefresh: false }),
  );
  assert.equal(await currentUser(signal), null);
  assert.equal(mock.mock.callCount(), 1);
});

test('concurrent session reads share one refresh POST', async (t) => {
  let refreshCount = 0;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url.endsWith('/session')) return ok({ user: null, canRefresh: true });
    if (url.endsWith('/csrf')) return ok({ token: 'csrf-token' });
    assert.equal(url, '/api/v1/auth/refresh');
    assert.equal(init.headers['x-csrf-token'], 'csrf-token');
    refreshCount++;
    return ok({ user });
  });
  const users = await Promise.all([currentUser(signal), currentUser(signal)]);
  assert.deepEqual(users, [user, user]);
  assert.equal(refreshCount, 1);
});

test('an invalid CSRF token is renewed once, even when the retry fails', async (t) => {
  let attempts = 0;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url.endsWith('/csrf')) return ok({ token: 'fresh-token' });
    attempts++;
    if (attempts === 2) assert.equal(init.headers['x-csrf-token'], 'fresh-token');
    return Response.json(
      { success: false, errorCode: 'INVALID_CSRF', message: 'Invalid CSRF' },
      { status: 403 },
    );
  });
  await assert.rejects(mutateAccount('logout'), /Invalid CSRF/);
  assert.equal(attempts, 2);
});
