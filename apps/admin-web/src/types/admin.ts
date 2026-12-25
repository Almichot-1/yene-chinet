/** Design status values (UPPER_CASE, see packages/contracts enums). */
export type UserRole = 'CUSTOMER' | 'DRIVER' | 'AGENT' | 'FLEET_OWNER' | 'ADMIN' | 'SUPER_ADMIN';
export type AccountStatus = 'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'REJECTED';
export type DriverApprovalStatus = 'PENDING' | 'VERIFIED' | 'REJECTED' | 'SUSPENDED';
export type VehicleStatus = 'ACTIVE' | 'INACTIVE' | 'MAINTENANCE' | 'RETIRED';
export type OrderStatus =
  | 'DRAFT'
  | 'QUOTED'
  | 'AWAITING_PAYMENT'
  | 'SEARCHING'
  | 'NO_DRIVER'
  | 'ASSIGNED'
  | 'PICKED_UP'
  | 'IN_TRANSIT'
  | 'DELIVERED'
  | 'COMPLETED'
  | 'DISPUTED'
  | 'REFUND_PENDING'
  | 'REFUNDED'
  | 'CANCELLED';
export type WithdrawalStatus = 'PENDING' | 'APPROVED' | 'PAID' | 'REJECTED';
export type DisputeStatus = 'OPEN' | 'ASSIGNED' | 'ESCALATED' | 'RESOLVED' | 'CLOSED';
export type DisputeDecision = 'REFUND_CUSTOMER' | 'PAY_DRIVER' | 'PARTIAL' | 'CLOSE';
export type KycCaseStatus = 'SUBMITTED' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED' | 'INFO_REQUESTED';
export type KycCaseType =
  | 'DRIVER_IDENTITY'
  | 'DRIVER_LICENSE'
  | 'VEHICLE_REGISTRATION'
  | 'VEHICLE_INSURANCE'
  | 'AGENT_IDENTITY'
  | 'FLEET_ORG';

/** KYC case (supply-service module kyc, design 5.5). */
export interface KycCaseItem {
  id: string;
  type: KycCaseType;
  ownerType: string;
  ownerId: string;
  ownerName?: string | null;
  vehicleId?: string | null;
  status: KycCaseStatus;
  agentId?: string | null;
  notes?: string | null;
  documents: Array<{ id: string; documentId?: string; type: string; side?: string | null }>;
  lastDecision?: { decision: string; reasonCode?: string | null; notes?: string | null; decidedAt: string } | null;
  submittedAt: string;
  decidedAt?: string | null;
  createdAt: string;
  ageHours?: number;
}

export interface KycCaseDetail extends KycCaseItem {
  files: Array<{ id: string; documentId?: string; type: string; side?: string | null; url: string; expiresInSeconds?: number }>;
  owner?: { id: string; fullName?: string | null; nationalIdNumber?: string | null; licenseNumber?: string | null; approvalStatus?: string | null; status?: string | null } | null;
  vehicle?: { id: string; plateNumber: string; brand?: string | null; model?: string | null; vehicleType?: string | null } | null;
  decisions?: Array<{ decision: string; reasonCode?: string | null; notes?: string | null; decidedAt: string; adminId?: string }>;
}

export interface KycRejectionReason {
  code: string;
  label: string;
  appliesTo: string;
}

export interface ApiResponse<T> {
  success: boolean;
  message?: string;
  data: T;
  meta?: PaginationMeta;
}

export interface PaginationMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface PaginatedResponse<T> {
  success: boolean;
  message?: string;
  data: T[];
  meta: PaginationMeta;
}

export interface AdminUser {
  id: string;
  fullName: string;
  email: string;
  phone?: string;
  role: 'ADMIN' | 'SUPER_ADMIN';
  status?: string;
}

export interface AuthTokens {
  access: {
    token: string;
    expires: string;
  };
  refresh: {
    token: string;
    expires: string;
  };
}

export interface LoginResponseData {
  user: AdminUser;
  tokens: AuthTokens;
}

export interface OverviewFleet {
  activeDrivers: number;
  totalDrivers: number;
  activeVehicles: number;
  totalVehicles: number;
}

export interface OverviewOperations {
  activeTrips: number;
  completedTrips: number;
  totalTrips: number;
}

export interface OverviewFinancials {
  totalRevenue: number;
  totalServiceFee: number;
  currency: string;
}

export interface OverviewPendingActions {
  pendingUserDocuments: number;
  pendingVehicleDocuments: number;
  pendingWithdrawals: number;
  openDisputes: number;
}

export interface OverviewAnalytics {
  fleet: OverviewFleet;
  operations: OverviewOperations;
  financials: OverviewFinancials;
  pendingActions: OverviewPendingActions;
}

