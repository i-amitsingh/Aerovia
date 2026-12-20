'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useState } from 'react';
import { ArrowUpRight, ChevronDown, CircleHelp, Luggage, UserRound } from 'lucide-react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useSession } from '@/lib/auth';
import { usePanel } from '@/lib/panel';
import {
  airport,
  changeDeparture,
  defaultTrip,
  destinations,
  selectAirport,
  type Trip,
} from '@/lib/trip';
import { AccountForm, Profile } from './account';
import { Charter } from './charter';
import { Commercial } from './commercial';
import { Planner } from './planner';
import { TripPreview, SavedTrips, Help } from './trips';

function Header({ dashboard }: { dashboard: () => void }) {
  const { data: user, isLoading } = useSession();
  const { active, show } = usePanel();
  return (
    <header className="topbar">
      <nav className="wrap" aria-label="Main">
        <Link className="brand" href="/" aria-label="AeroVia home">
          <Image src="/icon.svg" alt="" width={40} height={38} priority />
          AeroVia
        </Link>
        <div className="nav-actions">
          {user?.role === 'ADMIN' && <Link href="/admin">Admin</Link>}
          {user?.role === 'OPERATOR' && <button onClick={dashboard}>Fleet</button>}
          <button className="nav-link" onClick={() => show('trips')} aria-label="My trips">
            <Luggage size={19} />
            <span>My trips</span>
          </button>
          <button className="nav-link" onClick={() => show('help')} aria-label="Help">
            <CircleHelp size={19} />
            <span>Help</span>
          </button>
          <div className="account-links">
            {user ? (
              <button className="profile-link" onClick={() => show('profile')}>
                <UserRound size={18} />
                <span>{user.firstName}</span>
                <ChevronDown size={16} />
              </button>
            ) : (
              <>
                <button className="login-link" disabled={isLoading} onClick={() => show('login')}>
                  Log in
                </button>
                <button
                  className="primary-btn signup-link"
                  disabled={isLoading}
                  onClick={() => show('register')}
                >
                  Sign up
                </button>
              </>
            )}
          </div>
        </div>
      </nav>
      {active === 'login' && <AccountForm signup={false} />}
      {active === 'register' && <AccountForm signup />}
      {active === 'profile' && user && <Profile user={user} />}
      {active === 'help' && <Help />}
    </header>
  );
}

function Landing({ today }: { today: string }) {
  const [operator, setOperator] = useState(false);
  const [search, setSearch] = useState(false);
  const [trip, setTrip] = useState(() => defaultTrip(today));
  const { active, show } = usePanel();

  function goToPlan(next?: Trip) {
    setOperator(false);
    setSearch(false);
    if (next) setTrip(next.departure < today ? changeDeparture(next, today) : next);
    show(null);
    document.getElementById('plan')?.scrollIntoView({ block: 'center' });
  }

  return (
    <>
      <Header dashboard={() => setOperator(true)} />
      {operator || (search && trip.mode === 'charter') ? (
        <Charter trip={trip} operator={operator} edit={() => goToPlan()} />
      ) : search ? (
        <Commercial trip={trip} edit={() => setSearch(false)} />
      ) : (
        <main>
          <div className="hero">
            <div className="hero-sky">
              <Image src="/hero.png" alt="" fill preload sizes="100vw" />
            </div>
            <div className="wrap">
              <div className="intro">
                <h1>
                  Where to <em>next?</em>
                </h1>
                <p>Plan your next flight or private charter.</p>
              </div>
              <Planner
                search={() => {
                  setSearch(true);
                  window.scrollTo(0, 0);
                }}
                trip={trip}
                setTrip={setTrip}
                today={today}
              />
            </div>
          </div>
          <section className="wrap destinations" aria-labelledby="popular">
            <h2 id="popular">Popular destinations</h2>
            <div className="destinations-grid">
              {destinations.map(({ code, country, focus }, index) => (
                <button
                  className="destination-card"
                  key={code}
                  aria-label={'Plan a trip to ' + airport(code).city}
                  onClick={() => goToPlan(selectAirport(trip, 'destination', code))}
                >
                  <Image
                    src="/destinations.png"
                    width={1774}
                    height={887}
                    alt=""
                    sizes="(max-width: 850px) 180vw, 100vw"
                    style={{
                      top: `${focus}%`,
                      transform: `translateY(-${focus}%) scale(1.024)`,
                      transformOrigin: `${index * 25 + 12.5}% center`,
                      left: `-${index * 100}%`,
                    }}
                  />
                  <span className="card-copy">
                    <strong>{airport(code).city}</strong>
                    <small>{country}</small>
                  </span>
                  <span className="card-arrow">
                    <ArrowUpRight size={19} />
                  </span>
                </button>
              ))}
            </div>
          </section>
        </main>
      )}
      {active === 'preview' && <TripPreview trip={trip} />}
      {active === 'trips' && <SavedTrips onSelect={goToPlan} />}
    </>
  );
}

export function Home({ today }: { today: string }) {
  const [client] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={client}>
      <Landing today={today} />
    </QueryClientProvider>
  );
}
