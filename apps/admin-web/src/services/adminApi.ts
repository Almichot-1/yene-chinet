import { axiosClient } from './api/axiosClient';
import type {
  ApiResponse,
  PaginatedResponse,
  PaginationMeta,
  LoginResponseData,
  OverviewAnalytics,
  RevenueAnalytics,
  UserItem,
  DriverItem,
  DriverAnalytics,
  VehicleItem,
  OrganizationItem,
  CompanyItem,
  KycCaseItem,
  KycCaseDetail,
  KycRejectionReason,
  FreightRequestItem,
  LocationItem,
  TripItem,
  TripRouteData,
  WalletItem,
  TransactionItem,
  WithdrawalItem,
  DisputeItem,
  DisputeDecision,
  SystemSettings,
  AuditLogItem,
  PricingCatalogData,
  VehicleCategory,
  Unit,
  MaterialCategory,
  ItemRate,
  TripRule,
  PricingVersion,
  CatalogAuditItem,
  QuotePreviewPayload,
  QuotePreviewResult,
  MarketPerformanceData,
} from '../types/admin';
import type { FleetSnapshotEntry } from '../lib/liveFleet';
import { etbToSantim, mapEtbRecordToSantim, mapSantimRecordToEtb, santimToEtb, santimToEtbOrNull } from '../lib/money';
import { newIdempotencyKey } from '../lib/apiError';

/**
 * Admin API client for the microservices backend. Every path goes through the API
 * Gateway (/api/v1, design 8.2), which routes /admin/<resource> to the owning service:
 * users/audit/disputes/settings/exports/dashboard -> admin-service, user status -> identity,
 * customers -> customer, drivers/vehicles/kyc -> supply, orgs -> fleet, orders/pricing -> order,
 * trips -> trip, wallets/withdrawals/payments/ledger -> payment, matching -> matching,
 * notifications -> notification.
 *
 * Wire values are design values: UPPER_CASE statuses and integer santim. The adapters below
 * turn santim into ETB numbers for display and ETB input back into santim.
 */

// ---------------------------------------------------------------------------- helpers

type Raw = Record<string, any>;

const toMeta = (meta: Partial<PaginationMeta> | undefined, count: number): PaginationMeta => {
  const total = Number(meta?.total ?? count);
  const limit = Number(meta?.limit ?? (count || 1));
  return { total, page: Number(meta?.page ?? 1), limit, totalPages: Math.max(1, Math.ceil(total / Math.max(1, limit))) };
};

function page<T>(body: any, map: (row: Raw) => T): PaginatedResponse<T> {
  const rows: Raw[] = Array.isArray(body?.data) ? body.data : Array.isArray(body?.data?.items) ? body.data.items : [];
  return { success: body?.success ?? true, message: body?.message, data: rows.map(map), meta: toMeta(body?.meta, rows.length) };
}

function one<T>(body: any, map: (row: Raw) => T): ApiResponse<T> {
  return { success: body?.success ?? true, message: body?.message, data: map(body?.data ?? {}) };
}

const passthrough = <T>(row: Raw) => row as T;

const idem = () => ({ headers: { 'Idempotency-Key': newIdempotencyKey() } });

const person = (id?: string | null, fullName?: string | null, extra: Raw = {}) => ({
  id: id ?? '',
  fullName: fullName ?? '',
  phone: extra.phone ?? '',
  email: extra.email ?? '',
  ...extra,
});

/** Old filter values (lowercase) are still accepted by some screens; the wire wants design values. */
const upper = (v?: string | null) => (v ? String(v).toUpperCase() : undefined);

/**
 * List endpoints of the business services return account ids, not names (names live in
 * identity). The admin screens show names, so they are looked up through admin-service
 * GET /admin/users/:id, cached for the session and fail soft.
 */
type Party = { id: string; fullName: string; phone: string; email: string; role?: string };
const partyCache = new Map<string, Promise<Party | null>>();

function lookupParty(id: string): Promise<Party | null> {
  let hit = partyCache.get(id);
  if (!hit) {
    hit = axiosClient
      .get(`/admin/users/${id}`)
      .then((r) => {
        const u = r.data?.data ?? {};
        return { id, fullName: u.fullName ?? '', phone: u.phone ?? '', email: u.email ?? '', role: u.role };
      })
      .catch(() => null);
    partyCache.set(id, hit);
  }
  return hit;
}

async function partiesFor(ids: Array<string | null | undefined>): Promise<Map<string, Party>> {
  const unique = [...new Set(ids.filter((x): x is string => typeof x === 'string' && x.length > 0))];
  const found = await Promise.all(unique.map((id) => lookupParty(id)));
  const map = new Map<string, Party>();
  found.forEach((p) => p && map.set(p.id, p));
  return map;
}

// ---------------------------------------------------------------------------- adapters

const mapUser = (u: Raw): UserItem => ({
  id: u.id,
  fullName: u.fullName ?? '',
  phone: u.phone ?? '',
  email: u.email ?? '',
  role: u.role,
  status: u.status,
  profileImageUrl: u.profileImageUrl ?? null,
  lastLoginAt: u.lastLoginAt ?? null,
  createdAt: u.createdAt,
  updatedAt: u.updatedAt ?? u.createdAt,
  walletAccount: u.walletAccount ?? null,
  customerProfile: u.customerProfile ?? null,
  driverProfile: u.driverProfile ?? null,
  companyProfile: u.customerProfile?.companyName
    ? { companyName: u.customerProfile.companyName, tinNumber: u.customerProfile.tinNumber ?? null }
    : (u.organization ?? null),
});

const mapVehicle = (v: Raw | null | undefined): VehicleItem | null =>
  v
    ? {
        id: v.id,
        organizationId: v.orgId ?? v.organizationId ?? null,
        ownerUserId: v.ownerDriverId ?? v.ownerUserId ?? null,
        plateNumber: v.plateNumber,
        vin: v.vin ?? null,
        vehicleType: v.vehicleType ?? v.vehicleCategoryCode ?? '',
        vehicleCategoryCode: v.vehicleCategoryCode ?? null,
        brand: v.brand ?? null,
        model: v.model ?? null,
        year: v.year ?? null,
        capacityKg: v.capacityKg ?? null,
        capacityM3: v.capacityM3 ?? null,
        status: v.status ?? 'ACTIVE',
        verificationStatus: v.verificationStatus ?? null,
        verified: v.verified ?? v.verificationStatus === 'VERIFIED',
        createdAt: v.createdAt,
        updatedAt: v.updatedAt,
      }
    : null;

