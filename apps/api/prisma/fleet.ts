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
  for (const [i, operator] of ['Azure Wings', 'Summit Air'].entries()) {
    const email = 'fleet' + (i + 1) + '@example.test';
    let user = await db.user.findUnique({ where: { email } });
    if (!user) {
      const password = randomBytes(18).toString('hex');
      user = await db.user.create({
        data: {
          email,
          firstName: operator,
          lastName: 'Demo',
          role: 'OPERATOR',
          verification: 'APPROVED',
          company: operator,
          passwordHash: await hash(password),
        },
      });
      appendFileSync('../../.env.operators', email + ' ' + password + '\n', { mode: 0o600 });
    }
    if (user.role !== 'OPERATOR') throw Error('Demo email already in use');
    for (const [model, category, seats, range, rate, amenities] of (i === 0
      ? [
          ['Citation CJ3', 'Light jet', 7, 3700, 185000, 'Leather seating · refreshments'],
          ['Falcon 8X', 'Heavy jet', 14, 11900, 540000, 'Suite · Wi-Fi · hot meals'],
        ]
      : [
          ['King Air 350', 'Turboprop', 9, 3300, 145000, 'Club seats · snacks'],
          ['Challenger 350', 'Super midsize', 10, 5900, 320000, 'Flat floor · Wi-Fi · catering'],
          ['Global 7500', 'Long range', 19, 14200, 690000, 'Private suite · lounge · dining'],
        ]) as [string, string, number, number, number, string][]) {
      const id = 'demo-' + model.replaceAll(' ', '-');
      await db.aircraft.upsert({
        where: { id },
        update: {},
        create: {
          id,
          owner: user.id,
          operator,
          base: i ? 'BOM' : 'BLR',
          model,
          category,
          seats,
          range,
          rate,
          amenities,
        },
      });
    }
  }
}
void seed().finally(() => db.$disconnect());
