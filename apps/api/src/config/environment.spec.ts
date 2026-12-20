import { validateEnvironment } from './environment';

const local = {
  WEB_ORIGIN: 'http://localhost:3000',
  JWT_SECRET: 'abcdefghijklmnop'.repeat(3),
  DATABASE_URL: 'postgresql://localhost/test',
  REDIS_URL: 'redis://localhost:6379',
};

describe('Environment validation', () => {
  it('accepts local settings and defaults the port', () => {
    expect(validateEnvironment(local).PORT).toBe(4000);
  });
  it('fails closed on placeholder secrets without printing values', () => {
    expect(() => validateEnvironment({ ...local, JWT_SECRET: 'GENERATE_ON_SETUP' })).toThrow(
      'Invalid environment settings: JWT_SECRET. Check the root .env file.',
    );
  });
  it('requires an HTTPS origin in production', () => {
    expect(() => validateEnvironment({ ...local, NODE_ENV: 'production' })).toThrow('WEB_ORIGIN');
    expect(() =>
      validateEnvironment({
        ...local,
        NODE_ENV: 'production',
        WEB_ORIGIN: 'https://app.example.com',
      }),
    ).not.toThrow();
  });
  it('allows only an explicit proxy address', () => {
    expect(() => validateEnvironment({ ...local, TRUSTED_PROXY_IP: '*' })).toThrow(
      'TRUSTED_PROXY_IP',
    );
  });
});

it('rejects unsafe pool sizes, shared credentials and partial payment configuration', () => {
  for (const override of [
    { DB_POOL_SIZE: 0 },
    { DB_POOL_SIZE: 51 },
    { METRICS_TOKEN: local.JWT_SECRET },
    { RAZORPAY_KEY_ID: 'rzp_test_demo' },
    { RAZORPAY_KEY_ID: 'rzp_live_demo', RAZORPAY_KEY_SECRET: 'secret' },
    { NODE_ENV: 'production', WEB_ORIGIN: 'https://example.org', JWT_SECRET: 'x'.repeat(64) },
  ]) {
    expect(() => validateEnvironment({ ...local, ...override })).toThrow();
  }
});

it('requires explicit production opt-in and matching live credentials on both providers', () => {
  const live = {
    ...local,
    WEB_ORIGIN: 'https://example.org',
    NODE_ENV: 'production',
    FLIGHT_MODE: 'live',
    ENABLE_LIVE_BOOKINGS: 'yes',
    DUFFEL_TOKEN: 'duffel_live_fixture',
    RAZORPAY_KEY_ID: 'rzp_live_fixture',
    RAZORPAY_KEY_SECRET: 'fixture',
  };
  expect(validateEnvironment(live).FLIGHT_MODE).toBe('live');
  for (const override of [
    { NODE_ENV: 'development' },
    { ENABLE_LIVE_BOOKINGS: 'no' },
    { DUFFEL_TOKEN: 'duffel_test_fixture' },
    { FLIGHT_MODE: 'mock' },
    { RAZORPAY_KEY_ID: 'rzp_test_fixture' },
  ])
    expect(() => validateEnvironment({ ...live, ...override })).toThrow();
});
