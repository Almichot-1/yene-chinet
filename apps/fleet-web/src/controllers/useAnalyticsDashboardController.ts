import { useMemo } from "react";
import { etb } from "../api/fleetApi";
import type { AnalyticsMetric, RevenueExpensePoint, TopRoute, UtilizationItem } from "../models/AnalyticsDashboard";
import { driverName, type FleetData } from "./useFleetData";

/** Org analytics from GET /fleet/orgs/me/analytics (daily KPI rows, last 30 days). */
export function useAnalyticsDashboardController(data: FleetData) {
  const { analytics, trucks, drivers, assignments } = data;

  const metrics: AnalyticsMetric[] = useMemo(() => {
    const confirmed = assignments.filter((a) => a.status === "CONFIRMED").length;
    const rate = assignments.length ? Math.round((confirmed / assignments.length) * 100) : 0;
    return [
      { label: "Revenue (30 days)", value: etb(analytics?.totals.revenueSantim), delta: `${analytics?.totals.assignedOrders ?? 0} orders`, trend: "up", icon: "revenue" },
      { label: "Active Trucks", value: `${trucks.filter((t) => t.status === "ACTIVE").length} / ${trucks.length}`, delta: `${trucks.filter((t) => t.kycStatus === "APPROVED").length} verified`, trend: "up", icon: "trucks" },
      { label: "Delivered Trips", value: String(analytics?.totals.deliveredTrips ?? 0), delta: "30 days", trend: "up", icon: "miles" },
      { label: "Assignment Success", value: `${rate}%`, delta: `${assignments.length} sent`, trend: rate >= 50 ? "up" : "down", icon: "ontime" },
    ];
  }, [analytics, trucks, assignments]);

  /** Weekly buckets, scaled to 0..100 for the bar chart. */
  const revenueVsExpenses: RevenueExpensePoint[] = useMemo(() => {
    const rows = analytics?.revenue ?? [];
    const weeks: Array<{ revenue: number; trips: number }> = [];
    rows.forEach((r, i) => {
      const w = Math.floor(i / 7);
      weeks[w] = weeks[w] ?? { revenue: 0, trips: 0 };
      weeks[w].revenue += r.revenueSantim;
      weeks[w].trips += r.deliveredTrips;
    });
    const maxRev = Math.max(1, ...weeks.map((w) => w.revenue));
    const maxTrips = Math.max(1, ...weeks.map((w) => w.trips));
    return weeks.map((w, i) => ({ week: `W${i + 1}`, revenue: Math.round((w.revenue / maxRev) * 100), expenses: Math.round((w.trips / maxTrips) * 100) }));
  }, [analytics]);

  const utilization: UtilizationItem[] = useMemo(() => {
    const total = drivers.length || 1;
    const onTrip = drivers.filter((d) => d.driver?.activeTripId).length;
    const online = drivers.filter((d) => d.online && !d.driver?.activeTripId).length;
    const idle = Math.max(0, drivers.length - onTrip - online);
    const pct = (n: number) => Math.round((n / total) * 100);
    return [
      { label: "On Trip", percent: pct(onTrip), count: onTrip, tone: "inTransit" },
      { label: "Online", percent: pct(online), count: online, tone: "maintenance" },
      { label: "Offline", percent: pct(idle), count: idle, tone: "idle" },
    ];
  }, [drivers]);

  const topRoutes: TopRoute[] = useMemo(() => {
    const total = (analytics?.driverUsage ?? []).reduce((s, d) => s + d.assignments, 0) || 1;
    return (analytics?.driverUsage ?? []).map((d) => {
      const od = drivers.find((x) => x.driverId === d.driverId);
      return {
        id: d.driverId,
        from: driverName(drivers, d.driverId),
        to: od?.driver?.activeVehicle?.plateNumber ?? "-",
        trips: d.assignments,
        averageTime: `${Math.round((d.assignments / total) * 100)}%`,
        revenue: od?.online ? "Online" : "Offline",
      };
    });
  }, [analytics, drivers]);

  return { metrics, revenueVsExpenses, utilization, topRoutes };
}
