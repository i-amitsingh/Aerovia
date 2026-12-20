import { ArrowLeftRight, Plane, Search, Send } from 'lucide-react';
import { addDays, changeDeparture, selectAirport, type Trip } from '@/lib/trip';

import { AirportField, DateField, TravellersField } from './trip-fields';

export function Planner({
  trip,
  setTrip,
  today,
  search,
}: {
  trip: Trip;
  setTrip: (trip: Trip) => void;
  today: string;
  search: () => void;
}) {
  const flight = trip.mode === 'flight';

  function setMode(mode: Trip['mode']) {
    if (mode === trip.mode) return;
    const total = trip.adults + trip.children + trip.infants;
    setTrip({ ...trip, mode, adults: Math.min(9, total), children: 0, infants: 0 });
  }

  return (
    <section aria-label="Plan a trip" className="planner" id="plan">
      <div className="planner-head">
        <div className="modes" role="group" aria-label="Flight type">
          <button aria-pressed={flight} onClick={() => setMode('flight')}>
            <Plane size={21} fill="currentColor" /> Flights
          </button>
          <button aria-pressed={!flight} onClick={() => setMode('charter')}>
            <Send size={19} /> Private charter
          </button>
        </div>
        <div className="options">
          <div className="trip-types" role="group" aria-label="Journey type">
            <label>
              <input
                type="radio"
                name="type"
                checked={!trip.returning}
                onChange={() => setTrip({ ...trip, returning: null })}
              />
              One way
            </label>
            <label>
              <input
                type="radio"
                name="type"
                checked={Boolean(trip.returning)}
                onChange={() => setTrip({ ...trip, returning: addDays(trip.departure, 5) })}
              />
              Round trip
            </label>
          </div>
          <TravellersField trip={trip} setTrip={setTrip} />
        </div>
      </div>
      <div className="plan-fields">
        <div className="route">
          <AirportField
            origin
            code={trip.origin}
            onSelect={(code) => setTrip(selectAirport(trip, 'origin', code))}
          />
          <button
            aria-label="Swap airports"
            className="swap-btn"
            onClick={() => setTrip({ ...trip, origin: trip.destination, destination: trip.origin })}
          >
            <ArrowLeftRight size={18} />
          </button>
          <AirportField
            code={trip.destination}
            onSelect={(code) => setTrip(selectAirport(trip, 'destination', code))}
          />
        </div>
        <div className="dates">
          <DateField
            departure
            date={trip.departure}
            min={today}
            onSelect={(day) => {
              if (day) setTrip(changeDeparture(trip, day));
            }}
          />
          <DateField
            date={trip.returning}
            min={trip.departure}
            onSelect={(returning) => setTrip({ ...trip, returning })}
          />
        </div>
        <button className="primary-btn search-action" onClick={search}>
          <Search size={21} /> {flight ? 'Search flights' : 'Browse aircraft'}
        </button>
      </div>
    </section>
  );
}