const mapDriver = (d: Raw): DriverItem => ({
  userId: d.driverId ?? d.userId,
  organizationId: d.orgId ?? d.organizationId ?? null,
  nationalIdNumber: d.nationalIdNumber ?? null,
  licenseNumber: d.licenseNumber ?? null,
  approvalStatus: d.approvalStatus ?? d.status,
  kycStatus: d.kycStatus ?? null,
  onlineStatus: Boolean(d.onlineStatus ?? d.online),
  isEligibleForMatching: Boolean(d.isEligibleForMatching),
  ratingAvg: Number(d.ratingAvg ?? 0),
  ratingCount: d.ratingCount ?? 0,
  acceptedJobs: d.acceptedJobs,
  totalOfferedJobs: d.totalOfferedJobs,
  completedTrips: Number(d.completedTrips ?? 0),
  cancelledTrips: Number(d.cancelledTrips ?? 0),
  penaltyBalance: santimToEtb(d.penaltyBalanceSantim),
  activeDispute: d.activeDispute ?? false,
  insuranceExpiry: d.insuranceExpiry ?? null,
  createdAt: d.createdAt,
  updatedAt: d.updatedAt ?? d.createdAt,
  user: { id: d.driverId ?? d.userId, fullName: d.fullName ?? '', phone: d.phone ?? '', email: d.email ?? '', status: d.approvalStatus ?? d.status ?? '' },
  activeVehicle: mapVehicle(d.activeVehicle),
  organization: null,
});

const mapPoint = (p: Raw | null | undefined): LocationItem | null =>
  p
    ? {
        id: '',
        addressLine1: p.addressLine1 ?? p.label ?? '',
        addressLine2: p.addressLine2 ?? null,
        city: p.city ?? null,
        region: p.region ?? null,
        country: p.country ?? 'Ethiopia',
        latitude: Number(p.latitude ?? p.lat),
        longitude: Number(p.longitude ?? p.lng),
      }
    : null;

const mapTrip = (t: Raw | null | undefined): TripItem | null => {
  if (!t || !t.id) return null;
  return {
    id: t.id,
    freightRequestId: t.orderId,
    assignedDriverUserId: t.driverId ?? null,
    assignedVehicleId: t.vehicleId ?? null,
    status: t.status,
    scheduledPickupAt: t.scheduledPickupAt ?? null,
    startedAt: t.startedAt ?? null,
    completedAt: t.deliveredAt ?? t.completedAt ?? null,
    pickupConfirmedAt: t.pickupConfirmedAt ?? null,
    deliveryConfirmedAt: t.deliveryConfirmedAt ?? null,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    freightRequest: {
      id: t.orderId,
      requestNo: t.requestNo ?? '',
      customerUserId: t.customerId ?? '',
      cargoType: t.cargoType ?? '',
      cargoDescription: t.cargoDescription ?? null,
      weightKg: t.weightKg ?? null,
      volumeM3: t.volumeM3 ?? null,
      totalPrice: santimToEtbOrNull(t.totalSantim),
      currency: t.currency ?? 'ETB',
      status: t.orderStatus ?? 'ASSIGNED',
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
      customer: person(t.customerId, t.customerName),
      pickupLocation: mapPoint({ ...(t.pickup ?? {}), lat: t.pickupLat, lng: t.pickupLng, addressLine1: t.pickupAddress || t.pickup?.addressLine1 }),
      dropoffLocation: mapPoint({ ...(t.dropoff ?? {}), lat: t.dropoffLat, lng: t.dropoffLng, addressLine1: t.dropoffAddress || t.dropoff?.addressLine1 }),
    },
    assignedDriver: t.driverId ? person(t.driverId, t.driverName ?? null) : null,
    assignedVehicle: null,
  };
};

const mapOrder = (o: Raw): FreightRequestItem => ({
  id: o.id,
  requestNo: o.requestNo,
  customerUserId: o.customerId,
  cargoType: o.cargoType,
  cargoDescription: o.cargoDescription ?? null,
  weightKg: o.weightKg ?? null,
  volumeM3: o.volumeM3 ?? null,
  fragile: o.fragile,
  requiresLiftgate: o.requiresLiftgate,
  estimatedPrice: santimToEtbOrNull(o.subtotalSantim),
  totalPrice: santimToEtbOrNull(o.totalSantim),
  serviceFee: santimToEtbOrNull(o.platformFeeSantim),
  currency: o.currency ?? 'ETB',
  status: o.status,
  driverId: o.driverId ?? null,
  tripId: o.tripId ?? null,
  paid: o.paid,
  cancelReason: o.cancelReason ?? null,
  statusHistory: o.statusHistory,
  createdAt: o.createdAt,
  updatedAt: o.updatedAt,
  customer: person(o.customerId, o.customerName ?? null),
  pickupLocation: mapPoint(o.pickup),
  dropoffLocation: mapPoint(o.dropoff ?? o.destination),
  trip: o.trip ? mapTrip(o.trip) : o.tripId ? { id: o.tripId, status: null } : null,
  candidateOffers: Array.isArray(o.matching?.offers) ? o.matching.offers : [],
  matchRuns: Array.isArray(o.matching?.runs) ? o.matching.runs : o.matching ? [o.matching] : [],
});

const mapWallet = (w: Raw): WalletItem => ({
  id: w.id,
  userId: w.userId,
  balance: santimToEtb(w.balanceSantim),
  currency: w.currency ?? 'ETB',
  createdAt: w.createdAt,
  updatedAt: w.updatedAt,
  user: { id: w.userId, fullName: w.fullName ?? '', phone: w.phone ?? '', email: w.email ?? '', role: w.role ?? '' },
});

const mapEntry = (e: Raw): TransactionItem => ({
  id: e.id,
  walletId: e.walletId ?? '',
  amount: santimToEtb(e.amountSantim),
  type: e.type,
  category: e.category ?? null,
  kind: e.kind ?? null,
  description: e.description ?? null,
  reference: e.reference ?? null,
  currency: 'ETB',
  tripId: null,
  orderId: e.orderId ?? null,
  createdAt: e.createdAt,
  wallet: { id: e.walletId ?? '', userId: e.userId ?? '', balance: 0, currency: 'ETB', user: person(e.userId, e.fullName ?? null) },
});

