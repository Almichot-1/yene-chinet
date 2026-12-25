-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "match_runs" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "customer_id" UUID,
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "source" TEXT NOT NULL DEFAULT 'AUTO',
    "batch" INTEGER NOT NULL DEFAULT 0,
    "max_batches" INTEGER NOT NULL,
    "pickup_lat" DOUBLE PRECISION NOT NULL,
    "pickup_lng" DOUBLE PRECISION NOT NULL,
    "dropoff_lat" DOUBLE PRECISION,
    "dropoff_lng" DOUBLE PRECISION,
    "pickup_city" TEXT,
    "vehicle_category" TEXT,
    "weight_kg" DOUBLE PRECISION,
    "volume_m3" DOUBLE PRECISION,
    "price_santim" INTEGER,
    "preferred_driver_id" UUID,
    "preferred_date" TIMESTAMP(3),
    "order_snapshot" JSONB,
    "assigned_driver_id" UUID,
    "assigned_offer_id" UUID,
    "failure_reason" TEXT,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "match_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "offers" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "run_id" UUID NOT NULL,
    "driver_id" UUID NOT NULL,
    "vehicle_id" UUID,
    "batch" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "score" DOUBLE PRECISION NOT NULL,
    "distance_to_pickup_meters" INTEGER NOT NULL,
    "eta_seconds" INTEGER NOT NULL,
    "price_santim" INTEGER,
    "currency" TEXT NOT NULL DEFAULT 'ETB',
    "expires_at" TIMESTAMP(3) NOT NULL,
    "responded_at" TIMESTAMP(3),
    "reject_reason" TEXT,
    "cancel_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "offers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "offer_attempts" (
    "id" UUID NOT NULL,
    "run_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "batch" INTEGER NOT NULL,
    "driver_id" UUID NOT NULL,
    "radius_km" DOUBLE PRECISION NOT NULL,
    "distance_km" DOUBLE PRECISION,
    "score" DOUBLE PRECISION,
    "factors" JSONB,
    "outcome" TEXT NOT NULL,
    "reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "offer_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "driver_scores" (
    "driver_id" UUID NOT NULL,
    "rating_avg" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "rating_count" INTEGER NOT NULL DEFAULT 0,
    "completed_trips" INTEGER NOT NULL DEFAULT 0,
    "cancelled_trips" INTEGER NOT NULL DEFAULT 0,
    "offers_received" INTEGER NOT NULL DEFAULT 0,
    "offers_accepted" INTEGER NOT NULL DEFAULT 0,
    "offers_rejected" INTEGER NOT NULL DEFAULT 0,
    "offers_expired" INTEGER NOT NULL DEFAULT 0,
    "last_trip_ended_at" TIMESTAMP(3),
    "cancelled_recently" BOOLEAN NOT NULL DEFAULT false,
    "cancelled_recently_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "driver_scores_pkey" PRIMARY KEY ("driver_id")
);

-- CreateTable
CREATE TABLE "surge_rules" (
    "id" UUID NOT NULL,
    "city" TEXT NOT NULL DEFAULT 'addis-ababa',
    "name" TEXT NOT NULL,
    "min_open_orders" INTEGER NOT NULL,
    "max_online_drivers" INTEGER NOT NULL,
    "multiplier_bps" INTEGER NOT NULL DEFAULT 10000,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "starts_at" TIMESTAMP(3),
    "ends_at" TIMESTAMP(3),
    "created_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "surge_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "match_config" (
    "id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "config" JSONB NOT NULL,
    "updated_by" UUID,
    "reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "match_config_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outbox_events" (
    "id" UUID NOT NULL,
    "topic" TEXT NOT NULL,
    "event_type" TEXT NOT NULL,
    "aggregate_id" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMP(3),

    CONSTRAINT "outbox_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "processed_events" (
    "event_id" UUID NOT NULL,
    "consumer" TEXT NOT NULL,
    "event_type" TEXT NOT NULL,
    "processed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "processed_events_pkey" PRIMARY KEY ("event_id","consumer")
);

-- CreateTable
CREATE TABLE "idempotency_keys" (
    "key" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "status_code" INTEGER NOT NULL,
    "response_body" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "idempotency_keys_pkey" PRIMARY KEY ("key","scope")
);

-- CreateIndex
CREATE INDEX "match_runs_order_id_idx" ON "match_runs"("order_id");

-- CreateIndex
CREATE INDEX "match_runs_status_idx" ON "match_runs"("status");

-- CreateIndex
CREATE INDEX "offers_order_id_idx" ON "offers"("order_id");

-- CreateIndex
CREATE INDEX "offers_driver_id_status_idx" ON "offers"("driver_id", "status");

-- CreateIndex
CREATE INDEX "offers_status_expires_at_idx" ON "offers"("status", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "offers_run_id_driver_id_key" ON "offers"("run_id", "driver_id");

-- CreateIndex
CREATE INDEX "offer_attempts_run_id_idx" ON "offer_attempts"("run_id");

-- CreateIndex
CREATE INDEX "offer_attempts_order_id_idx" ON "offer_attempts"("order_id");

-- CreateIndex
CREATE INDEX "offer_attempts_driver_id_idx" ON "offer_attempts"("driver_id");

-- CreateIndex
CREATE INDEX "surge_rules_city_active_idx" ON "surge_rules"("city", "active");

-- CreateIndex
CREATE UNIQUE INDEX "match_config_version_key" ON "match_config"("version");

-- CreateIndex
CREATE INDEX "outbox_events_status_created_at_idx" ON "outbox_events"("status", "created_at");

-- AddForeignKey
ALTER TABLE "offers" ADD CONSTRAINT "offers_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "match_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offer_attempts" ADD CONSTRAINT "offer_attempts_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "match_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- First accept wins (design 5.8 step 8): at most one ACCEPTED offer per order.
CREATE UNIQUE INDEX "offers_one_accepted_per_order" ON "offers"("order_id") WHERE "status" = 'ACCEPTED';

-- At most one RUNNING match run per order.
CREATE UNIQUE INDEX "match_runs_one_running_per_order" ON "match_runs"("order_id") WHERE "status" = 'RUNNING';
