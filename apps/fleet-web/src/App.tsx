import { useEffect, useMemo, useState } from "react";
import { AnalyticsDashboard } from "./components/AnalyticsDashboard/AnalyticsDashboard";
import { DriversDashboard } from "./components/DriversDashboard/DriversDashboard";
import { AppLayout } from "./components/Layout/AppLayout";
import { FleetOverview } from "./components/FleetOverview/FleetOverview";
import { Login } from "./components/Login/Login";
import { OrgSettings } from "./components/OrgSettings/OrgSettings";
import { ShipmentDashboard } from "./components/ShipmentDashboard/ShipmentDashboard";
import { TruckForm } from "./components/TruckForm/TruckForm";
import { TrucksDashboard } from "./components/TrucksDashboard/TrucksDashboard";
import { fleetApi } from "./api/fleetApi";
import { session } from "./api/session";
import { errorText } from "./api/client";
import { useAnalyticsDashboardController } from "./controllers/useAnalyticsDashboardController";
import { useDriversDashboardController } from "./controllers/useDriversDashboardController";
import { useFleetDashboardController } from "./controllers/useFleetDashboardController";
import { useFleetData } from "./controllers/useFleetData";
import { useShipmentDashboardController } from "./controllers/useShipmentDashboardController";
import { useTrucksDashboardController } from "./controllers/useTrucksDashboardController";
import type { SidebarLink } from "./models/FleetDashboard";

type FleetRoute = "dashboard" | "drivers" | "trucks" | "shipments" | "analytics" | "settings";

const ROUTE_BY_HREF: Record<string, FleetRoute> = {
  "#overview": "dashboard",
  "#drivers": "drivers",
  "#trucks": "trucks",
  "#shipments": "shipments",
  "#analytics": "analytics",
  "#settings": "settings",
};

function App() {
  const [authed, setAuthed] = useState<boolean>(() => !!session.accessToken);
  useEffect(() => session.subscribe(() => setAuthed(!!session.accessToken)), []);

  const [activeRoute, setActiveRoute] = useState<FleetRoute>("dashboard");
  const [showTruckForm, setShowTruckForm] = useState(false);
  const { data, loading, error, actions } = useFleetData(authed);

  const overview = useFleetDashboardController(data);
  const driversView = useDriversDashboardController(data);
  const shipments = useShipmentDashboardController(data);
  const trucksView = useTrucksDashboardController(data);
  const analytics = useAnalyticsDashboardController(data);

  const sidebarLinks: SidebarLink[] = useMemo(
    () => [
      { label: "Dashboard", href: "#overview", icon: "dashboard", active: activeRoute === "dashboard" },
      { label: "Drivers", href: "#drivers", icon: "drivers", active: activeRoute === "drivers" },
      { label: "Trucks", href: "#trucks", icon: "trucks", active: activeRoute === "trucks" },
      { label: "Shipments", href: "#shipments", icon: "shipments", active: activeRoute === "shipments" },
      { label: "Analytics", href: "#analytics", icon: "analytics", active: activeRoute === "analytics" },
      { label: "Settings", href: "#settings", icon: "settings", active: activeRoute === "settings" },
    ],
    [activeRoute],
  );

  if (!authed) return <Login onLoggedIn={() => setAuthed(true)} />;

  const onNavigate = (href: SidebarLink["href"]) => {
    const route = ROUTE_BY_HREF[href];
    if (route) setActiveRoute(route);
  };

  const onAddDriver = async () => {
    const phone = window.prompt("Driver phone number (the driver must already have a Yene-Chinet driver account):");
    if (!phone) return;
    try {
      await actions.attachDriver({ phone: phone.trim() });
    } catch (err) {
      window.alert(errorText(err, "Could not attach the driver"));
    }
  };

  const onConfirmAssignment = async (orderId: string) => {
    const { driverId, truckId } = shipments.selection;
    if (!orderId || !driverId || !truckId) throw new Error("Choose an order, a driver and a truck.");
    const a = await actions.assign({ orderId, driverId, truckId });
    if (a?.status === "FAILED") throw new Error(a.failureReason || "Order service refused the assignment");
  };

  const searchPlaceholder =
    activeRoute === "drivers"
      ? "Search drivers, trucks..."
      : activeRoute === "trucks"
        ? "Search trucks, plate, or driver..."
        : activeRoute === "shipments"
          ? "Search loads, drivers..."
          : activeRoute === "analytics"
            ? "Search KPIs..."
            : "Search shipments, trucks, drivers...";

  const user = session.user;

  return (
    <AppLayout
      onNavigate={onNavigate}
      searchPlaceholder={searchPlaceholder}
      sidebarLinks={sidebarLinks}
      userName={user?.fullName}
      orgName={data.org?.name}
      onLogout={() => void fleetApi.logout()}
    >
      {(loading || error) && (
        <p className={error ? "empty-note fleet-error" : "empty-note"}>
          {error ? `${error} ` : "Loading fleet data…"}
          {error && (
            <button type="button" onClick={() => void actions.reload()}>
              Retry
            </button>
          )}
        </p>
      )}
      {activeRoute === "drivers" ? (
        <DriversDashboard drivers={driversView.drivers} stats={driversView.stats} onAddDriver={onAddDriver} onAssign={() => setActiveRoute("shipments")} />
      ) : activeRoute === "trucks" ? (
        <TrucksDashboard
          stats={trucksView.stats}
          trucks={trucksView.trucks}
          onRegister={() => setShowTruckForm(true)}
          registerForm={
            showTruckForm ? (
              <TruckForm
                drivers={data.drivers}
                onCancel={() => setShowTruckForm(false)}
                onSubmit={async (t) => {
                  await actions.addTruck(t);
                  setShowTruckForm(false);
                }}
              />
            ) : null
          }
        />
      ) : activeRoute === "shipments" ? (
        <ShipmentDashboard
          availableDrivers={shipments.availableDrivers}
          availableEquipment={shipments.availableEquipment}
          estimatedMargin={shipments.estimatedMargin}
          pendingShipments={shipments.pendingShipments}
          selectedSummary={shipments.selectedSummary}
          selectedOrderId={shipments.selection.orderId}
          onSelectShipment={shipments.select.order}
          onSelectDriver={shipments.select.driver}
          onSelectEquipment={shipments.select.truck}
          onConfirm={onConfirmAssignment}
        />
      ) : activeRoute === "analytics" ? (
        <AnalyticsDashboard
          metrics={analytics.metrics}
          revenueVsExpenses={analytics.revenueVsExpenses}
          topRoutes={analytics.topRoutes}
          utilization={analytics.utilization}
        />
      ) : activeRoute === "settings" ? (
        <OrgSettings org={data.org} onSaved={(input) => actions.updateOrg(input)} />
      ) : (
        <FleetOverview mapAlert={overview.mapAlert} mapMarkers={overview.mapMarkers} metrics={overview.metrics} recentActivity={overview.recentActivity} />
      )}
    </AppLayout>
  );
}

export default App;
