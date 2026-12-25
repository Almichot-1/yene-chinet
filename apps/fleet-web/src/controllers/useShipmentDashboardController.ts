import { useMemo, useState } from "react";
import { etb } from "../api/fleetApi";
import type { AssignmentDriver, AssignmentEquipment, PendingShipment } from "../models/ShipmentDashboard";
import type { FleetData } from "./useFleetData";

const OPEN = new Set(["QUOTED", "AWAITING_PAYMENT", "SEARCHING", "NO_DRIVER", "ASSIGNED", "PICKED_UP", "IN_TRANSIT"]);

const fmt = (iso?: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "-");

/**
 * Assign an order to an org driver and truck (design 5.6: POST /fleet/orgs/me/assignments,
 * which calls order-service; when the order is SEARCHING, Order offers it to that driver first).
 * Shipments listed here are the org's orders (GET /fleet/orgs/:orgId/orders); any other order
 * can be assigned by entering its ID.
 */
export function useShipmentDashboardController(data: FleetData) {
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(null);
  const [selectedTruckId, setSelectedTruckId] = useState<string | null>(null);

  const openOrders = useMemo(() => data.orders.filter((o) => OPEN.has(o.status)), [data.orders]);

  const pendingShipments: PendingShipment[] = useMemo(
    () =>
      openOrders.map((o) => ({
        id: o.requestNo || o.id.slice(0, 8),
        orderId: o.id,
        amount: etb(o.totalSantim),
        title: o.cargoDescription || o.cargoType,
        origin: [o.pickup?.label || o.pickup?.addressLine1, o.pickup?.city].filter(Boolean).join(", ") || "Pickup",
        originTime: fmt(o.pickupSchedule ?? o.createdAt),
        destination: [o.dropoff?.label || o.dropoff?.addressLine1, o.dropoff?.city].filter(Boolean).join(", ") || "Drop-off",
        destinationTime: o.status.replace(/_/g, " ").toLowerCase(),
        weight: o.weightKg ? `${Number(o.weightKg).toLocaleString()} kg` : "-",
        requirement: o.vehicleCategoryCode || o.truckType || "Any vehicle",
        selected: o.id === selectedOrderId,
      })),
    [openOrders, selectedOrderId],
  );

  const availableDrivers: AssignmentDriver[] = useMemo(
    () =>
      data.drivers
        .filter((d) => !d.driver?.activeTripId)
        .map((d) => ({
          id: d.driverId,
          name: d.driver?.fullName || `Driver ${d.driverId.slice(0, 6)}`,
          location: d.online ? "Online" : "Offline",
          distance: d.driver?.activeVehicle?.plateNumber ?? "no vehicle",
          classLevel: d.driver?.activeVehicle?.vehicleType ?? "-",
          cert: `★ ${Number(d.driver?.ratingAvg ?? 0).toFixed(1)}`,
          selected: d.driverId === selectedDriverId,
        })),
    [data.drivers, selectedDriverId],
  );

  const availableEquipment: AssignmentEquipment[] = useMemo(
    () =>
      data.trucks
        .filter((t) => t.status === "ACTIVE" && t.kycStatus !== "REJECTED")
        .map((t) => ({
          id: t.id,
          unit: `${t.plateNumber}${t.brand ? ` - ${[t.brand, t.model].filter(Boolean).join(" ")}` : ""}`,
          matchInfo: `${t.vehicleType} · ${Number(t.capacityKg).toLocaleString()} kg`,
          matchTag: t.kycStatus === "APPROVED" ? "KYC verified" : "KYC pending",
          selected: t.id === selectedTruckId,
        })),
    [data.trucks, selectedTruckId],
  );

  const selectedOrder = openOrders.find((o) => o.id === selectedOrderId);
  const selectedSummary = `Selected: ${availableDrivers.find((d) => d.selected)?.name ?? "no driver"} + ${
    availableEquipment.find((e) => e.selected)?.unit ?? "no truck"
  }`;
  const estimatedMargin = selectedOrder ? etb(selectedOrder.totalSantim) : "-";

  return {
    pendingShipments,
    availableDrivers,
    availableEquipment,
    selectedSummary,
    estimatedMargin,
    selection: { orderId: selectedOrderId, driverId: selectedDriverId, truckId: selectedTruckId },
    select: { order: setSelectedOrderId, driver: setSelectedDriverId, truck: setSelectedTruckId },
  };
}
