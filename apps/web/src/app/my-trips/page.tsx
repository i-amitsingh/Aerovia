import { TravellerPage } from '@/components/traveller-page';
export const metadata = { title: 'My trips · AeroVia' };
export default async function MyTrips({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { tab } = await searchParams;
  return <TravellerPage view={tab === 'saved' || tab === 'charters' ? tab : 'flights'} />;
}
