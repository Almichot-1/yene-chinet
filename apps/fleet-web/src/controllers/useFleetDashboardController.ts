import { useMemo } from "react";
import { etb } from "../api/fleetApi";
import type { FleetAlert, FleetMetric, MapMarker, RecentActivity } from "../models/FleetDashboard";
import { driverName, timeAgo, type FleetData } from "./useFleetData";

/** Fleet overview from GET /fleet/orgs/me/overview + assignments + live org events. */
export function useFleetDashboardController(data: FleetData) {
  const { overview, trucks, drivers, assignments, liveEvents } = data;

  const metrics: FleetMetric[] = useMemo(() => {
    const t = overview?.today;
    const byStatus = overview?.trucks ?? {};
    const totalTrucks = trucks.length || Object.values(byStatus).reduce((a, b) => a + b, 0);
    const activeTrips = t?.activeTrips ?? 0;
    const totalDrivers = t?.totalDrivers ?? drivers.length;
    return [
      {
        label: "Total Trucks",
        value: String(totalTrucks),
        subtitle: "fleet total",
        delta: `${byStatus.ACTIVE ?? trucks.filter((x) => x.status === "ACTIVE").length} active`,
        icon: "trucks",
        tone: "default",
        secondary: `${byStatus.MAINTENANCE ?? 0} in maintenance`,
      },
      {
        label: "Active Drivers",
        value: String(t?.onlineDrivers ?? drivers.filter((d) => d.online).length),
        subtitle: "online now",
        delta: `${totalDrivers} in fleet`,
        icon: "drivers",
        tone: "default",
        secondary: `${activeTrips} on trip`,
      },
      {
        label: "Active Shipments",
        value: String(activeTrips),
        subtitle: "in progress",
        delta: `${t?.deliveredTrips ?? 0} delivered today`,
        icon: "shipments",
        tone: "accent",
        secondary: `${etb(t?.revenueSantim)} today`,
        progress: totalDrivers ? Math.min(100, Math.round((activeTrips / totalDrivers) * 100)) : 0,
      },
    ];
  }, [overview, trucks, drivers]);

  const recentActivity: RecentActivity[] = useMemo(() => {
    const live: RecentActivity[] = liveEvents.slice(0, 4).map((e) => ({
      title: e.type === "fleet.trip.status" ? `Trip ${String(e.payload.tripId ?? "").slice(0, 8)} ${String(e.payload.status ?? "").replace(/_/g, " ").toLowerCase()}` : `Driver ${e.payload.online ? "online" : "offline"}`,
      detail: e.type === "fleet.trip.status" ? `Order ${String(e.payload.orderId ?? "").slice(0, 8)}` : driverName(drivers, e.payload.driverId),
      timestamp: timeAgo(e.timestamp),
      marker: e.payload.status === "DELIVERED" ? "blue" : "gray",
      ...(e.payload.status === "DELIVERED" ? { badge: { text: "Delivered", tone: "success" as const } } : {}),
    }));
    const fromAssignments: RecentActivity[] = assignments.slice(0, 6).map((a) => ({
      title: a.status === "CONFIRMED" ? "Assignment confirmed" : a.status === "FAILED" ? "Assignment failed" : "Assignment sent",
      detail: a.status === "FAILED" && a.failureReason ? a.failureReason : `Order ${a.orderId.slice(0, 8)} for ${driverName(drivers, a.driverId)}`,
      timestamp: timeAgo(a.createdAt),
      marker: a.status === "FAILED" ? "orange" : a.status === "CONFIRMED" ? "blue" : "gray",
      ...(a.status === "CONFIRMED" ? { badge: { text: "Confirmed", tone: "success" as const } } : a.status === "FAILED" ? { badge: { text: "Failed", tone: "warning" as const } } : {}),
      assignee: driverName(drivers, a.driverId),
    }));
    return [...live, ...fromAssignments].slice(0, 8);
  }, [liveEvents, assignments, drivers]);

  /** Projects live driver positions into the 0..100 map canvas. */
  const mapMarkers: MapMarker[] = useMemo(() => {
    const pts = overview?.map ?? [];
    if (!pts.length) return [];
    const lats = pts.map((p) => p.lat);
    const lngs = pts.map((p) => p.lng);
    const [minLat, maxLat, minLng, maxLng] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
    const span = (a: number, b: number) => (b - a || 0.01);
    return pts.map((p) => ({
      x: 12 + ((p.lng - minLng) / span(minLng, maxLng)) * 76,
      y: 12 + ((maxLat - p.lat) / span(minLat, maxLat)) * 76,
      kind: p.activeTripId ? "truck" : "truck",
    }));
  }, [overview]);

  const mapAlert: FleetAlert | null = useMemo(() => {
    const failed = assignments.find((a) => a.status === "FAILED");
    return failed ? { title: "Alert", detail: failed.failureReason || `Assignment for order ${failed.orderId.slice(0, 8)} failed` } : null;
  }, [assignments]);

  return { metrics, recentActivity, mapMarkers, mapAlert };
}
