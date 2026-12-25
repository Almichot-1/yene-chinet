import type { MatchConfig } from './match-config';

/** Domain records (mirror the Prisma models; kept separate so the engine can run on a fake). */
export interface RunRecord {
  id: string;
  orderId: string;
  customerId: string | null;
  status: 'RUNNING' | 'ASSIGNED' | 'EXHAUSTED' | 'CANCELLED' | string;
  source: 'AUTO' | 'CUSTOMER_SELECTED' | 'PREFERRED_DRIVER' | string;
  batch: number;
  maxBatches: number;
  pickupLat: number;
  pickupLng: number;
  dropoffLat: number | null;
  dropoffLng: number | null;
  pickupCity: string | null;
  vehicleCategory: string | null;
  weightKg: number | null;
  volumeM3: number | null;
  priceSantim: number | null;
  preferredDriverId: string | null;
  preferredDate: Date | null;
  orderSnapshot: unknown;
  assignedDriverId: string | null;
  assignedOfferId: string | null;
  failureReason: string | null;
  startedAt: Date;
  finishedAt: Date | null;
  createdAt: Date;
}

export interface OfferRecord {
  id: string;
  orderId: string;
  runId: string;
  driverId: string;
  vehicleId: string | null;
  batch: number;
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED' | 'CANCELLED' | string;
  score: number;
  distanceToPickupMeters: number;
  etaSeconds: number;
  priceSantim: number | null;
  currency: string;
  expiresAt: Date;
  respondedAt: Date | null;
  rejectReason: string | null;
  cancelReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type AttemptOutcome =
  | 'OFFERED'
  | 'NOT_SELECTED'
  | 'SKIPPED_OFFLINE'
  | 'SKIPPED_NOT_ELIGIBLE'
  | 'SKIPPED_LOCKED'
  | 'SKIPPED_ALREADY_OFFERED'
  | 'SKIPPED_RATE_LIMITED';

export interface AttemptInput {
  driverId: string;
  radiusKm: number;
  distanceKm?: number | null;
  score?: number | null;
  factors?: unknown;
  outcome: AttemptOutcome;
  reason?: string | null;
}

export interface AttemptRecord extends AttemptInput {
  id: string;
  runId: string;
  orderId: string;
  batch: number;
  createdAt: Date;
}

export interface NewOffer {
  driverId: string;
  vehicleId: string | null;
  score: number;
  distanceToPickupMeters: number;
  etaSeconds: number;
  priceSantim: number | null;
  expiresAt: Date;
}

export interface CreateRunInput {
  orderId: string;
  customerId: string | null;
  source: RunRecord['source'];
  maxBatches: number;
  pickupLat: number;
  pickupLng: number;
  dropoffLat: number | null;
  dropoffLng: number | null;
  pickupCity: string | null;
  vehicleCategory: string | null;
  weightKg: number | null;
  volumeM3: number | null;
  priceSantim: number | null;
  preferredDriverId: string | null;
  preferredDate: Date | null;
  orderSnapshot: unknown;
}

export type AcceptOutcome =
  | { kind: 'ACCEPTED'; offer: OfferRecord; cancelled: OfferRecord[]; run: RunRecord }
  | { kind: 'IDEMPOTENT'; offer: OfferRecord }
  | { kind: 'NOT_FOUND' }
  | { kind: 'FORBIDDEN' }
  | { kind: 'TAKEN' }
  | { kind: 'EXPIRED' }
  | { kind: 'NOT_ACTIVE'; status: string };

export type RejectOutcome =
  | { kind: 'REJECTED'; offer: OfferRecord; pendingLeft: number }
  | { kind: 'NOT_FOUND' }
  | { kind: 'FORBIDDEN' }
  | { kind: 'NOT_ACTIVE'; status: string };

export interface DriverScoreRecord {
  driverId: string;
  ratingAvg: number;
  ratingCount: number;
  completedTrips: number;
  cancelledTrips: number;
  offersReceived: number;
  offersAccepted: number;
  offersRejected: number;
  offersExpired: number;
  lastTripEndedAt: Date | null;
  cancelledRecently: boolean;
}

export type ScoreCounter = 'offersReceived' | 'offersAccepted' | 'offersRejected' | 'offersExpired' | 'completedTrips' | 'cancelledTrips';

export interface ConfigVersion {
  version: number;
  config: MatchConfig;
  updatedBy: string | null;
  reason: string | null;
  createdAt: Date | null;
}

/**
 * Persistence for the engine. Every method is one atomic unit; methods that change
 * state AND publish write the outbox event in the same transaction.
 */
export interface MatchingRepository {
  getConfig(): Promise<ConfigVersion>;
  saveConfig(config: MatchConfig, updatedBy: string, reason: string): Promise<ConfigVersion>;
  configHistory(limit: number): Promise<ConfigVersion[]>;

