'use client';

import Image from 'next/image';
import { Header } from './header';
import { useState } from 'react';
import { ArrowUpRight } from 'lucide-react';

import { usePanel } from '@/lib/panel';
import {
  airport,
  changeDeparture,
  defaultTrip,
  destinations,
  selectAirport,
  type Trip,
} from '@/lib/trip';

import { Charter } from './charter';
import { Commercial } from './commercial';
import { Planner } from './planner';
import { TripPreview } from './trips';

export function Home({ today, initial, fleet }: { today: string; initial?: Trip; fleet: boolean }) {
  const [operator, setOperator] = useState(fleet);
  const [search, setSearch] = useState(false);
  const [trip, setTrip] = useState(() => initial ?? defaultTrip(today));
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
    </>
  );
}
