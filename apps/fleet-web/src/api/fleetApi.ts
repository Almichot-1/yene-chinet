import { api, apiPaged } from "./client";
import { session, type SessionUser } from "./session";

/**
 * Fleet portal API (design 5.6, fleet-service). Every /fleet/orgs/me call is scoped by
 * the orgId in the fleet owner's token. Money is integer santim on the wire.
 */

export interface OrgView {
  id: string;
  name: string;
  status: "PENDING" | "VERIFIED" | "REJECTED" | "SUSPENDED" | string;
  tinNumber?: string | null;
  phone?: string | null;
  email?: string | null;
  addressLine?: string | null;
  city?: string | null;
  createdAt: string;
  _count?: { members?: number; drivers?: number; trucks?: number };
  settings?: Record<string, unknown>;
}

export interface MemberView {
  id: string;
  userId: string;
  memberRole: string;
  fullName: string | null;
  phone: string | null;
  email: string | null;
  createdAt: string;
}

export interface MembersResponse {
  members: MemberView[];
  pendingInvites: Array<{ id: string; phone?: string | null; email?: string | null; memberRole: string; status: string; createdAt: string }>;
}

export interface DriverSnapshot {
  driverId: string;
  fullName?: string | null;
  online?: boolean;
  activeTripId?: string | null;
  ratingAvg?: number;
  completedTrips?: number;
  activeVehicle?: { id: string; plateNumber: string; vehicleType?: string | null; brand?: string | null; model?: string | null } | null;
}

export interface OrgDriverView {
  id: string;
  driverId: string;
  attachedAt: string;
  online: boolean;
  lastSeenAt?: string | null;
  driver: DriverSnapshot | null;
}

export interface TruckView {
  id: string;
  plateNumber: string;
  vehicleType: string;
  vehicleCategoryCode?: string | null;
  capacityKg: number;
  capacityM3?: number | null;
  brand?: string | null;
  model?: string | null;
  year?: number | null;
  status: "ACTIVE" | "INACTIVE" | "MAINTENANCE" | "RETIRED" | string;
  kycStatus: "PENDING" | "APPROVED" | "REJECTED" | string;
  assignedDriverId?: string | null;
  createdAt: string;
}

export interface AssignmentView {
  id: string;
  orderId: string;
  driverId: string;
  truckId: string;
  status: "REQUESTED" | "CONFIRMED" | "FAILED" | string;
  failureReason?: string | null;
  tripId?: string | null;
  createdAt: string;
}

export interface OverviewView {
  map: Array<{ driverId: string; lat: number; lng: number; heading?: number | null; updatedAt?: string | null; activeTripId?: string | null }>;
  activeTrips: Array<{ id: string; orderId?: string; driverId?: string; status?: string; requestNo?: string }>;
  today: {
    assignedOrders: number;
    deliveredTrips: number;
    revenueSantim: number;
    currency: string;
    onlineDrivers: number;
    totalDrivers: number;
    activeTrips: number;
  };
  trucks: Record<string, number>;
}

export interface AnalyticsView {
  range: { from: string; to: string };
  totals: { assignedOrders: number; deliveredTrips: number; revenueSantim: number; currency: string };
  utilization: Array<{ day: string; activeDrivers: number; onlineDrivers: number; trucks: number }>;
  revenue: Array<{ day: string; revenueSantim: number; deliveredTrips: number }>;
  driverUsage: Array<{ driverId: string; assignments: number }>;
}

/** Order view from order-service (GET /fleet/orgs/:orgId/orders). */
export interface OrgOrderView {
  id: string;
  requestNo: string;
  status: string;
  cargoType: string;
  cargoDescription?: string | null;
  weightKg?: number | null;
  vehicleCategoryCode?: string | null;
  truckType?: string | null;
  totalSantim?: number | null;
  subtotalSantim?: number | null;
  pickup?: { label?: string | null; addressLine1?: string | null; city?: string | null } | null;
  dropoff?: { label?: string | null; addressLine1?: string | null; city?: string | null } | null;
  pickupSchedule?: string | null;
  createdAt: string;
  driverId?: string | null;
}

export interface NewTruckInput {
  plateNumber: string;
  vehicleType: string;
  vehicleCategoryCode?: string | null;
  capacityKg: number;
  capacityM3?: number | null;
  brand?: string | null;
  model?: string | null;
  year?: number | null;
  assignedDriverId?: string | null;
}

interface AuthResult {
  user: SessionUser;
  tokens: { access: { token: string }; refresh: { token: string } };
}

export const fleetApi = {
  /** POST /auth/login — fleet owners log in with phone (or email) + password. */
  async login(identifier: string, password: string): Promise<SessionUser> {
    const isEmail = identifier.includes("@");
    const data = await api<AuthResult>("/auth/login", {
      method: "POST",
      auth: false,
      body: isEmail ? { email: identifier, password } : { phone: identifier, password },
    });
    if (data.user.role !== "FLEET_OWNER") {
      await api("/auth/logout", { method: "POST", body: { refreshToken: data.tokens.refresh.token } }).catch(() => undefined);
      throw new Error("This portal is for fleet owners. Your account role is " + data.user.role + ".");
    }
    session.set(data.user, data.tokens.access.token, data.tokens.refresh.token);
    return data.user;
  },

  async logout(): Promise<void> {
    const refreshToken = session.refreshToken;
    try {
      await api("/auth/logout", { method: "POST", body: refreshToken ? { refreshToken } : {} });
    } finally {
      session.clear();
    }
  },

  getOrg: () => api<OrgView>("/fleet/orgs/me"),
  updateOrg: (body: Partial<Pick<OrgView, "name" | "tinNumber" | "phone" | "email" | "addressLine" | "city">>) =>
    api<OrgView>("/fleet/orgs/me", { method: "PATCH", body }),
  members: () => api<MembersResponse>("/fleet/orgs/me/members"),
  invite: (body: { phone?: string; email?: string; memberRole?: "MANAGER" | "DISPATCHER" | "VIEWER" }) =>
    api("/fleet/orgs/me/members/invite", { method: "POST", body }),
  overview: () => api<OverviewView>("/fleet/orgs/me/overview"),
  drivers: () => api<OrgDriverView[]>("/fleet/orgs/me/drivers"),
  attachDriver: (body: { driverId?: string; phone?: string }) => api("/fleet/orgs/me/drivers", { method: "POST", body }),
  trucks: () => api<TruckView[]>("/fleet/orgs/me/trucks"),
  addTruck: (body: NewTruckInput) => api<TruckView>("/fleet/orgs/me/trucks", { method: "POST", body }),
  assignments: (status?: string) => apiPaged<AssignmentView>("/fleet/orgs/me/assignments", { query: { status, limit: 50 } }),
  /** Assign an order to an org driver and truck (fleet calls order-service /internal/orders/:id/assign). */
  assign: (body: { orderId: string; driverId: string; truckId: string }) =>
    api<AssignmentView>("/fleet/orgs/me/assignments", { method: "POST", body, idempotent: true }),
  analytics: (from?: string, to?: string) => api<AnalyticsView>("/fleet/orgs/me/analytics", { query: { from, to } }),
  /** Orders assigned to org drivers (order-service, design 5.7). */
  orgOrders: (orgId: string, status?: string) => apiPaged<OrgOrderView>(`/fleet/orgs/${orgId}/orders`, { query: { status, limit: 50 } }),
};

export const etb = (santim: number | null | undefined) =>
  `ETB ${((santim ?? 0) / 100).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