const mapWithdrawal = (w: Raw): WithdrawalItem => ({
  id: w.id,
  driverId: w.userId,
  amount: santimToEtb(w.amountSantim),
  status: w.status,
  method: w.method ?? null,
  bankName: w.bankName ?? null,
  accountNumber: w.accountNumber ?? null,
  accountHolder: w.accountHolder ?? null,
  phone: w.phone ?? null,
  bankDetails: null,
  bankReference: w.bankReference ?? null,
  transactionId: w.transactionId ?? null,
  rejectionReason: w.rejectionReason ?? null,
  processedAt: w.processedAt ?? null,
  createdAt: w.createdAt,
  updatedAt: w.updatedAt,
  driver: person(w.userId, w.fullName ?? w.accountHolder ?? null, { phone: w.phone ?? '' }),
});

const mapDispute = (d: Raw): DisputeItem => ({
  id: d.id,
  tripId: d.tripId ?? null,
  orderId: d.orderId ?? null,
  driverId: d.driverId ?? null,
  customerId: d.customerId ?? null,
  openedById: d.openedById ?? null,
  openedByRole: d.openedByRole ?? null,
  reason: d.reason ?? d.reasonCode,
  description: d.description ?? null,
  status: d.status,
  resolutionNotes: d.resolution?.notes ?? null,
  resolution: d.resolution ?? null,
  orderTotalSantim: d.orderTotalSantim ?? null,
  assignedToId: d.assignedToId ?? null,
  resolvedAt: d.resolvedAt ?? null,
  createdAt: d.createdAt,
  updatedAt: d.updatedAt,
  trip: null,
  driver: d.driver ?? (d.driverId ? person(d.driverId, null) : null),
  customer: d.customer ?? (d.customerId ? person(d.customerId, null) : null),
  openedBy: d.openedBy ?? (d.openedById ? person(d.openedById, null, { role: d.openedByRole ?? undefined }) : null),
});

const mapAudit = (a: Raw): AuditLogItem => ({
  id: a.id,
  adminUserId: a.actorId ?? '',
  action: a.action,
  targetType: a.entityType ?? null,
  targetId: a.entityId ?? null,
  metadata: {
    source: a.source,
    actorRole: a.actorRole,
    reason: a.reason,
    before: a.before,
    after: a.after,
    eventType: a.eventType,
    topic: a.topic,
    requestId: a.requestId,
  },
  createdAt: a.createdAt,
});

const mapSettings = (s: Raw): SystemSettings => ({
  platformServiceFeePercentage: Number(s.platformServiceFeePercentage ?? 0),
  maxMatchingRadiusKm: Number(s.maxMatchingRadiusKm ?? 0),
  driverCancellationPenalty: santimToEtb(s.driverCancellationPenaltySantim),
  otpExpiryMinutes: Number(s.otpExpiryMinutes ?? 5),
  disputeWindowHours: s.disputeWindowHours,
  unpaidOrderTimeoutMinutes: s.unpaidOrderTimeoutMinutes,
  featureFlags: s.featureFlags ?? {},
});

// Pricing: santim on the wire, ETB in the console.
const mapVehicleCategory = (v: Raw): VehicleCategory => ({
  ...(v as VehicleCategory),
  baseFare: santimToEtb(v.baseFareSantim),
  minimumFare: santimToEtb(v.minimumFareSantim),
  perKmRate: santimToEtb(v.perKmRateSantim),
});

const mapRate = (r: Raw): ItemRate => ({
  ...(r as ItemRate),
  rate: santimToEtb(r.rateSantim),
  tiers: Array.isArray(r.tiers) ? r.tiers.map((t: Raw) => ({ id: t.id, itemRateId: t.rateCardId ?? t.itemRateId, minQty: Number(t.minQty), maxQty: t.maxQty ?? null, rate: santimToEtb(t.rateSantim) })) : [],
  vehicleCategory: r.vehicleCategory ? mapVehicleCategory(r.vehicleCategory) : null,
});

/** Old transaction categories -> ledger transaction kinds (payment-service). */
const CATEGORY_TO_KIND: Record<string, string> = {
  trip_earning: 'DELIVERY_PAYOUT',
  withdrawal: 'WITHDRAWAL_PAYOUT',
  refund: 'REFUND',
  bonus: 'ADJUSTMENT',
  adjustment: 'ADJUSTMENT',
  commission: 'COMMISSION',
};

const SANTIM_RULE_KEYS = new Set(['serviceFees', 'roadAdjustments']);
const mapRule = (r: Raw): TripRule => ({
  id: r.id ?? r.key,
  key: r.key,
  value: SANTIM_RULE_KEYS.has(r.key) ? mapSantimRecordToEtb(r.value) : r.value,
  description: r.description ?? null,
});
const ruleValueToWire = (key: string, value: any) => (SANTIM_RULE_KEYS.has(key) ? mapEtbRecordToSantim(value) : value);

const mapVersion = (v: Raw): PricingVersion => ({ ...(v as PricingVersion), publishedByUserId: v.publishedBy ?? v.publishedByUserId ?? null });

const vehicleCategoryToWire = (p: Partial<VehicleCategory>) => {
  const { baseFare, minimumFare, perKmRate, createdAt: _c, updatedAt: _u, ...rest } = p as Raw;
  return {
    ...rest,
    ...(baseFare !== undefined ? { baseFareSantim: etbToSantim(baseFare) } : {}),
    ...(minimumFare !== undefined ? { minimumFareSantim: etbToSantim(minimumFare) } : {}),
    ...(perKmRate !== undefined ? { perKmRateSantim: etbToSantim(perKmRate) } : {}),
  };
};

const rateToWire = (p: Partial<ItemRate>) => {
  const { rate, tiers, materialCategory: _m, unit: _u, vehicleCategory: _v, createdAt: _c, updatedAt: _up, ...rest } = p as Raw;
  return {
    ...rest,
    ...(rate !== undefined ? { rateSantim: etbToSantim(rate) } : {}),
    ...(Array.isArray(tiers)
      ? { tiers: tiers.map((t: Raw) => ({ minQty: t.minQty, maxQty: t.maxQty ?? null, rateSantim: etbToSantim(t.rate) })) }
      : {}),
  };
};

