import { connection } from 'next/server';
import { Home } from '@/components/home';
import { indiaToday } from '@/lib/trip';

export default async function Page() {
  await connection();
  return <Home today={indiaToday()} />;
}
