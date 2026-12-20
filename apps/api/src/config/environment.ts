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
    RAZORPAY_KEY_ID: z
      .string()
      .regex(/^rzp_test_[a-zA-Z0-9]+$/)
      .optional(),
    RAZORPAY_KEY_SECRET: z.string().min(1).optional(),
    SMTP_URL: z.url({ protocol: /^smtps?$/ }).optional(),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    WEB_ORIGIN: z.url({ protocol: /^https?$/ }).refine((url) => new URL(url).origin === url),
    TRUSTED_PROXY_IP: z.union([z.ipv4(), z.ipv6()]).optional(),
    JWT_SECRET: z.string().trim().min(32),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    REDIS_URL: z.url({ protocol: /^rediss?$/ }),
  })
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