const mapQuote = (q: Raw): QuotePreviewResult => {
  const b = q.breakdown ?? {};
  return {
    status: q.status,
    currency: q.currency ?? 'ETB',
    pricingVersion: q.pricingVersion,
    distanceKm: q.distanceKm,
    vehicleCategory: q.vehicleCategory ?? undefined,
    breakdown: {
      base: santimToEtb(b.baseSantim),
      distance: santimToEtb(b.distanceSantim),
      items: (b.items ?? []).map((l: Raw) => ({
        materialCategoryId: l.materialCategoryId,
        materialName: l.materialName,
        unitId: l.unitId,
        unitCode: l.unitCode,
        quantity: l.quantity,
        appliedRate: santimToEtbOrNull(l.appliedRateSantim),
        lineTotal: santimToEtbOrNull(l.lineTotalSantim),
        rateSource: l.rateSource,
      })),
      services: santimToEtb(b.servicesSantim),
      adjustments: santimToEtb(b.adjustmentsSantim),
      seasonal: santimToEtb(b.seasonalSantim),
      discounts: santimToEtb(b.discountsSantim),
      subtotal: santimToEtb(b.subtotalSantim),
      minimumApplied: Boolean(b.minimumApplied),
      vat: santimToEtb(b.vatSantim),
      // The whole-ETB rounding (design pricing rule 8) is shown with the platform fee.
      platformFee: santimToEtb((b.platformFeeSantim ?? 0) + (b.roundingSantim ?? 0)),
      total: santimToEtb(b.totalSantim),
    },
    capacity: q.capacity ?? undefined,
    warnings: q.warnings ?? [],
    confidence: q.confidence ?? 'LOW',
  };
};

// ---------------------------------------------------------------------------- API