export interface RevenueDataPoint {
  date: string;
  grossRevenue: number;
  netPlatformFee: number;
  tripCount?: number;
}

export interface RevenueAnalytics {
  range: string;
  totalRevenue: number;
  dataPoints: RevenueDataPoint[];
}

export interface WalletAccount {
  id?: string;
  userId?: string;
  balance: number;
  currency: string;
}

export interface UserItem {
  id: string;
  fullName: string;
  phone: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  profileImageUrl?: string | null;
  lastLoginAt?: string | null;
  createdAt: string;
  updatedAt: string;
  walletAccount?: WalletAccount | null;
  customerProfile?: any;
  driverProfile?: any;
  companyProfile?: any;
}

export interface DriverItem {
  userId: string;
  organizationId?: string | null;
  nationalIdNumber?: string | null;
  licenseNumber?: string | null;
  approvalStatus: DriverApprovalStatus;
  kycStatus?: string | null;
  onlineStatus: boolean;
  isEligibleForMatching: boolean;
  ratingAvg: number;
  ratingCount?: number;
  acceptedJobs?: number;
  totalOfferedJobs?: number;
  completedTrips: number;
  cancelledTrips: number;
  penaltyBalance: number;
  activeDispute?: boolean;
  insuranceExpiry?: string | null;
  createdAt: string;
  updatedAt: string;
  user: {
    id: string;
    fullName: string;
    phone: string;
    email: string;
    status: string;
    profileImageUrl?: string | null;
    createdAt?: string;
    walletAccount?: WalletAccount | null;
  };
  activeVehicle?: VehicleItem | null;
  organization?: OrganizationItem | null;
}

export interface DriverAnalytics {
  ratingAvg: number;
  completedTrips: number;
  cancelledTrips: number;
  acceptanceRate: number;
  totalEarnings: number;
  penaltyBalance: number;
}

export interface VehicleItem {
  id: string;
  organizationId?: string | null;
  ownerUserId?: string | null;
  plateNumber: string;
  vin?: string | null;
  vehicleType: string;
  brand?: string | null;
  model?: string | null;
  year?: number | null;
  capacityKg?: number | null;
  capacityM3?: number | null;
  status: VehicleStatus;
  verificationStatus?: string | null;
  verified?: boolean;
  vehicleCategoryCode?: string | null;
  createdAt?: string;
  updatedAt?: string;
  ownerUser?: {
    id: string;
    fullName: string;
    phone: string;
    email: string;
  } | null;
  documents?: VehicleDocumentItem[];
}

export interface OrganizationItem {
  id: string;
  name: string;
  commercialRegistrationNumber?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  isVerified?: boolean;
  createdAt: string;
  updatedAt?: string;
  drivers?: any[];
  vehicles?: any[];
  _count?: {
    drivers?: number;
    vehicles?: number;
  };
}

export interface CompanyItem {
  userId: string;
  companyName: string;
  taxId?: string | null;
  businessSector?: string | null;
  contactPersonName?: string | null;
  contactPersonPhone?: string | null;
  createdAt: string;
  updatedAt?: string;
  user?: UserItem;
}

export interface UserDocumentItem {
  id: string;
  userId: string;
  type?: string;
  documentType?: string;
  side?: string;
  fileUrl?: string;
  documentUrl?: string;
  status: string;
  rejectionReason?: string | null;
  verifiedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  user?: {
    id: string;
    fullName: string;
    email: string;
    phone: string;
    role: string;
    status: string;
  };
}

export interface VehicleDocumentItem {
  id: string;
  vehicleId: string;
  type?: string;
  documentType?: string;
  fileUrl?: string;
  documentUrl?: string;
  status: string;
  expiresAt?: string | null;
  rejectionReason?: string | null;
  verifiedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  vehicle?: {
    id: string;
    plateNumber: string;
    brand?: string | null;
    model?: string | null;
    vehicleType?: string | null;
  };
}

export interface LocationItem {
  id: string;
  addressLine1: string;
  addressLine2?: string | null;
  city?: string | null;
  region?: string | null;
  country?: string;
  latitude: number;
  longitude: number;
}

export interface FreightRequestItem {
  id: string;
  requestNo: string;
  customerUserId: string;
  pickupLocationId?: string;
  dropoffLocationId?: string;
  cargoType: string;
  cargoDescription?: string | null;
  weightKg?: number | null;
  volumeM3?: number | null;
  fragile?: boolean;
  requiresLiftgate?: boolean;
  estimatedPrice?: number | null;
  totalPrice?: number | null;
  serviceFee?: number | null;
  currency: string;
  status: OrderStatus;
  driverId?: string | null;
  tripId?: string | null;
  paid?: boolean;
  cancelReason?: string | null;
  statusHistory?: Array<{ from: string | null; to: string; actorRole?: string | null; reason?: string | null; at: string }>;
  createdAt: string;
  updatedAt: string;
  customer?: {
    id: string;
    fullName: string;
    phone: string;
    email: string;
  };
  pickupLocation?: LocationItem | null;
  dropoffLocation?: LocationItem | null;
  trip?: any | null;
  candidateOffers?: any[];
  matchRuns?: any[];
}

