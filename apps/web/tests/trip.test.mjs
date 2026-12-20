import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays,
  changeDeparture,
  defaultTrip,
  matchingAirports,
  readTrips,
  selectAirport,
} from '../src/lib/trip.ts';

const trip = defaultTrip('2026-12-30');

test('uses local calendar days across years and leap days', () => {
  assert.equal(trip.departure, '2027-01-06');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
});

test('an airport can be found by city, alias, code and name', () => {
  for (const name of ['bengaluru', ' Bangalore ', 'blr', 'Kempegowda']) {
    assert.equal(matchingAirports(name)[0].code, 'BLR');
  }
});

test('selecting the same airport as the other endpoint reverses the route', () => {
  const reversed = selectAirport(trip, 'origin', trip.destination);
  assert.equal(reversed.destination, trip.origin);
  assert.equal(reversed.origin, trip.destination);
});

test('moving departure past return keeps a valid round trip', () => {
  const moved = changeDeparture({ ...trip, returning: '2027-01-07' }, '2027-01-12');
  assert.equal(moved.returning, moved.departure);
});

test('saved trips accept only known airports and valid dates and counts', () => {
  assert.deepEqual(readTrips(JSON.stringify([trip])), [trip]);
  for (const invalid of [{ infants: 2 }, { destination: 'XXX' }, { returning: '2026-01-01' }]) {
    assert.deepEqual(readTrips(JSON.stringify([{ ...trip, ...invalid }])), []);
  }
  assert.deepEqual(readTrips('{'), []);
});