export const adminApi = {
  // Authentication — identity-service. Staff log in with email + password.
  login: async (email: string, password: string) => {
    const res = await axiosClient.post<ApiResponse<LoginResponseData>>('/auth/login', { email, password });
    return res.data;
  },

  logout: async (refreshToken?: string | null) => {
    const res = await axiosClient.post<ApiResponse<null>>('/auth/logout', refreshToken ? { refreshToken } : {});
    return res.data;
  },

  // Analytics — admin-service (money in santim on the wire).
  getOverview: async (): Promise<ApiResponse<OverviewAnalytics>> => {
    const res = await axiosClient.get('/admin/analytics/overview');
    return one(res.data, (d) => ({
      fleet: {
        activeDrivers: Number(d.fleet?.activeDrivers ?? 0),
        totalDrivers: Number(d.fleet?.totalDrivers ?? 0),
        activeVehicles: Number(d.fleet?.activeVehicles ?? 0),
        totalVehicles: Number(d.fleet?.totalVehicles ?? 0),
      },
      operations: {
        activeTrips: Number(d.operations?.activeTrips ?? 0),
        completedTrips: Number(d.operations?.completedTrips ?? 0),
        totalTrips: Number(d.operations?.totalTrips ?? 0),
      },
      financials: {
        totalRevenue: santimToEtb(d.financials?.totalRevenueSantim),
        totalServiceFee: santimToEtb(d.financials?.totalServiceFeeSantim),
        currency: d.financials?.currency ?? 'ETB',
      },
      pendingActions: {
        // KYC cases replace the old per-document queues (user + vehicle documents).
        pendingUserDocuments: Number(d.pendingActions?.pendingKycCases ?? 0),
        pendingVehicleDocuments: 0,
        pendingWithdrawals: Number(d.pendingActions?.pendingWithdrawals ?? 0),
        openDisputes: Number(d.pendingActions?.openDisputes ?? 0),
      },
    }));
  },

  getRevenue: async (range: string = '30d'): Promise<ApiResponse<RevenueAnalytics>> => {
    const res = await axiosClient.get('/admin/analytics/revenue', { params: { range } });
    return one(res.data, (d) => ({
      range: d.range ?? range,
      totalRevenue: santimToEtb(d.totalRevenueSantim),
      dataPoints: (d.dataPoints ?? []).map((p: Raw) => ({
        date: p.date,
        grossRevenue: santimToEtb(p.grossRevenueSantim),
        netPlatformFee: santimToEtb(p.netPlatformFeeSantim),
        tripCount: p.tripCount,
      })),
    }));
  },

  getDashboardSummary: async () => {
    const res = await axiosClient.get<ApiResponse<Raw>>('/admin/dashboard/summary');
    return res.data;
  },

  // Users — search across roles in admin-service (from identity); status changes in identity.
  getUsers: async (params?: { page?: number; limit?: number; role?: string; status?: string; search?: string }) => {
    const res = await axiosClient.get('/admin/users', {
      params: { ...params, role: upper(params?.role), status: upper(params?.status) },
    });
    return page(res.data, mapUser);
  },

  getUserById: async (id: string): Promise<ApiResponse<UserItem>> => {
    const res = await axiosClient.get(`/admin/users/${id}`);
    const user = one(res.data, mapUser);
    // Wallets live in payment-service; enrich the detail view, fail soft.
    try {
      const w = await axiosClient.get('/admin/wallets', { params: { userId: id, limit: 1 } });
      const wallet = Array.isArray(w.data?.data) ? w.data.data[0] : null;
      if (wallet) user.data.walletAccount = { id: wallet.id, userId: wallet.userId, balance: santimToEtb(wallet.balanceSantim), currency: wallet.currency ?? 'ETB' };
    } catch {
      /* wallet is optional */
    }
    return user;
  },

  /** PATCH /admin/users/:id/status (identity). Accepts ACTIVE | SUSPENDED | REJECTED | PENDING. */
  updateUserStatus: async (id: string, status: string, reason?: string) => {
    const res = await axiosClient.patch(`/admin/users/${id}/status`, { status: upper(status), ...(reason ? { reason } : {}) });
    return one(res.data, mapUser);
  },

  suspendUser: async (id: string, reason?: string) => {
    const res = await axiosClient.post(`/admin/users/${id}/suspend`, reason ? { reason } : {});
    return one(res.data, mapUser);
  },

  changeUserRole: async (id: string, role: string, reason?: string) => {
    const res = await axiosClient.patch(`/admin/users/${id}/roles`, { role: upper(role), ...(reason ? { reason } : {}) });
    return one(res.data, mapUser);
  },

  /** Old /admin/customers/:id/requests -> order-service /admin/orders?customerId=. */
  getCustomerRequests: async (customerId: string, params?: { page?: number; limit?: number }) => {
    const res = await axiosClient.get('/admin/orders', { params: { ...params, customerId } });
    return page(res.data, mapOrder);
  },

  getCustomers: async (params?: { page?: number; limit?: number; search?: string; company?: boolean }) => {
    const res = await axiosClient.get('/admin/customers', { params });
    return page(res.data, passthrough<Raw>);
  },

  // Organizations — fleet-service.
  getOrganizations: async (params?: { page?: number; limit?: number; search?: string; status?: string }) => {
    const res = await axiosClient.get('/admin/orgs', { params: { ...params, status: upper(params?.status) } });
    return page(res.data, (o): OrganizationItem => ({
      id: o.id,
      name: o.name,
      commercialRegistrationNumber: o.tinNumber ?? null,
      contactPhone: o.phone ?? o.createdBy?.phone ?? null,
      contactEmail: o.email ?? o.createdBy?.email ?? null,
      isVerified: o.status === 'VERIFIED',
      createdAt: o.createdAt,
      updatedAt: o.updatedAt,
      _count: { drivers: o._count?.drivers ?? 0, vehicles: o._count?.trucks ?? 0 },
    }));
  },

  verifyOrganization: async (id: string, approve = true, reason?: string) => {
    const res = await axiosClient.post(`/admin/orgs/${id}/verify`, { approve, ...(reason ? { reason } : {}) });
    return res.data as ApiResponse<Raw>;
  },

  /** Old /admin/companies -> customer-service customers that have a company profile. */
  getCompanies: async (params?: { page?: number; limit?: number }) => {
    const res = await axiosClient.get('/admin/customers', { params: { ...params, company: true } });
    return page(res.data, (c): CompanyItem => ({
      userId: c.userId,
      companyName: c.companyName ?? '',
      taxId: c.tinNumber ?? null,
      contactPersonName: c.fullName ?? null,
      contactPersonPhone: c.phone ?? null,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    }));
  },

  // Drivers & vehicles — supply-service.
  getDrivers: async (params?: {
    page?: number;
    limit?: number;
    approvalStatus?: string;
    onlineStatus?: boolean;
    isEligibleForMatching?: boolean;
    search?: string;
  }) => {
    const res = await axiosClient.get('/admin/drivers', {
      params: {
        page: params?.page,
        limit: params?.limit,
        search: params?.search,
        approvalStatus: upper(params?.approvalStatus),
        online: params?.onlineStatus,
        isEligibleForMatching: params?.isEligibleForMatching,
      },
    });
    return page(res.data, mapDriver);
  },

  getDriverById: async (id: string) => {
    const res = await axiosClient.get(`/admin/drivers/${id}`);
    return one(res.data, mapDriver);
  },

  updateDriver: async (
    id: string,
    payload: { isEligibleForMatching?: boolean; penaltyBalance?: number; organizationId?: string | null; approvalStatus?: string; reason?: string }
  ) => {
    const { penaltyBalance, approvalStatus, ...rest } = payload;
    const res = await axiosClient.patch(`/admin/drivers/${id}`, {
      ...rest,
      ...(penaltyBalance !== undefined ? { penaltyBalanceSantim: etbToSantim(penaltyBalance) } : {}),
      ...(approvalStatus ? { approvalStatus: upper(approvalStatus) } : {}),
    });
    return one(res.data, mapDriver);
  },

  getDriverAnalytics: async (id: string): Promise<ApiResponse<DriverAnalytics>> => {
    const res = await axiosClient.get(`/admin/drivers/${id}/analytics`);
    const analytics = one(res.data, (a) => ({
      ratingAvg: Number(a.ratingAvg ?? 0),
      completedTrips: Number(a.completedTrips ?? 0),
      cancelledTrips: Number(a.cancelledTrips ?? 0),
      acceptanceRate: Number(a.acceptanceRate ?? 0),
      totalEarnings: 0,
      penaltyBalance: santimToEtb(a.penaltyBalanceSantim),
    }));
    // Earnings are owned by payment-service: sum the driver's credited ledger entries (first page).
    try {
      const tx = await axiosClient.get('/admin/transactions', { params: { userId: id, type: 'credit', kind: 'DELIVERY_PAYOUT', limit: 100 } });
      const rows: Raw[] = Array.isArray(tx.data?.data) ? tx.data.data : [];
      analytics.data.totalEarnings = santimToEtb(rows.reduce((s, r) => s + Number(r.amountSantim ?? 0), 0));
    } catch {
      /* optional */
    }
    return analytics;
  },

  /** Online drivers with position and active trips (admin-service /admin/dispatch/map). */
  getLiveFleet: async (): Promise<ApiResponse<FleetSnapshotEntry[]>> => {
    const res = await axiosClient.get('/admin/dispatch/map');
    const drivers: Raw[] = Array.isArray(res.data?.data?.drivers) ? res.data.data.drivers : Array.isArray(res.data?.data) ? res.data.data : [];
    return { success: true, data: drivers as FleetSnapshotEntry[] };
  },

  getVehicles: async (params?: { page?: number; limit?: number; vehicleType?: string; status?: string; organizationId?: string }) => {
    const res = await axiosClient.get('/admin/vehicles', {
      params: { page: params?.page, limit: params?.limit, vehicleType: params?.vehicleType, status: upper(params?.status), orgId: params?.organizationId },
    });
    return page(res.data, (v) => mapVehicle(v)!);
  },

  getVehicleById: async (id: string) => {
    const res = await axiosClient.get(`/admin/vehicles/${id}`);
    return one(res.data, (v) => mapVehicle(v)!);
  },

  updateVehicleStatus: async (id: string, status: string, reason?: string) => {
    const res = await axiosClient.patch(`/admin/vehicles/${id}/status`, { status: upper(status), ...(reason ? { reason } : {}) });
    return one(res.data, (v) => mapVehicle(v)!);
  },

  // KYC queue — supply-service (replaces the old per-document review).
  getKycCases: async (params?: { status?: string; type?: string; page?: number; limit?: number }) => {
    const res = await axiosClient.get('/admin/kyc/cases', { params: { ...params, status: upper(params?.status), type: upper(params?.type) } });
    return page(res.data, passthrough<KycCaseItem>);
  },

  getKycCase: async (id: string) => {
    const res = await axiosClient.get<ApiResponse<KycCaseDetail>>(`/admin/kyc/cases/${id}`);
    return res.data;
  },

  approveKycCase: async (id: string, payload: { notes?: string; expiresAt?: string }) => {
    const res = await axiosClient.post<ApiResponse<KycCaseItem>>(`/admin/kyc/cases/${id}/approve`, payload);
    return res.data;
  },

  rejectKycCase: async (id: string, payload: { reasonCode: string; notes?: string }) => {
    const res = await axiosClient.post<ApiResponse<KycCaseItem>>(`/admin/kyc/cases/${id}/reject`, payload);
    return res.data;
  },

  requestKycInfo: async (id: string, payload: { reasonCode?: string; notes?: string }) => {
    const res = await axiosClient.post<ApiResponse<KycCaseItem>>(`/admin/kyc/cases/${id}/request_info`, payload);
    return res.data;
  },

  getKycRejectionReasons: async () => {
    const res = await axiosClient.get<ApiResponse<KycRejectionReason[]>>('/admin/kyc/rejection-reasons');
    return res.data;
  },

  // Orders — order-service (old "requests").
  getRequests: async (params?: { page?: number; limit?: number; status?: string; cargoType?: string; search?: string }) => {
    const res = await axiosClient.get('/admin/orders', { params: { ...params, status: params?.status ? params.status.toUpperCase() : undefined } });
    return page(res.data, mapOrder);
  },

  getRequestById: async (id: string) => {
    const res = await axiosClient.get(`/admin/orders/${id}`);
    return one(res.data, mapOrder);
  },

  cancelRequest: async (id: string, reason: string) => {
    const res = await axiosClient.post(`/admin/orders/${id}/cancel`, { reason });
    return one(res.data, mapOrder);
  },

  // Trips — trip-service. `status` accepts one status or a comma-separated list.
  getTrips: async (params?: { page?: number; limit?: number; status?: string; driverId?: string }) => {
    const res = await axiosClient.get('/admin/trips', { params: { ...params, status: params?.status ? params.status.toUpperCase() : undefined } });
    const result = page(res.data, (t) => mapTrip(t)!);
    const names = await partiesFor(result.data.map((t) => t.assignedDriverUserId));
    result.data = result.data.map((t) => {
      const p = t.assignedDriverUserId ? names.get(t.assignedDriverUserId) : undefined;
      return p && !t.assignedDriver?.fullName ? { ...t, assignedDriver: p } : t;
    });
    return result;
  },

  getTripById: async (id: string) => {
    const res = await axiosClient.get(`/admin/trips/${id}`);
    const result = one(res.data, (t) => mapTrip(t)!);
    const driverId = result.data?.assignedDriverUserId;
    if (driverId && !result.data.assignedDriver?.fullName) {
      const p = await lookupParty(driverId);
      if (p) result.data.assignedDriver = p;
    }
    return result;
  },

  getTripRoute: async (id: string, params?: { originLat?: number; originLng?: number }) => {
    const res = await axiosClient.get<ApiResponse<TripRouteData>>(`/trips/${id}/route`, { params });
    return res.data;
  },

  // Finance — payment-service (wallet ledger).
  getWallets: async (params?: { page?: number; limit?: number; search?: string }) => {
    const res = await axiosClient.get('/admin/wallets', { params });
    const result = page(res.data, mapWallet);
    const names = await partiesFor(result.data.map((w) => w.userId));
    result.data = result.data.map((w) => {
      const p = names.get(w.userId);
      return p ? { ...w, user: { ...w.user, fullName: p.fullName, phone: p.phone, email: p.email, role: p.role ?? '' } } : w;
    });
    return result;
  },

  /**
   * Manual ledger adjustment (design 5.10: Super Admin, reason required, audited).
   * `amount` is ETB; the wire takes santim.
   */
  adjustWallet: async (userId: string, payload: { amount: number; type: 'credit' | 'debit'; category: string; description?: string }) => {
    const res = await axiosClient.post(
      '/admin/ledger/adjustment',
      {
        userId,
        amountSantim: etbToSantim(payload.amount),
        type: payload.type,
        category: payload.category,
        reason: payload.description?.trim() || `Manual ${payload.type} (${payload.category})`,
      },
      idem(),
    );
    return res.data as ApiResponse<Raw>;
  },

  getTransactions: async (params?: { page?: number; limit?: number; type?: string; category?: string; walletId?: string; userId?: string; search?: string }) => {
    const res = await axiosClient.get('/admin/transactions', {
      params: { page: params?.page, limit: params?.limit, type: params?.type, kind: params?.category ? CATEGORY_TO_KIND[params.category] ?? params.category : undefined, walletId: params?.walletId, userId: params?.userId ?? (params?.search && /^[0-9a-f-]{36}$/i.test(params.search) ? params.search : undefined) },
    });
    const result = page(res.data, mapEntry);
    const names = await partiesFor(result.data.map((t) => t.wallet?.userId));
    result.data = result.data.map((t) => {
      const p = t.wallet?.userId ? names.get(t.wallet.userId) : undefined;
      return p && t.wallet ? { ...t, wallet: { ...t.wallet, user: { id: p.id, fullName: p.fullName, phone: p.phone, email: p.email } } } : t;
    });
    return result;
  },

  getWithdrawals: async (params?: { status?: string; page?: number; limit?: number }) => {
    const res = await axiosClient.get('/admin/withdrawals', { params: { ...params, status: upper(params?.status) } });
    const result = page(res.data, mapWithdrawal);
    const names = await partiesFor(result.data.map((w) => w.driverId));
    result.data = result.data.map((w) => {
      const p = names.get(w.driverId);
      return p ? { ...w, driver: { ...w.driver, fullName: p.fullName || w.driver.fullName, phone: p.phone || w.driver.phone, email: p.email } } : w;
    });
    return result;
  },

  /**
   * Withdrawal review. PENDING -> approve: POST /approve records the payout reference and marks PAID
   * (design 5.10). APPROVED -> paid keeps the old two-step PATCH. Reject releases the hold.
   */
  processWithdrawal: async (
    id: string,
    payload: { status: 'APPROVED' | 'REJECTED' | 'PAID'; bankReference?: string; transactionId?: string; rejectionReason?: string },
    currentStatus?: string,
  ) => {
    if (payload.status === 'REJECTED') {
      const res = await axiosClient.post(`/admin/withdrawals/${id}/reject`, { reason: payload.rejectionReason || 'Rejected by admin' });
      return one(res.data, mapWithdrawal);
    }
    if (currentStatus === 'PENDING' || !currentStatus) {
      const res = await axiosClient.post(`/admin/withdrawals/${id}/approve`, {
        bankReference: payload.bankReference,
        transactionId: payload.transactionId,
      });
      return one(res.data, mapWithdrawal);
    }
    const res = await axiosClient.patch(`/admin/withdrawals/${id}`, {
      status: payload.status,
      bankReference: payload.bankReference,
      transactionId: payload.transactionId,
    });
    return one(res.data, mapWithdrawal);
  },

  getPayments: async (params?: { status?: string; orderId?: string; page?: number; limit?: number }) => {
    const res = await axiosClient.get('/admin/payments', { params: { ...params, status: upper(params?.status) } });
    return page(res.data, (p) => ({ ...p, amount: santimToEtb(p.amountSantim), refunded: santimToEtb(p.refundedSantim) }));
  },

  syncPayment: async (id: string) => {
    const res = await axiosClient.post(`/admin/payments/${id}/sync`);
    return res.data as ApiResponse<Raw>;
  },

  refundPayment: async (id: string, amount?: number, reason?: string) => {
    const res = await axiosClient.post(
      `/payments/${id}/refund`,
      { ...(amount !== undefined ? { amountSantim: etbToSantim(amount) } : {}), ...(reason ? { reason } : {}) },
      idem(),
    );
    return res.data as ApiResponse<Raw>;
  },

  getTrialBalance: async () => {
    const res = await axiosClient.get<ApiResponse<Raw>>('/admin/ledger/trial-balance');
    return res.data;
  },

  // Disputes — admin-service.
  getDisputes: async (params?: { status?: string; complainant?: string; page?: number; limit?: number }) => {
    const res = await axiosClient.get('/admin/disputes', {
      params: { ...params, status: upper(params?.status), complainant: upper(params?.complainant) },
    });
    const result = page(res.data, mapDispute);
    const names = await partiesFor(result.data.flatMap((d) => [d.driverId, d.customerId, d.openedById]));
    result.data = result.data.map((d) => ({
      ...d,
      driver: d.driver?.fullName ? d.driver : d.driverId && names.get(d.driverId) ? names.get(d.driverId)! : d.driver,
      customer: d.customer?.fullName ? d.customer : d.customerId && names.get(d.customerId) ? names.get(d.customerId)! : d.customer,
      openedBy: d.openedBy?.fullName ? d.openedBy : d.openedById && names.get(d.openedById) ? names.get(d.openedById)! : d.openedBy,
    }));
    return result;
  },

  getDispute: async (id: string) => {
    const res = await axiosClient.get(`/admin/disputes/${id}`);
    return one(res.data, (d) => ({ ...mapDispute(d), messages: d.messages ?? [], evidence: d.evidence ?? [] }));
  },

  assignDispute: async (id: string, adminId?: string) => {
    const res = await axiosClient.post(`/admin/disputes/${id}/assign`, adminId ? { adminId } : {});
    return one(res.data, mapDispute);
  },

  /** Resolve with a design decision; `refundSantim` is integer santim (design 5.12). */
  resolveDispute: async (id: string, payload: { decision: DisputeDecision; refundSantim?: number; driverAdjustmentSantim?: number; notes?: string }) => {
    const res = await axiosClient.post(`/admin/disputes/${id}/resolve`, payload);
    return one(res.data, mapDispute);
  },

  escalateDispute: async (id: string, reason: string) => {
    const res = await axiosClient.post(`/admin/disputes/${id}/escalate`, { reason });
    return one(res.data, mapDispute);
  },

  // Settings — admin-service (changes need SUPER_ADMIN).
  getSettings: async (): Promise<ApiResponse<SystemSettings>> => {
    const res = await axiosClient.get('/admin/settings');
    return one(res.data, mapSettings);
  },

  updateSettings: async (payload: Partial<SystemSettings>, reason?: string): Promise<ApiResponse<SystemSettings>> => {
    const { driverCancellationPenalty, baseFare: _b, perKmRate: _p, ...rest } = payload;
    const res = await axiosClient.put(
      '/admin/settings',
      { ...rest, ...(driverCancellationPenalty !== undefined ? { driverCancellationPenaltySantim: etbToSantim(driverCancellationPenalty) } : {}) },
      reason ? { headers: { 'X-Reason': reason } } : undefined,
    );
    return one(res.data, mapSettings);
  },

  // Pricing console — order-service. Edits change the working draft; publish a version to go live.
  getPricingCatalog: async (): Promise<ApiResponse<PricingCatalogData>> => {
    const res = await axiosClient.get('/admin/pricing/catalog');
    return one(res.data, (c) => ({
      vehicles: (c.vehicles ?? []).map(mapVehicleCategory),
      units: c.units ?? [],
      materials: c.materials ?? [],
      rates: (c.rates ?? []).map(mapRate),
      rules: (c.rules ?? []).map(mapRule),
      versions: (c.versions ?? []).map(mapVersion),
    }));
  },

  getVehicleCategories: async (): Promise<ApiResponse<VehicleCategory[]>> => {
    const res = await axiosClient.get('/admin/pricing/vehicles');
    return one(res.data, (d) => (Array.isArray(d) ? d.map(mapVehicleCategory) : []));
  },
  upsertVehicleCategory: async (payload: Partial<VehicleCategory>): Promise<ApiResponse<VehicleCategory>> => {
    const res = await axiosClient.post('/admin/pricing/vehicles', vehicleCategoryToWire(payload));
    return one(res.data, mapVehicleCategory);
  },
  deleteVehicleCategory: async (id: string) => {
    const res = await axiosClient.delete<ApiResponse<any>>(`/admin/pricing/vehicles/${id}`);
    return res.data;
  },

  getUnits: async () => {
    const res = await axiosClient.get<ApiResponse<Unit[]>>('/admin/pricing/units');
    return res.data;
  },
  upsertUnit: async (payload: Partial<Unit>) => {
    const { createdAt: _c, updatedAt: _u, ...rest } = payload as Raw;
    const res = await axiosClient.post<ApiResponse<Unit>>('/admin/pricing/units', rest);
    return res.data;
  },
  deleteUnit: async (id: string) => {
    const res = await axiosClient.delete<ApiResponse<any>>(`/admin/pricing/units/${id}`);
    return res.data;
  },

  getMaterials: async () => {
    const res = await axiosClient.get<ApiResponse<MaterialCategory[]>>('/admin/pricing/materials');
    return res.data;
  },
  upsertMaterialCategory: async (payload: Partial<MaterialCategory>) => {
    const { createdAt: _c, updatedAt: _u, children: _ch, ...rest } = payload as Raw;
    const units = Array.isArray(rest.units)
      ? rest.units.map((u: Raw) => ({ unitId: u.unitId, isDefault: !!u.isDefault, kgPerUnit: Number(u.kgPerUnit), m3PerUnit: Number(u.m3PerUnit) }))
      : undefined;
    const res = await axiosClient.post<ApiResponse<MaterialCategory>>('/admin/pricing/materials', { ...rest, ...(units ? { units } : {}) });
    return res.data;
  },
  deleteMaterialCategory: async (id: string) => {
    const res = await axiosClient.delete<ApiResponse<any>>(`/admin/pricing/materials/${id}`);
    return res.data;
  },

  getItemRates: async (): Promise<ApiResponse<ItemRate[]>> => {
    const res = await axiosClient.get('/admin/pricing/rates');
    return one(res.data, (d) => (Array.isArray(d) ? d.map(mapRate) : []));
  },
  upsertItemRate: async (payload: Partial<ItemRate>): Promise<ApiResponse<ItemRate>> => {
    const res = await axiosClient.post('/admin/pricing/rates', rateToWire(payload));
    return one(res.data, mapRate);
  },
  deleteItemRate: async (id: string) => {
    const res = await axiosClient.delete<ApiResponse<any>>(`/admin/pricing/rates/${id}`);
    return res.data;
  },

  getTripRules: async (): Promise<ApiResponse<TripRule[]>> => {
    const res = await axiosClient.get('/admin/pricing/trip-rules');
    return one(res.data, (d) => (Array.isArray(d) ? d.map(mapRule) : []));
  },
  upsertTripRule: async (payload: { key: string; value: any }) => {
    const res = await axiosClient.post('/admin/pricing/trip-rules', { key: payload.key, value: ruleValueToWire(payload.key, payload.value) });
    return res.data as ApiResponse<TripRule>;
  },
  updateTripRulesBatch: async (rules: Record<string, any>) => {
    const wire: Record<string, any> = {};
    for (const [k, v] of Object.entries(rules)) wire[k] = ruleValueToWire(k, v);
    const res = await axiosClient.patch('/admin/pricing/trip-rules', { rules: wire });
    return res.data as ApiResponse<TripRule[]>;
  },

  previewQuote: async (payload: QuotePreviewPayload): Promise<ApiResponse<QuotePreviewResult>> => {
    const { discount, ...rest } = payload;
    const res = await axiosClient.post('/admin/pricing/preview', {
      ...rest,
      ...(discount !== undefined && discount !== null ? { discountSantim: etbToSantim(discount) } : {}),
    });
    return one(res.data, mapQuote);
  },

  getPricingVersions: async (): Promise<ApiResponse<PricingVersion[]>> => {
    const res = await axiosClient.get('/admin/pricing/versions');
    return one(res.data, (d) => (Array.isArray(d) ? d.map(mapVersion) : []));
  },
  createPricingVersion: async (notes?: string): Promise<ApiResponse<PricingVersion>> => {
    const res = await axiosClient.post('/admin/pricing/versions', notes ? { notes } : {});
    return one(res.data, mapVersion);
  },
  publishPricingVersion: async (id: string): Promise<ApiResponse<PricingVersion>> => {
    const res = await axiosClient.post(`/admin/pricing/versions/${id}/publish`);
    return one(res.data, mapVersion);
  },
  /** Publish the working draft as a new immutable catalog version (design 5.7). */
  publishCatalog: async (notes?: string) => {
    const res = await axiosClient.post('/admin/pricing/rates/publish', notes ? { notes } : {});
    return res.data as ApiResponse<Raw>;
  },

  getPricingAudit: async () => {
    const res = await axiosClient.get<ApiResponse<CatalogAuditItem[]>>('/admin/pricing/audit');
    return res.data;
  },

  getMarketPerformance: async (): Promise<ApiResponse<MarketPerformanceData>> => {
    const res = await axiosClient.get('/admin/pricing/market-performance');
    return one(res.data, (d) => ({
      kpis: d.kpis ?? { totalQuotesRequested: 0, totalTripsCompleted: 0, conversionRate: 0, overallAccuracyRatio: 1 },
      categoryStats: (d.categoryStats ?? []).map((c: Raw) => ({
        ...c,
        avgEstimatedPrice: santimToEtbOrNull(c.avgEstimatedSantim),
        avgFinalPrice: santimToEtbOrNull(c.avgFinalSantim),
      })),
    }));
  },

  // Matching — matching-service.
  getMatchLogs: async (params?: { orderId?: string; driverId?: string; outcome?: string; page?: number; limit?: number }) => {
    const res = await axiosClient.get('/admin/matching/match-logs', { params });
    return page(res.data, passthrough<Raw>);
  },

  getMatchRun: async (orderId: string) => {
    const res = await axiosClient.get<ApiResponse<Raw>>(`/admin/matching/runs/${orderId}`);
    return res.data;
  },

  // Notifications — notification-service (send to a role or one user).
  sendNotification: async (payload: { title: string; body: string; role?: string; targetUserId?: string }) => {
    if (!payload.role && !payload.targetUserId) {
      // "Everyone" = customers + drivers (notification-service needs a role or a user).
      const results = await Promise.all(
        ['CUSTOMER', 'DRIVER'].map((role) =>
          axiosClient.post<ApiResponse<any>>('/admin/notifications/send', { title: payload.title, body: payload.body, role }).then((r) => r.data),
        ),
      );
      const queued = results.reduce((n, r) => n + Number(r?.data?.queued ?? 0), 0);
      return { success: true, data: { queued }, message: 'Broadcast queued' } as ApiResponse<any>;
    }
    const res = await axiosClient.post<ApiResponse<any>>('/admin/notifications/send', { ...payload, role: upper(payload.role) });
    return res.data;
  },

  // Audit — admin-service. ADMIN sees non-sensitive rows; SUPER_ADMIN sees all.
  getAuditLogs: async (params?: { page?: number; limit?: number; action?: string; targetType?: string }) => {
    const res = await axiosClient.get('/admin/audit-logs', {
      params: { page: params?.page, limit: params?.limit, action: params?.action, entityType: params?.targetType },
    });
    return page(res.data, mapAudit);
  },

  // Exports — admin-service. Async job (design) or the kept synchronous CSV download.
  createExport: async (entity: string, format: 'csv' | 'xlsx' = 'csv', filters?: Record<string, unknown>) => {
    const res = await axiosClient.post<ApiResponse<Raw>>('/admin/exports', { entity, format, ...(filters ? { filters } : {}) });
    return res.data;
  },

  getExportJob: async (id: string) => {
    const res = await axiosClient.get<ApiResponse<Raw>>(`/admin/exports/${id}`);
    return res.data;
  },

  getExportUrl: (entity: string, format: string = 'csv') => {
    return `${axiosClient.defaults.baseURL}/admin/exports/${entity}?format=${format}`;
  },
};
