-- CreateEnum
CREATE TYPE "ServiceRequestType" AS ENUM ('CONNECTION', 'MOVE', 'METER_CHANGE', 'DISCONNECTION');

-- CreateEnum
CREATE TYPE "ServiceRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'COMPLETED', 'REJECTED', 'CANCELLED');

-- AlterTable
ALTER TABLE "users" ADD COLUMN "phone" TEXT;

-- AlterTable
ALTER TABLE "customers" ADD COLUMN "address" TEXT,
ADD COLUMN "end_reason" TEXT,
ADD COLUMN "ended_at" TIMESTAMP(3);

-- Backfill: existing customers get a placeholder address, and those without a meter a generated
-- number (9 then 11 digits), since both are now required
UPDATE "customers" SET "address" = 'Not recorded' WHERE "address" IS NULL;

WITH "numbered" AS (
    SELECT "id", row_number() OVER (ORDER BY "created_at", "id") AS "n"
    FROM "customers"
    WHERE "meter_number" IS NULL
)
UPDATE "customers"
SET "meter_number" = '9' || lpad("numbered"."n"::text, 11, '0')
FROM "numbered"
WHERE "customers"."id" = "numbered"."id";

ALTER TABLE "customers" ALTER COLUMN "address" SET NOT NULL,
ALTER COLUMN "meter_number" SET NOT NULL;

-- DropIndex: one user and one meter per customer only while the customer is active
DROP INDEX "customers_user_id_key";

-- DropIndex
DROP INDEX "customers_meter_number_key";

-- CreateIndex
CREATE UNIQUE INDEX "customers_user_id_active_key" ON "customers"("user_id") WHERE (ended_at IS NULL);

-- CreateIndex
CREATE UNIQUE INDEX "customers_meter_number_active_key" ON "customers"("meter_number") WHERE (ended_at IS NULL);

-- CreateIndex
CREATE INDEX "customers_user_id_idx" ON "customers"("user_id");

-- CreateTable
CREATE TABLE "service_requests" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "customer_id" TEXT,
    "type" "ServiceRequestType" NOT NULL,
    "status" "ServiceRequestStatus" NOT NULL DEFAULT 'PENDING',
    "area_id" TEXT NOT NULL,
    "address" TEXT,
    "reason" TEXT,
    "meter_number" TEXT,
    "fee" INTEGER,
    "reject_reason" TEXT,
    "reviewed_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "service_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_fees" (
    "id" TEXT NOT NULL,
    "type" "ServiceRequestType" NOT NULL,
    "amount" INTEGER NOT NULL,
    "updated_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "service_fees_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "service_requests_user_id_open_key" ON "service_requests"("user_id") WHERE (status = 'PENDING' OR status = 'APPROVED');

-- CreateIndex
CREATE UNIQUE INDEX "service_requests_meter_number_approved_key" ON "service_requests"("meter_number") WHERE (status = 'APPROVED');

-- CreateIndex
CREATE INDEX "service_requests_area_id_status_idx" ON "service_requests"("area_id", "status");

-- CreateIndex
CREATE INDEX "service_requests_user_id_idx" ON "service_requests"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "service_fees_type_key" ON "service_fees"("type");

-- Default fees, so connections can be approved before an admin sets them
INSERT INTO "service_fees" ("id", "type", "amount", "updated_at") VALUES
    (gen_random_uuid()::text, 'CONNECTION', 1500, CURRENT_TIMESTAMP),
    (gen_random_uuid()::text, 'MOVE', 1000, CURRENT_TIMESTAMP),
    (gen_random_uuid()::text, 'METER_CHANGE', 800, CURRENT_TIMESTAMP);

-- AlterTable: a payment is for an application or a service request
ALTER TABLE "payments" ALTER COLUMN "application_id" DROP NOT NULL,
ADD COLUMN "service_request_id" TEXT;

ALTER TABLE "payments" ADD CONSTRAINT "payments_one_target_check" CHECK (("application_id" IS NULL) <> ("service_request_id" IS NULL));

-- CreateIndex
CREATE INDEX "payments_service_request_id_status_idx" ON "payments"("service_request_id", "status");

-- DropForeignKey: an optional relation sets null on delete
ALTER TABLE "payments" DROP CONSTRAINT "payments_application_id_fkey";

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_service_request_id_fkey" FOREIGN KEY ("service_request_id") REFERENCES "service_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_area_id_fkey" FOREIGN KEY ("area_id") REFERENCES "areas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_requests" ADD CONSTRAINT "service_requests_reviewed_by_id_fkey" FOREIGN KEY ("reviewed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_fees" ADD CONSTRAINT "service_fees_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