export interface TripItem {
  id: string;
  freightRequestId: string;
  assignedDriverUserId?: string | null;
  assignedVehicleId?: string | null;
  status: TripStatus;
  scheduledPickupAt?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  pickupConfirmedAt?: string | null;
  deliveryConfirmedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  freightRequest?: FreightRequestItem;
  assignedDriver?: {
    id: string;
    fullName: string;
    phone: string;
    email: string;
  } | null;
  assignedVehicle?: VehicleItem | null;
}

/** Trip lifecycle (design 5.9). */
export type TripStatus =
  | 'ASSIGNED'
  | 'DRIVER_EN_ROUTE'
  | 'ARRIVED_PICKUP'
  | 'PICKED_UP'
  | 'IN_TRANSIT'
  | 'ARRIVED_DROPOFF'
  | 'DELIVERED'
  | 'CANCELLED'
  | 'FAILED';

export interface TripRouteData {
  polyline: [number, number][];
  distanceKm: number;
  durationMin: number;
  source: 'osrm_driving' | 'haversine_fallback';
  /** Road geometry for the pickup -> driver leg already driven, when it exists. */
  traversedPolyline?: [number, number][];
  traversedSource?: 'osrm_driving' | 'haversine_fallback';
}

export interface WalletItem {
  id: string;
  userId: string;
  balance: number;
  currency: string;
  createdAt: string;
  updatedAt: string;
  user: {
    id: string;
    fullName: string;
    phone: string;
    email: string;
    role: string;
  };
}

export interface TransactionItem {
  id: string;
  walletId: string;
  amount: number;
  type: 'credit' | 'debit';
  /** Old category kept by payment-service (trip_earning, withdrawal, bonus, refund, ...). */
  category: string | null;
  kind?: string | null;
  orderId?: string | null;
  description?: string | null;
  reference?: string | null;
  currency?: string;
  tripId?: string | null;
  createdAt: string;
  wallet?: {
    id: string;
    userId: string;
    balance: number;
    currency: string;
    user: {
      id: string;
      fullName: string;
      phone: string;
      email: string;
    };
  };
}

export interface WithdrawalItem {
  id: string;
  driverId: string;
  amount: number;
  status: WithdrawalStatus;
  method?: string | null;
  bankName?: string | null;
  accountNumber?: string | null;
  accountHolder?: string | null;
  phone?: string | null;
  bankDetails?: string | null;
  bankReference?: string | null;
  transactionId?: string | null;
  rejectionReason?: string | null;
  processedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  driver: {
    id: string;
    fullName: string;
    phone: string;
    email: string;
    walletAccount?: WalletAccount | null;
  };
}

export interface DisputeItem {
  id: string;
  tripId?: string | null;
  driverId?: string | null;
  customerId?: string | null;
  openedById?: string | null;
  openedByRole?: 'CUSTOMER' | 'DRIVER' | null;
  orderId?: string | null;
  orderTotalSantim?: number | null;
  assignedToId?: string | null;
  resolution?: { decision: DisputeDecision; refundSantim: number; driverAdjustmentSantim?: number; notes?: string | null } | null;
  reason: string;
  description?: string | null;
  status: DisputeStatus;
  resolutionNotes?: string | null;
  resolvedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  trip?: TripItem | null;
  driver?: {
    id: string;
    fullName: string;
    phone: string;
    email: string;
  } | null;
  customer?: {
    id: string;
    fullName: string;
    phone: string;
    email: string;
  } | null;
  openedBy?: {
    id: string;
    fullName: string;
    phone: string;
    email: string;
    role?: string;
  } | null;
}

export interface SystemSettings {
  platformServiceFeePercentage: number;
  maxMatchingRadiusKm: number;
  /** Moved to the pricing catalog (order-service); read-only legacy fields. */
  baseFare?: number;
  perKmRate?: number;
  /** ETB in the UI; driverCancellationPenaltySantim on the wire. */
  driverCancellationPenalty: number;
  otpExpiryMinutes: number;
  disputeWindowHours?: number;
  unpaidOrderTimeoutMinutes?: number;
  featureFlags?: Record<string, boolean>;
}

