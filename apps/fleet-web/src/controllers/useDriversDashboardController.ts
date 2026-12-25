import { useMemo } from "react";
import type { DriverRecord, DriverStat } from "../models/DriverDashboard";
import { initials, type FleetData } from "./useFleetData";

/** Org drivers from GET /fleet/orgs/me/drivers (profiles from Supply). */
export function useDriversDashboardController(data: FleetData) {
  const drivers: DriverRecord[] = useMemo(
    () =>
      data.drivers.map((d) => {
        const name = d.driver?.fullName || `Driver ${d.driverId.slice(0, 6)}`;
        const v = d.driver?.activeVehicle;
        return {
          id: d.driverId.slice(0, 8).toUpperCase(),
          name,
          status: d.driver?.activeTripId ? "onTrip" : d.online ? "online" : "offline",
          vehicle: v ? [v.brand, v.model].filter(Boolean).join(" ") || v.vehicleType || "Vehicle" : "Unassigned",
          plate: v?.plateNumber ?? "-",
          rating: Number(d.driver?.ratingAvg ?? 0),
          trips: Number(d.driver?.completedTrips ?? 0),
          avatar: initials(name),
        };
      }),
    [data.drivers],
  );

  const stats: DriverStat[] = useMemo(() => {
    const onTrip = drivers.filter((d) => d.status === "onTrip").length;
    const online = drivers.filter((d) => d.status === "online").length;
    const offline = drivers.filter((d) => d.status === "offline").length;
    return [
      { label: "Total Drivers", value: String(drivers.length), tone: "default", icon: "total" },
      { label: "Online / Idle", value: String(online), tone: "default", icon: "online" },
      { label: "On Trip", value: String(onTrip), tone: "default", icon: "trip" },
      { label: "Offline", value: String(offline), tone: offline ? "alert" : "default", icon: "delayed" },
    ];
  }, [drivers]);

  return { stats, drivers };
}
