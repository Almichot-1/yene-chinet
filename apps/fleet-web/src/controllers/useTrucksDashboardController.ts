import { useMemo } from "react";
import type { TruckRecord, TruckStat } from "../models/TruckDashboard";
import { driverName, initials, type FleetData } from "./useFleetData";

/** Org trucks from GET /fleet/orgs/me/trucks (verified through Supply KYC). */
export function useTrucksDashboardController(data: FleetData) {
  const trucks: TruckRecord[] = useMemo(
    () =>
      data.trucks.map((t) => {
        const driver = t.assignedDriverId ? driverName(data.drivers, t.assignedDriverId) : "Unassigned";
        const onTrip = !!data.drivers.find((d) => d.driverId === t.assignedDriverId)?.driver?.activeTripId;
        return {
          id: t.id.slice(0, 8).toUpperCase(),
          plate: t.plateNumber,
          type: `${t.vehicleType}${t.brand ? ` · ${[t.brand, t.model].filter(Boolean).join(" ")}` : ""} (KYC ${t.kycStatus.toLowerCase()})`,
          capacity: `${Number(t.capacityKg).toLocaleString()} kg max`,
          currentDriver: driver,
          driverInitials: t.assignedDriverId ? initials(driver) : "-",
          status: t.status === "MAINTENANCE" ? "maintenance" : onTrip ? "inTransit" : "available",
        };
      }),
    [data.trucks, data.drivers],
  );

  const stats: TruckStat[] = useMemo(
    () => [
      { label: "Available", value: String(trucks.filter((t) => t.status === "available").length), icon: "available", tone: "default" },
      { label: "In Transit", value: String(trucks.filter((t) => t.status === "inTransit").length), icon: "transit", tone: "default" },
      { label: "Maintenance", value: String(trucks.filter((t) => t.status === "maintenance").length), icon: "maintenance", tone: "alert" },
    ],
    [trucks],
  );

  return { stats, trucks };
}