  createRun(input: CreateRunInput): Promise<RunRecord>;
  getRun(runId: string): Promise<RunRecord | null>;
  findRunningRun(orderId: string): Promise<RunRecord | null>;
  latestRun(orderId: string): Promise<RunRecord | null>;
  listRunsWithDetails(orderId: string): Promise<(RunRecord & { offers: OfferRecord[]; attempts: AttemptRecord[] })[]>;
  runningRunsInCity(city: string, limit: number): Promise<RunRecord[]>;

  /** CAS: if the run is RUNNING, at batch `fromBatch` and has no PENDING offers, move it to fromBatch+1. */
  claimNextBatch(runId: string, fromBatch: number): Promise<boolean>;
  /** Insert attempts + offers for `batch`, publish matching.offer_created per offer. */
  insertBatch(run: RunRecord, batch: number, attempts: AttemptInput[], offers: NewOffer[]): Promise<OfferRecord[]>;
  offeredDriverIds(runId: string): Promise<Set<string>>;
  pendingCount(runId: string): Promise<number>;
  /** RUNNING -> EXHAUSTED, publish matching.offer_exhausted. False if the run was not RUNNING. */
  exhaustRun(runId: string, reason: string): Promise<boolean>;

  acceptOffer(offerId: string, driverId: string, now: Date): Promise<AcceptOutcome>;
  /** Publishes matching.offer_rejected. */
  rejectOffer(offerId: string, driverId: string, reason: string | null, now: Date): Promise<RejectOutcome>;
  /** PENDING offers of the run with expiresAt <= now -> EXPIRED. */
  expireDue(runId: string, now: Date): Promise<OfferRecord[]>;
  /** Run ids that have PENDING offers past their expiry (sweeper). */
  runsWithOverdueOffers(now: Date, limit: number): Promise<string[]>;
  /** RUNNING runs -> CANCELLED and PENDING offers -> CANCELLED for the order. */
  cancelOrder(orderId: string, reason: string, now: Date): Promise<OfferRecord[]>;

  getOffer(offerId: string): Promise<OfferRecord | null>;
  activeDriverOffers(driverId: string, now: Date): Promise<OfferRecord[]>;
  listDriverOffers(driverId: string, statuses: string[] | null, skip: number, take: number): Promise<{ items: OfferRecord[]; total: number }>;
  runsByIds(ids: string[]): Promise<Map<string, RunRecord>>;

  getScores(driverIds: string[]): Promise<Map<string, DriverScoreRecord>>;
  incrementScore(driverId: string, counter: ScoreCounter, extra?: Partial<Pick<DriverScoreRecord, 'lastTripEndedAt' | 'cancelledRecently'>>): Promise<void>;
  setRating(driverId: string, ratingAvg: number, ratingCount: number): Promise<void>;
  addRating(driverId: string, rating: number): Promise<void>;
  clearCancelledRecently(before: Date): Promise<number>;
}
