import { z } from 'zod';

const environment = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    BIND_ADDRESS: z.enum(['127.0.0.1', '0.0.0.0']).optional(),
    DB_POOL_SIZE: z.coerce.number().int().min(1).max(50).default(8),
    METRICS_TOKEN: z
      .string()
      .regex(/^[A-Za-z0-9_-]{32,128}$/)
      .optional(),
    FLIGHT_MODE: z.enum(['mock', 'test', 'live']).default('mock'),
    DUFFEL_TOKEN: z
      .string()
      .regex(/^duffel_(test|live)_[A-Za-z0-9_-]+$/)
      .optional(),
    DUFFEL_FX_CURRENCY: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .optional(),
    DUFFEL_FX_INR: z.coerce.number().positive().max(10000).optional(),
    DUFFEL_FX_UNTIL: z.iso.datetime().optional(),
    ENABLE_LIVE_BOOKINGS: z.enum(['yes', 'no']).default('no'),
    RAZORPAY_KEY_ID: z
      .string()
      .regex(/^rzp_(test|live)_[a-zA-Z0-9]+$/)
      .optional(),
    RAZORPAY_WEBHOOK_SECRET: z.string().min(16).optional(),
    RAZORPAY_KEY_SECRET: z.string().min(1).optional(),
    SMTP_URL: z.url({ protocol: /^smtps?$/ }).optional(),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    WEB_ORIGIN: z.url({ protocol: /^https?$/ }).refine((url) => new URL(url).origin === url),
    TRUSTED_PROXY_IP: z.union([z.ipv4(), z.ipv6()]).optional(),
    JWT_SECRET: z.string().trim().min(32),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    REDIS_URL: z.url({ protocol: /^rediss?$/ }),
  })
  .refine(
    (e) => e.FLIGHT_MODE === 'mock' || e.DUFFEL_TOKEN?.startsWith('duffel_' + e.FLIGHT_MODE + '_'),
    { path: ['DUFFEL_TOKEN'] },
  )
  .refine(
    (e) =>
      e.FLIGHT_MODE === 'live'
        ? e.NODE_ENV === 'production' &&
          e.ENABLE_LIVE_BOOKINGS === 'yes' &&
          e.RAZORPAY_KEY_ID?.startsWith('rzp_live_')
        : !e.RAZORPAY_KEY_ID?.startsWith('rzp_live_') &&
          e.ENABLE_LIVE_BOOKINGS === 'no' &&
          !e.DUFFEL_TOKEN?.startsWith('duffel_live_'),
    { path: ['ENABLE_LIVE_BOOKINGS'] },
  )
  .refine(
    (e) =>
      [0, 3].includes(
        [e.DUFFEL_FX_CURRENCY, e.DUFFEL_FX_INR, e.DUFFEL_FX_UNTIL].filter(Boolean).length,
      ),
    { path: ['DUFFEL_FX_INR'] },
  )
  .refine((env) => !!env.RAZORPAY_KEY_ID === !!env.RAZORPAY_KEY_SECRET, {
    path: ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET'],
  })
  .refine(
    (env) =>
      env.NODE_ENV !== 'production' ||
      (env.JWT_SECRET.length >= 48 && new Set(env.JWT_SECRET).size >= 12),
    { path: ['JWT_SECRET'] },
  )
  .refine((env) => !env.METRICS_TOKEN || env.METRICS_TOKEN !== env.JWT_SECRET, {
    path: ['METRICS_TOKEN'],
  })
  .refine((env) => env.NODE_ENV !== 'production' || env.WEB_ORIGIN.startsWith('https://'), {
    path: ['WEB_ORIGIN'],
    message: 'HTTPS required in production',
  });

export function validateEnvironment(raw: Record<string, unknown>) {
  const result = environment.safeParse(raw);
  if (!result.success) {
    const keys = result.error.issues.map((issue) => issue.path.join('.')).join(', ');
    throw new Error('Invalid environment settings: ' + keys + '. Check the root .env file.');
  }
  return result.data;
}
