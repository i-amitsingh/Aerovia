import { randomBytes } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { config } from 'dotenv';
import { hash } from 'argon2';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
config({ path: '../../.env', quiet: true });
const connectionString = process.env.DATABASE_URL!;
if (
  process.env.NODE_ENV !== 'development' ||
  !['localhost', '127.0.0.1'].includes(new URL(connectionString).hostname)
)
  throw Error('Development database only');
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
async function seed() {
  const email = 'admin@example.test';
  const existing = await db.user.findUnique({ where: { email } });
  if (existing) {
    if (existing.role !== 'ADMIN') throw Error('Admin email already in use');
    return;
  }
  const password = randomBytes(20).toString('hex');
  await db.user.create({
    data: {
      email,
      firstName: 'Local',
      lastName: 'Admin',
      role: 'ADMIN',
      passwordHash: await hash(password),
    },
  });
  appendFileSync('../../.env.admin', email + ' ' + password + '\n', { mode: 0o600 });
}
void seed().finally(() => db.$disconnect());
