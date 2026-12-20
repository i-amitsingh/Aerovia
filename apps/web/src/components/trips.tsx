import { Requests } from './charter';
import { History } from './commercial';
import { useState } from 'react';
import { ArrowRight, Bookmark, Trash2 } from 'lucide-react';
import { airport, displayDate, readTrips, travellers, type Trip } from '@/lib/trip';
import { usePanel } from '@/lib/panel';
import { Panel } from './panel';

const key = 'aerovia.saved-trips';
function loadTrips() {
  try {
    return readTrips(window.localStorage.getItem(key));
  } catch {
    return [];
  }
}

function saveTrips(trips: Trip[]) {
  try {
    window.localStorage.setItem(key, JSON.stringify(trips));
    return true;
  } catch {
    return false;
  }
}

function Summary({ trip }: { trip: Trip }) {
  return (
    <div className="summary">
      <strong className="flex items-center gap-2">
        {airport(trip.origin).city} <ArrowRight size={18} /> {airport(trip.destination).city}
      </strong>
      <p>
        {displayDate(trip.departure)}
        {trip.returning && ' – ' + displayDate(trip.returning)}
      </p>
      <p>
        {travellers(trip)} · {trip.mode === 'flight' ? trip.cabin : 'Private charter'}
      </p>
    </div>
  );
}

export function TripPreview({ trip }: { trip: Trip }) {
  const show = usePanel((state) => state.show);
  const [failed, setFailed] = useState(false);
  function save() {
    const others = loadTrips().filter((saved) => JSON.stringify(saved) !== JSON.stringify(trip));
    if (saveTrips([trip, ...others].slice(0, 20))) show('trips');
    else setFailed(true);
  }
  return (
    <Panel
      title="Your trip preview"
      description={
        trip.mode === 'flight'
          ? 'Live fares and booking aren’t available yet. Save this trip to revisit your plans in this browser.'
          : 'This is a preview. No request has been sent to a charter operator. You can save the trip in this browser.'
      }
    >
      <Summary trip={trip} />
      {failed && (
        <p className="error-message" role="alert">
          Enable browser storage to save a trip.
        </p>
      )}
      <div className="flex gap-3 mt-5">
        <button className="secondary-btn flex-1" onClick={() => show(null)}>
          Edit trip
        </button>
        <button className="primary-btn flex-1" onClick={save}>
          <Bookmark size={17} /> Save trip
        </button>
      </div>
    </Panel>
  );
}

export function SavedTrips({ onSelect }: { onSelect: (trip?: Trip) => void }) {
  const [trips, setTrips] = useState(loadTrips);
  const [failed, setFailed] = useState(false);
  function remove(index: number) {
    const next = trips.filter((_, i) => index !== i);
    if (saveTrips(next)) setTrips(next);
    else setFailed(true);
  }
  return (
    <Panel
      title="My trips"
      description="Your 20 most recent saved plans stay in this browser, even after you log out. They aren’t bookings."
    >
      <Requests />
      <History />
      <h3 className="font-bold mt-4">Saved plans</h3>
      {trips.length === 0 && <p className="text-center my-8 text-slate-600">No saved trips yet.</p>}
      {trips.map((trip, index) => (
        <div key={JSON.stringify(trip)} className="saved-row">
          <button className="flex-1 text-left" onClick={() => onSelect(trip)}>
            <Summary trip={trip} />
          </button>
          <button
            className="icon-btn"
            aria-label={'Remove trip to ' + airport(trip.destination).city}
            onClick={() => remove(index)}
          >
            <Trash2 size={18} />
          </button>
        </div>
      ))}
      {failed && (
        <p role="alert" className="error-message">
          Unable to update browser storage.
        </p>
      )}
      <button className="primary-btn w-full mt-5" onClick={() => onSelect()}>
        Plan a trip
      </button>
    </Panel>
  );
}

export function Help() {
  return (
    <Panel title="How can we help?">
      <div className="help-items">
        <details open>
          <summary>Can I book a flight?</summary>
          <p>
            Check the inventory and payment labels before confirming. Only live airline bookings can
            be used for travel.
          </p>
        </details>
        <details>
          <summary>How do I plan a private charter?</summary>
          <p>
            Choose Private charter, select your route and travel dates, then adjust the passenger
            count. Browse aircraft and request quotes. Compare offers and pay the advance under My
            trips.
          </p>
        </details>
        <details>
          <summary>Where are my saved trips?</summary>
          <p>
            Open My trips on the same browser and device. Clearing your browser’s site data removes
            all saved plans.
          </p>
        </details>
      </div>
    </Panel>
  );
}
