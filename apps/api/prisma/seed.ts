import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

const airports = [
  ['BLR', 'Bengaluru', 'Kempegowda International Airport'],
  ['DEL', 'New Delhi', 'Indira Gandhi International Airport'],
  ['BOM', 'Mumbai', 'Chhatrapati Shivaji Maharaj International Airport'],
  ['GOI', 'Goa', 'Dabolim Airport'],
  ['GOX', 'Goa', 'Manohar International Airport'],
  ['JAI', 'Jaipur', 'Jaipur International Airport'],
  ['HYD', 'Hyderabad', 'Rajiv Gandhi International Airport'],
  ['MAA', 'Chennai', 'Chennai International Airport'],
  ['CCU', 'Kolkata', 'Netaji Subhas Chandra Bose International Airport'],
  ['COK', 'Kochi', 'Cochin International Airport'],
  ['PNQ', 'Pune', 'Pune Airport'],
  ['AMD', 'Ahmedabad', 'Sardar Vallabhbhai Patel International Airport'],
  ['DXB', 'Dubai', 'Dubai International Airport', 'AE', 'Asia/Dubai'],
  ['BKK', 'Bangkok', 'Suvarnabhumi Airport', 'TH', 'Asia/Bangkok'],
  ['SIN', 'Singapore', 'Changi Airport', 'SG', 'Asia/Singapore'],
  ['LHR', 'London', 'Heathrow Airport', 'GB', 'Europe/London'],
  ['JFK', 'New York', 'John F. Kennedy International Airport', 'US', 'America/New_York'],
] as const;

async function seed() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('Set DATABASE_URL before running the seed.');
  const client = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  try {
    const { count } = await client.airport.createMany({
      data: airports.map(
        ([iataCode, city, name, countryCode = 'IN', timezone = 'Asia/Kolkata']) => ({
          iataCode,
          city,
          name,
          countryCode,
          timezone,
        }),
      ),
      skipDuplicates: true,
    });
    console.log(`Added ${count} airports. Existing records were preserved.`);
  } finally {
    await client.$disconnect();
  }
}

void seed().catch(() => {
  console.error('Airport seed failed. Verify DATABASE_URL, connectivity and migrations.');
  process.exitCode = 1;
});
