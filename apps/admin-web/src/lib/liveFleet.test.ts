import { describe, it, expect } from 'vitest';
import { mergeFleetSnapshot, type FleetSnapshotEntry, type FleetDriverPosition } from './liveFleet';

const entry = (overrides: Partial<FleetSnapshotEntry> = {}): FleetSnapshotEntry => ({
  driverId: 'driver-1',
  lat: 9.0192,
  lng: 38.7525,
  isOnline: true,
  activeTripId: null,
  updatedAt: '2026-10-07T14:00:00.000Z',
  ...overrides,
});

const live = (overrides: Partial<FleetDriverPosition> = {}): FleetDriverPosition => ({
  driverId: 'driver-1',
  lat: 9.05,
  lng: 38.7,
  isOnline: true,
  activeTripId: null,
  updatedAt: '2026-10-07T14:05:00.000Z',
  ...overrides,
});

describe('mergeFleetSnapshot', () => {
  it('returns the previous map untouched when the snapshot is empty', () => {
    const previous = { 'driver-1': live() };
    expect(mergeFleetSnapshot(previous, [])).toBe(previous);
  });

  it('seeds drivers that are not in the map yet', () => {
    const merged = mergeFleetSnapshot({}, [entry()]);

    expect(Object.keys(merged)).toEqual(['driver-1']);
    expect(merged['driver-1']).toMatchObject({
      lat: 9.0192,
      lng: 38.7525,
      isOnline: true,
      activeTripId: null,
    });
  });

  it('does not mutate the previous map', () => {
    const previous = {};
    mergeFleetSnapshot(previous, [entry()]);
    expect(previous).toEqual({});
  });

  it('keeps the socket position when it is newer than the snapshot', () => {
    const previous = { 'driver-1': live({ updatedAt: '2026-10-07T14:05:00.000Z' }) };

    const merged = mergeFleetSnapshot(previous, [entry({ updatedAt: '2026-10-07T14:00:00.000Z' })]);

    expect(merged['driver-1'].lat).toBe(9.05);
  });

  it('lets a fresher snapshot replace an older socket position', () => {
    const previous = { 'driver-1': live({ updatedAt: '2026-10-07T13:00:00.000Z' }) };

    const merged = mergeFleetSnapshot(previous, [entry({ updatedAt: '2026-10-07T14:00:00.000Z' })]);

    expect(merged['driver-1'].lat).toBe(9.0192);
  });

  it('carries the en-route flag through so the filter can match', () => {
    const merged = mergeFleetSnapshot({}, [entry({ activeTripId: 'trip-9' })]);

    expect(merged['driver-1'].activeTripId).toBe('trip-9');
  });

  it('marks an offline mid-trip driver as not online', () => {
    const merged = mergeFleetSnapshot({}, [entry({ isOnline: false, activeTripId: 'trip-9' })]);

    expect(merged['driver-1'].isOnline).toBe(false);
    expect(merged['driver-1'].activeTripId).toBe('trip-9');
  });

  it('skips rows that cannot be plotted', () => {
    const merged = mergeFleetSnapshot({}, [
      entry({ driverId: '' }),
      entry({ lat: Number.NaN }),
      entry({ lng: Number.NaN }),
      entry(),
    ]);

    expect(Object.keys(merged)).toEqual(['driver-1']);
  });

  it('ignores a malformed payload instead of throwing', () => {
    const previous = { 'driver-1': live() };

    expect(mergeFleetSnapshot(previous, undefined as unknown as FleetSnapshotEntry[])).toBe(previous);
    expect(mergeFleetSnapshot(previous, [null as unknown as FleetSnapshotEntry])).toStrictEqual(previous);
  });
});
