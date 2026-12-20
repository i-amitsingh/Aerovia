import * as Popover from '@radix-ui/react-popover';
import { useRef, useState } from 'react';
import { DayPicker } from 'react-day-picker';
import {
  CalendarDays,
  Check,
  ChevronDown,
  MapPin,
  Minus,
  PlaneLanding,
  PlaneTakeoff,
  Plus,
  Search,
  Users,
} from 'lucide-react';
import {
  airport,
  cabins,
  displayDate,
  localDate,
  dayString,
  matchingAirports,
  travellers,
  type Trip,
} from '@/lib/trip';

function Dropdown({
  trigger,
  children,
  className = '',
}: {
  trigger: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className={'dropdown ' + className} sideOffset={10} collisionPadding={14}>
          {children}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function AirportOptions({
  current,
  onSelect,
}: {
  current: string;
  onSelect: (code: string) => void;
}) {
  const [query, setQuery] = useState('');
  const options = matchingAirports(query);
  const firstResult = useRef<HTMLButtonElement>(null);
  return (
    <>
      <div className="airport-query">
        <Search size={19} />
        <input
          type="search"
          aria-label="Search city or airport"
          placeholder="City or airport code"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && options.length) {
              event.preventDefault();
              firstResult.current?.click();
            }
          }}
        />
      </div>
      <div className="airport-options">
        {!options.length && <p className="p-4">No matching airport. Try another city.</p>}
        {options.map((item, index) => (
          <Popover.Close asChild key={item.code}>
            <button ref={index === 0 ? firstResult : undefined} onClick={() => onSelect(item.code)}>
              <MapPin size={18} />
              <span className="flex-1 text-left">
                <strong>{item.city}</strong>
                <small>{item.name}</small>
              </span>
              {item.code === current && <Check size={16} className="text-blue-600" />}
              <b>{item.code}</b>
            </button>
          </Popover.Close>
        ))}
      </div>
    </>
  );
}

export function AirportField({
  origin,
  code,
  onSelect,
}: {
  origin?: boolean;
  code: string;
  onSelect: (code: string) => void;
}) {
  const selected = airport(code);
  const Icon = origin ? PlaneTakeoff : PlaneLanding;
  return (
    <Dropdown
      className="airport-dropdown"
      trigger={
        <button type="button" className={'trip-field ' + (origin ? 'origin' : 'destination')}>
          <span>
            <Icon size={18} />
            {origin ? 'From' : 'To'}
          </span>
          <strong>{selected.city}</strong>
          <small>
            {selected.code} · <span className="airport-name">{selected.name}</span>
            <span className="airport-country">{selected.country ?? 'India'}</span>
          </small>
        </button>
      }
    >
      <AirportOptions current={code} onSelect={onSelect} />
    </Dropdown>
  );
}

export function DateField({
  departure,
  date,
  min,
  onSelect,
}: {
  departure?: boolean;
  date: string | null;
  min: string;
  onSelect: (value: string | null) => void;
}) {
  const selected = date ? localDate(date) : undefined;
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button type="button" className="trip-field date-field">
          <span>
            <CalendarDays size={17} />
            {departure ? 'Departure' : 'Return'}
          </span>
          <strong className={!date ? 'empty-date' : ''}>
            {date ? displayDate(date) : 'Add return'}
          </strong>
          <small>
            {selected ? selected.toLocaleDateString('en-GB', { weekday: 'long' }) : 'Optional'}
          </small>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <CalendarPopup
          departure={departure}
          min={min}
          selected={selected}
          onSelect={(day) => {
            onSelect(day);
            setOpen(false);
          }}
        />
      </Popover.Portal>
    </Popover.Root>
  );
}

function CalendarPopup({
  min,
  selected,
  departure,
  onSelect,
}: {
  min: string;
  selected?: Date;
  departure?: boolean;
  onSelect: (value: string | null) => void;
}) {
  return (
    <Popover.Content sideOffset={10} collisionPadding={12} className="dropdown calendar-dropdown">
      <DayPicker
        mode="single"
        required
        defaultMonth={selected ?? localDate(min)}
        selected={selected}
        disabled={{ before: localDate(min) }}
        startMonth={localDate(min)}
        onSelect={(day) => onSelect(dayString(day))}
      />
      <div className="flex items-center justify-between mt-2">
        {!departure && (
          <Popover.Close className="text-action" onClick={() => onSelect(null)}>
            One way
          </Popover.Close>
        )}
        <Popover.Close className="text-action ml-auto">Done</Popover.Close>
      </div>
    </Popover.Content>
  );
}

function Stepper({
  name,
  detail,
  count,
  min,
  max,
  onChange,
}: {
  name: string;
  detail: string;
  count: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="counter flex items-center justify-between">
      <div>
        <strong>{name}</strong>
        <small>{detail}</small>
      </div>
      <div className="flex items-center gap-3">
        <button
          className="icon-btn"
          aria-label={'Fewer ' + name}
          disabled={count <= min}
          onClick={() => onChange(count - 1)}
        >
          <Minus size={15} />
        </button>
        <strong aria-live="polite">{count}</strong>
        <button
          className="icon-btn"
          aria-label={'More ' + name}
          disabled={count >= max}
          onClick={() => onChange(count + 1)}
        >
          <Plus size={15} />
        </button>
      </div>
    </div>
  );
}

export function TravellersField({ trip, setTrip }: { trip: Trip; setTrip: (trip: Trip) => void }) {
  const flight = trip.mode === 'flight';
  return (
    <Dropdown
      className="travellers-dropdown"
      trigger={
        <button type="button" className="travellers-trigger">
          <Users size={17} /> {travellers(trip)}
          {flight && ' · ' + trip.cabin}
          <ChevronDown size={15} />
        </button>
      }
    >
      <Stepper
        name={flight ? 'Adults' : 'Passengers'}
        detail={flight ? '12 years and above' : 'Up to 19 per charter'}
        count={trip.adults}
        min={Math.max(1, trip.infants)}
        max={flight ? 9 - trip.children - trip.infants : 19}
        onChange={(adults) => setTrip({ ...trip, adults })}
      />
      {flight && (
        <>
          <Stepper
            name="Children"
            detail="2–11 years"
            count={trip.children}
            min={0}
            max={9 - trip.adults - trip.infants}
            onChange={(children) => setTrip({ ...trip, children })}
          />
          <Stepper
            name="Infants"
            detail="Under 2 years"
            count={trip.infants}
            min={0}
            max={Math.min(trip.adults, 9 - trip.adults - trip.children)}
            onChange={(infants) => setTrip({ ...trip, infants })}
          />
          <label>
            Cabin class
            <select
              value={trip.cabin}
              onChange={(event) => setTrip({ ...trip, cabin: event.target.value as Trip['cabin'] })}
            >
              {cabins.map((cabin) => (
                <option key={cabin}>{cabin}</option>
              ))}
            </select>
          </label>
        </>
      )}
      <Popover.Close className="primary-btn w-full mt-4">Done</Popover.Close>
    </Dropdown>
  );
}
