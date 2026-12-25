export interface FleetDriverPosition {
  driverId: string;
  lat: number;
  lng: number;
  isOnline: boolean;
  activeTripId?: string | null;
  updatedAt?: string;
}

/** Row shape returned by `GET /api/v1/admin/dispatch/map` (data.drivers). */
export interface FleetSnapshotEntry {
  driverId: string;
  lat: number;
  lng: number;
  isOnline: boolean;
  activeTripId: string | null;
  updatedAt: string;
}

const timeOf = (value?: string): number => {
  const parsed = Date.parse(value ?? '');
  return Number.isNaN(parsed) ? 0 : parsed;
};

const isPlottable = (entry: FleetSnapshotEntry): boolean =>
  Boolean(entry) &&
  typeof entry.driverId === 'string' &&
  entry.driverId.length > 0 &&
  Number.isFinite(entry.lat) &&
  Number.isFinite(entry.lng);

/**
 * Folds the one-shot `GET /admin/dispatch/map` snapshot into the live driver map.
 *
 * The snapshot is fetched on mount and can resolve after a fresher `fleet_update`
 * has already landed over the socket, so an entry only replaces an existing one
 * when the snapshot is at least as recent — otherwise the socket position wins.
 */
export function mergeFleetSnapshot(
  previous: Record<string, FleetDriverPosition>,
  snapshot: FleetSnapshotEntry[],
): Record<string, FleetDriverPosition> {
  if (!Array.isArray(snapshot) || snapshot.length === 0) return previous;

  const merged = { ...previous };

  for (const entry of snapshot) {
    if (!isPlottable(entry)) continue;

    const existing = merged[entry.driverId];
    if (existing && timeOf(existing.updatedAt) > timeOf(entry.updatedAt)) continue;

    merged[entry.driverId] = {
      driverId: entry.driverId,
      lat: entry.lat,
      lng: entry.lng,
      isOnline: entry.isOnline,
      activeTripId: entry.activeTripId ?? null,
      updatedAt: entry.updatedAt,
    };
  }

  return merged;
}
