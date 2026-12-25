import { useCallback, useEffect, useRef, useState } from "react";
import { errorText, forceRefresh } from "../api/client";
import { tokenOrgId } from "../api/session";
import {
  fleetApi,
  type AnalyticsView,
  type AssignmentView,
  type NewTruckInput,
  type OrgDriverView,
  type OrgOrderView,
  type OrgView,
  type OverviewView,
  type TruckView,
} from "../api/fleetApi";
import { connectFleetRealtime, type FleetLiveEvent } from "../api/realtime";

export interface FleetData {
  org: OrgView | null;
  overview: OverviewView | null;
  drivers: OrgDriverView[];
  trucks: TruckView[];
  assignments: AssignmentView[];
  analytics: AnalyticsView | null;
  orders: OrgOrderView[];
  liveEvents: FleetLiveEvent[];
}

const EMPTY: FleetData = { org: null, overview: null, drivers: [], trucks: [], assignments: [], analytics: null, orders: [], liveEvents: [] };

/** Loads the fleet owner's org data from fleet-service (and org orders from order-service). Fail soft per section. */
export function useFleetData(enabled: boolean) {
  const [data, setData] = useState<FleetData>(EMPTY);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reloadTimer = useRef<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // First call creates the org on demand (design 5.6) and links it to the account.
      const org = await fleetApi.getOrg();
      // Tokens issued before the org existed carry no orgId; order-service checks it.
      if (tokenOrgId() !== org.id) await forceRefresh().catch(() => false);
      const soft = <T,>(p: Promise<T>, fallback: T) => p.catch(() => fallback);
      const [overview, drivers, trucks, assignments, analytics, orders] = await Promise.all([
        soft(fleetApi.overview(), null),
        soft(fleetApi.drivers(), [] as OrgDriverView[]),
        soft(fleetApi.trucks(), [] as TruckView[]),
        soft(fleetApi.assignments().then((r) => r.items), [] as AssignmentView[]),
        soft(fleetApi.analytics(), null),
        soft(fleetApi.orgOrders(org.id).then((r) => r.items), [] as OrgOrderView[]),
      ]);
      setData((prev) => ({ ...prev, org, overview, drivers, trucks, assignments, analytics, orders }));
    } catch (err) {
      setError(errorText(err, "Could not load fleet data"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) {
      setData(EMPTY);
      return;
    }
    void load();
    const disconnect = connectFleetRealtime((e) => {
      setData((prev) => ({ ...prev, liveEvents: [e, ...prev.liveEvents].slice(0, 20) }));
      // Coalesce bursts of status events into one refresh.
      if (reloadTimer.current) window.clearTimeout(reloadTimer.current);
      reloadTimer.current = window.setTimeout(() => void load(), 1500);
    });
    return () => {
      disconnect();
      if (reloadTimer.current) window.clearTimeout(reloadTimer.current);
    };
  }, [enabled, load]);

  const actions = {
    reload: load,
    async addTruck(input: NewTruckInput) {
      await fleetApi.addTruck(input);
      await load();
    },
    async attachDriver(input: { driverId?: string; phone?: string }) {
      await fleetApi.attachDriver(input);
      await load();
    },
    async assign(input: { orderId: string; driverId: string; truckId: string }) {
      const a = await fleetApi.assign(input);
      await load();
      return a;
    },
    async updateOrg(input: Parameters<typeof fleetApi.updateOrg>[0]) {
      await fleetApi.updateOrg(input);
      await load();
    },
  };

  return { data, loading, error, actions };
}

export const driverName = (drivers: OrgDriverView[], driverId?: string | null) =>
  drivers.find((d) => d.driverId === driverId)?.driver?.fullName || (driverId ? `Driver ${driverId.slice(0, 6)}` : "Unassigned");

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("") || "-";

export const timeAgo = (iso?: string | null) => {
  if (!iso) return "";
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hr${hrs > 1 ? "s" : ""} ago`;
  return `${Math.round(hrs / 24)} d ago`;
};
