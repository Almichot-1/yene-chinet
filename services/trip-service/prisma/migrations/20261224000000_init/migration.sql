-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "trips" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "request_no" TEXT,
    "customer_id" UUID NOT NULL,
    "customer_name" TEXT,
    "driver_id" UUID NOT NULL,
    "vehicle_id" UUID,
    "org_id" UUID,
    "status" TEXT NOT NULL DEFAULT 'ASSIGNED',
    "schedule_type" TEXT,
    "scheduled_pickup_at" TIMESTAMP(3),
    "pickup_lat" DOUBLE PRECISION NOT NULL,
    "pickup_lng" DOUBLE PRECISION NOT NULL,
    "pickup_address" JSONB NOT NULL,
    "dropoff_lat" DOUBLE PRECISION NOT NULL,
    "dropoff_lng" DOUBLE PRECISION NOT NULL,
    "dropoff_address" JSONB NOT NULL,
    "cargo" JSONB NOT NULL DEFAULT '{}',
    "started_at" TIMESTAMP(3),
    "arrived_pickup_at" TIMESTAMP(3),
    "arrival_gps_unverified" BOOLEAN NOT NULL DEFAULT false,
    "picked_up_at" TIMESTAMP(3),
    "pickup_confirmed_at" TIMESTAMP(3),
    "pickup_auto_confirmed" BOOLEAN NOT NULL DEFAULT false,
    "in_transit_at" TIMESTAMP(3),
    "arrived_dropoff_at" TIMESTAMP(3),
    "delivery_proof_at" TIMESTAMP(3),
    "delivery_confirmed_at" TIMESTAMP(3),
    "delivery_auto_confirmed" BOOLEAN NOT NULL DEFAULT false,
    "delivered_at" TIMESTAMP(3),
    "receiver_name" TEXT,
    "cancelled_at" TIMESTAMP(3),
    "cancelled_by" TEXT,
    "cancel_reason" TEXT,
    "failed_at" TIMESTAMP(3),
    "fail_reason" TEXT,
    "last_lat" DOUBLE PRECISION,
    "last_lng" DOUBLE PRECISION,
    "last_location_at" TIMESTAMP(3),
    "eta_minutes" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "trips_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trip_events" (
    "id" UUID NOT NULL,
    "trip_id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "from_status" TEXT,
    "to_status" TEXT,
    "actor_id" UUID,
    "actor_role" TEXT,
    "data" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trip_events_pkey" PRIMARY KEY ("id")
);

-- NOTE (design 5.9): in production "trip_locations" is partitioned by day on
-- "recorded_at" (PARTITION BY RANGE). Locally it is a plain table with the same
-- columns and indexes; raw points older than 90 days are removed by the
-- trip.timers "cleanup-locations" job.
-- CreateTable
CREATE TABLE "trip_locations" (
    "id" BIGSERIAL NOT NULL,
    "trip_id" UUID NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "heading" DOUBLE PRECISION,
    "speed_kmh" DOUBLE PRECISION,
    "accuracy" DOUBLE PRECISION,
    "recorded_at" TIMESTAMP(3) NOT NULL,
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trip_locations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trip_proofs" (
    "id" UUID NOT NULL,
    "trip_id" UUID NOT NULL,
    "stage" TEXT NOT NULL,
    "file_key" TEXT NOT NULL,
    "uploaded_by" UUID NOT NULL,
    "notes" TEXT,
    "item_check" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trip_proofs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trip_confirmations" (
    "id" UUID NOT NULL,
    "trip_id" UUID NOT NULL,
    "stage" TEXT NOT NULL,
    "confirmed_by" TEXT NOT NULL,
    "actor_id" UUID,
    "auto_confirmed" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "trip_confirmations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "route_snapshots" (
    "id" UUID NOT NULL,
    "trip_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "distance_km" DOUBLE PRECISION NOT NULL,
    "duration_min" INTEGER NOT NULL,
    "polyline" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "route_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reviews" (
    "id" UUID NOT NULL,
    "trip_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "reviewer_id" UUID NOT NULL,
    "reviewer_role" TEXT NOT NULL,
    "reviewed_user_id" UUID NOT NULL,
    "rating" INTEGER NOT NULL,
    "comment" TEXT,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "punctuality_rating" INTEGER,
    "cargo_safety_rating" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'VISIBLE',
    "moderation_reason" TEXT,
    "moderated_by" UUID,
    "moderated_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reviews_pkey" PRIMARY KEY ("id")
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
CREATE INDEX "trips_order_id_idx" ON "trips"("order_id");

-- CreateIndex
CREATE INDEX "trips_driver_id_status_idx" ON "trips"("driver_id", "status");

-- CreateIndex
CREATE INDEX "trips_customer_id_idx" ON "trips"("customer_id");

-- CreateIndex
CREATE INDEX "trips_org_id_idx" ON "trips"("org_id");

-- CreateIndex
CREATE INDEX "trips_status_idx" ON "trips"("status");

-- CreateIndex
CREATE INDEX "trip_events_trip_id_created_at_idx" ON "trip_events"("trip_id", "created_at");

-- CreateIndex
CREATE INDEX "trip_locations_trip_id_recorded_at_idx" ON "trip_locations"("trip_id", "recorded_at");

-- CreateIndex
CREATE INDEX "trip_locations_recorded_at_idx" ON "trip_locations"("recorded_at");

-- CreateIndex
CREATE INDEX "trip_proofs_trip_id_stage_idx" ON "trip_proofs"("trip_id", "stage");

-- CreateIndex
CREATE UNIQUE INDEX "trip_proofs_trip_id_file_key_key" ON "trip_proofs"("trip_id", "file_key");

-- CreateIndex
CREATE UNIQUE INDEX "trip_confirmations_trip_id_stage_key" ON "trip_confirmations"("trip_id", "stage");

-- CreateIndex
CREATE INDEX "route_snapshots_trip_id_created_at_idx" ON "route_snapshots"("trip_id", "created_at");

-- CreateIndex
CREATE INDEX "reviews_reviewed_user_id_status_idx" ON "reviews"("reviewed_user_id", "status");

-- CreateIndex
CREATE INDEX "reviews_reviewer_id_idx" ON "reviews"("reviewer_id");

-- CreateIndex
CREATE UNIQUE INDEX "reviews_trip_id_reviewer_id_key" ON "reviews"("trip_id", "reviewer_id");

-- CreateIndex
CREATE INDEX "outbox_events_status_created_at_idx" ON "outbox_events"("status", "created_at");

-- AddForeignKey
ALTER TABLE "trip_events" ADD CONSTRAINT "trip_events_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_proofs" ADD CONSTRAINT "trip_proofs_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trip_confirmations" ADD CONSTRAINT "trip_confirmations_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "route_snapshots" ADD CONSTRAINT "route_snapshots_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "trips"("id") ON DELETE CASCADE ON UPDATE CASCADE;
