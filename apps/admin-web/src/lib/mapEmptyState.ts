export type FilterKey = 'all' | 'available' | 'on_trip';

export type MapEmptyState =
  /** There is something to draw. */
  | 'none'
  /** No driver has ever broadcast, so the map really is waiting. */
  | 'no-telemetry'
  /**
   * Drivers exist and matched the fleet, but the active filter excludes all of
   * them. Reporting "waiting for telemetry" here would be a lie: the data is
   * already loaded and sitting off-screen, so the state has to be recoverable.
   */
  | 'filter-empty';

/**
 * Single source of truth for the filter pill captions and the empty-state copy, so
 * the overlay message can never disagree with the pill that caused it.
 */
export const FILTER_LABELS: Record<FilterKey, string> = {
  all: 'All',
  available: 'Available',
  on_trip: 'En Route',
};

export const FILTER_EMPTY_COPY: Record<FilterKey, string> = {
  // Defensive: on 'all' the filtered list equals the full list, so an empty
  // result can only mean 'no-telemetry' and this entry is never rendered.
  all: 'No drivers are broadcasting right now',
  available: 'No drivers are available right now',
  on_trip: 'No drivers are en route right now',
};

/**
 * `filteredCount` is the driver's list after the active filter; `driversCount` is
 * the unfiltered total. The distinction is what separates "no data" from "your
 * filter hid everything".
 */
export function mapEmptyState(driversCount: number, filteredCount: number): MapEmptyState {
  if (filteredCount > 0) return 'none';
  return driversCount === 0 ? 'no-telemetry' : 'filter-empty';
}