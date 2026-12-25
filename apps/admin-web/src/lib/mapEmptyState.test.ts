import { describe, it, expect } from 'vitest';
import {
  mapEmptyState,
  FILTER_LABELS,
  FILTER_EMPTY_COPY,
  type FilterKey,
} from './mapEmptyState';

const FILTERS: FilterKey[] = ['all', 'available', 'on_trip'];

describe('mapEmptyState', () => {
  it('reports "none" when the filter matches at least one driver', () => {
    expect(mapEmptyState(5, 1)).toBe('none');
  });

  it('reports "none" when every driver matches', () => {
    expect(mapEmptyState(3, 3)).toBe('none');
  });

  it('reports "no-telemetry" when no driver has ever broadcast', () => {
    expect(mapEmptyState(0, 0)).toBe('no-telemetry');
  });

  it('reports "filter-empty" when drivers exist but the filter excludes all of them', () => {
    // The defect this replaces: this case used to render "waiting for telemetry".
    expect(mapEmptyState(4, 0)).toBe('filter-empty');
  });

  it('does not confuse a single driver with no drivers', () => {
    expect(mapEmptyState(1, 0)).toBe('filter-empty');
    expect(mapEmptyState(1, 1)).toBe('none');
  });

  it('never claims to be waiting when data is merely filtered out', () => {
    for (const driversCount of [1, 2, 25]) {
      expect(mapEmptyState(driversCount, 0)).toBe('filter-empty');
    }
  });

  it('makes "filter-empty" unreachable on the "all" filter', () => {
    // 'all' does not filter, so filteredCount always equals driversCount there.
    for (const driversCount of [0, 1, 7]) {
      expect(mapEmptyState(driversCount, driversCount)).not.toBe('filter-empty');
    }
  });

  it('always returns one of the three known states', () => {
    const states = ['none', 'no-telemetry', 'filter-empty'];
    for (const driversCount of [0, 3]) {
      for (const filteredCount of [0, 2]) {
        expect(states).toContain(mapEmptyState(driversCount, filteredCount));
      }
    }
  });
});

describe('filter copy', () => {
  it('has a caption for every filter key', () => {
    for (const filter of FILTERS) {
      expect(FILTER_LABELS[filter]).toBeTruthy();
    }
  });

  it('has non-empty copy for every filter key', () => {
    for (const filter of FILTERS) {
      expect(FILTER_EMPTY_COPY[filter].trim().length).toBeGreaterThan(0);
    }
  });

  it('keeps the "all" caption distinct from the pill captions', () => {
    expect(FILTER_LABELS.all).toBe('All');
    expect(FILTER_LABELS.available).toBe('Available');
    expect(FILTER_LABELS.on_trip).toBe('En Route');
  });

  it('does not reuse the no-telemetry wording for a filtered-empty map', () => {
    // "No drivers are en route" must not read as "we have no telemetry yet".
    expect(FILTER_EMPTY_COPY.on_trip).not.toMatch(/waiting|broadcast/i);
    expect(FILTER_EMPTY_COPY.available).not.toMatch(/waiting|broadcast/i);
  });
});