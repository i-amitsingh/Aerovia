import { Home } from '@/components/home';
import { indiaToday, defaultTrip, readTrips, changeDeparture } from '@/lib/trip';

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ plan?: string; fleet?: string; mode?: string }>;
}) {
  const { plan, fleet, mode } = await searchParams;
  const today = indiaToday();
  const saved = typeof plan === 'string' ? readTrips('[' + plan + ']')[0] : undefined;
  const initial =
    saved && saved.departure < today
      ? changeDeparture(saved, today)
      : (saved ??
        (mode === 'charter' ? { ...defaultTrip(today), mode: 'charter' as const } : undefined));
  return (
    <Home
      key={JSON.stringify([initial, fleet])}
      today={today}
      initial={initial}
      fleet={fleet === '1'}
    />
  );
}
