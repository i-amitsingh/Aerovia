import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const password = randomBytes(24).toString('hex');
const env = (await readFile('.env.example', 'utf8'))
  .replace('JWT_SECRET=GENERATE_ON_SETUP', 'JWT_SECRET=' + randomBytes(48).toString('hex'))
  .replaceAll('GENERATE_ON_SETUP', password);
try {
  await writeFile('.env', env, { flag: 'wx', mode: 0o600 });
  console.log('Created .env with local secrets.');
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.log('Keeping your existing .env.');
}
