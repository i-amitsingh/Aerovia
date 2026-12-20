import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
const host = process.argv[2] ?? '';
if (!/^(localhost|(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63})$/.test(host))
  throw Error('Supply a lowercase domain or localhost.');
const secrets = [
  'DB_PASSWORD',
  'APP_PASSWORD',
  'CACHE_PASSWORD',
  'JWT_SECRET',
  'METRICS_TOKEN',
].map((key) => key + '=' + randomBytes(48).toString('hex'));
writeFileSync('deploy/.env.production', ['SITE_HOST=' + host, ...secrets, ''].join('\n'), {
  flag: 'wx',
  mode: 0o600,
});
