'use client';

import Link from 'next/link';
import { useSyncExternalStore } from 'react';
import { ArrowLeft, Bookmark, Plane, PlaneTakeoff, Plus, UserRound } from 'lucide-react';
import { useSession } from '@/lib/auth';
import { usePanel } from '@/lib/panel';
import { Header } from './header';
import { Profile } from './account';
import { SavedTrips } from './trips';
import { History } from './commercial';
import { Requests } from './charter';
import './traveller.css';

const tabs = [
  { key: 'flights', name: 'Flights', icon: Plane, href: '/my-trips' },
  { key: 'charters', name: 'Private charters', icon: PlaneTakeoff, href: '/my-trips?tab=charters' },
  { key: 'saved', name: 'Saved plans', icon: Bookmark, href: '/my-trips?tab=saved' },
] as const;
type View = (typeof tabs)[number]['key'] | 'profile';
const subscribe = () => () => {};
function BrowserPlans() {
  const ready = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  return ready ? <SavedTrips /> : <p>Loading saved plans…</p>;
}
function Content({ view }: { view: View }) {
  const session = useSession();
  const show = usePanel((state) => state.show);
  if (view === 'saved') return <BrowserPlans />;
  if (session.isPending)
    return (
      <p role="status" className="trip-empty">
        Loading your account…
      </p>
    );
  if (session.isError)
    return (
      <div className="trip-empty" role="alert">
        <p>We couldn’t load your account.</p>
        <button className="secondary-btn" onClick={() => session.refetch()}>
          Retry
        </button>
      </div>
    );
  if (!session.data)
    return (
      <div className="trip-empty">
        <span className="travel-icon">
          <UserRound />
        </span>
        <h2>
          {view === 'profile' ? 'Log in to view your profile' : 'Log in to see your bookings'}
        </h2>
        <p>
          {view === 'profile'
            ? 'Manage your personal information and account access.'
            : 'Find reservations, manage payments and download tickets.'}
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <button className="primary-btn" onClick={() => show('login')}>
            Log in to continue
          </button>
          <button className="secondary-btn" onClick={() => show('register')}>
            Create account
          </button>
        </div>
      </div>
    );
  if (view === 'profile') return <Profile key={session.data.id} user={session.data} />;
  return view === 'charters' ? <Requests /> : <History />;
}
export function TravellerPage({ view }: { view: View }) {
  const profile = view === 'profile';
  return (
    <>
      <Header />
      <main className="traveller">
        <div className="travel-cover">
          <div className="travel-wrap">
            <Link className="travel-back" href="/">
              <ArrowLeft size={16} /> Home
            </Link>
            <h1>{profile ? 'My profile' : 'My trips'}</h1>
            <p>
              {profile
                ? 'Your personal details and account settings.'
                : 'Manage your bookings and pick up where you left off.'}
            </p>
          </div>
        </div>
        <div className="travel-wrap travel-body">
          {!profile && (
            <nav className="trip-tabs" aria-label="Trip categories">
              {tabs.map(({ key, href, name, icon: Icon }) => (
                <Link
                  key={key}
                  href={href}
                  aria-current={view === key ? 'page' : undefined}
                  scroll={false}
                >
                  <Icon size={18} />
                  {name}
                </Link>
              ))}
              <Link className="plan-new" href="/#plan">
                <Plus size={18} />
                Plan a trip
              </Link>
            </nav>
          )}
          <Content view={view} />
        </div>
      </main>
    </>
  );
}