export interface AuditLogItem {
  id: string;
  adminUserId: string;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  metadata?: any;
  createdAt: string;
  adminUser?: {
    id: string;
    fullName: string;
    email: string;
    phone?: string | null;
  };
}

export interface VehicleCategory {
  id: string;
  code: string;
  name: string;
  baseFare: number;
  minimumFare: number;
  perKmRate: number;
  defaultWeightKg?: number | null;
  defaultVolumeM3?: number | null;
  minimumVolumeM3?: number | null;
  minimumVolumeEnforcement?: 'BLOCK' | 'WARN' | 'OFF';
  isActive: boolean;
  sortOrder: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface Unit {
  id: string;
  code: string;
  name: string;
  symbol: string;
  allowDecimals: boolean;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface MaterialCategoryUnit {
  id?: string;
  materialCategoryId?: string;
  unitId: string;
  isDefault: boolean;
  kgPerUnit: number;
  m3PerUnit: number;
  unit?: Unit;
}

export interface MaterialCategory {
  id: string;
  parentId?: string | null;
  name: string;
  code: string;
  sortOrder: number;
  isActive: boolean;
  defaultUnitId?: string | null;
  units?: MaterialCategoryUnit[];
  children?: MaterialCategory[];
  createdAt?: string;
  updatedAt?: string;
}

export interface ItemRateTier {
  id?: string;
  itemRateId?: string;
  minQty: number;
  maxQty?: number | null;
  rate: number;
}

export interface ItemRate {
  id: string;
  materialCategoryId: string;
  unitId: string;
  vehicleCategoryId?: string | null;
  rate: number;
  effectiveFrom?: string;
  effectiveTo?: string | null;
  isActive: boolean;
  tiers?: ItemRateTier[];
  materialCategory?: MaterialCategory;
  unit?: Unit;
  vehicleCategory?: VehicleCategory | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface TripRule {
  id: string;
  key: string;
  value: any;
  description?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface PricingVersion {
  id: string;
  version: number;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  notes?: string | null;
  publishedAt?: string | null;
  publishedByUserId?: string | null;
  createdAt?: string;
}

export interface CatalogAuditItem {
  id: string;
  versionId?: string | null;
  entity: string;
  entityId?: string | null;
  action: 'CREATE' | 'UPDATE' | 'DELETE' | 'PUBLISH' | 'RETIRE';
  oldValue?: any;
  newValue?: any;
  reason?: string | null;
  actorUserId?: string | null;
  createdAt: string;
}

export interface PricingCatalogData {
  vehicles: VehicleCategory[];
  units: Unit[];
  materials: MaterialCategory[];
  rates: ItemRate[];
  rules: TripRule[];
  versions: PricingVersion[];
}

export interface QuotePreviewItem {
  materialCategoryId: string;
  unitId: string;
  quantity: number;
}

export interface QuotePreviewPayload {
  vehicleCategory?: string;
  truckType?: string;
  distanceKm?: number;
  items: QuotePreviewItem[];
  services?: Record<string, boolean>;
  fragile?: boolean;
  requiresLiftgate?: boolean;
  roadCondition?: string | null;
  seasonal?: boolean;
  discount?: number;
}

export interface QuotePreviewResult {
  status: 'OK' | 'CAPACITY_EXCEEDED' | 'CAPACITY_BELOW_MINIMUM' | 'MANUAL_REVIEW';
  currency: string;
  pricingVersion: number;
  distanceKm: number;
  vehicleCategory?: {
    id: string;
    code: string;
    name: string;
  };
  breakdown: {
    base: number;
    distance: number;
    items: Array<{
      materialCategoryId: string;
      materialName: string;
      unitId: string;
      unitCode: string;
      quantity: number;
      appliedRate: number | null;
      lineTotal: number | null;
      rateSource: string;
    }>;
    services: number;
    adjustments: number;
    seasonal: number;
    discounts: number;
    subtotal: number;
    minimumApplied: boolean;
    vat: number;
    platformFee: number;
    total: number;
  };
  capacity?: {
    weightKg: number;
    volumeM3: number;
    maxWeightKg: number | null;
    maxVolumeM3: number | null;
    fits: boolean;
    reasons: string[];
  };
  warnings: string[];
  confidence: 'HIGH' | 'LOW';
}

export interface MarketPerformanceData {
  kpis: {
    totalQuotesRequested: number;
    totalTripsCompleted: number;
    conversionRate: number;
    overallAccuracyRatio: number;
  };
  categoryStats: Array<{
    vehicleCategoryId: string;
    code: string;
    name: string;
    completedTripsCount: number;
    avgEstimatedPrice: number | null;
    avgFinalPrice: number | null;
    accuracyRatio: number;
    meanPercentageError: number;
    status: 'optimal' | 'fair' | 'needs_calibration';
  }>;
}
