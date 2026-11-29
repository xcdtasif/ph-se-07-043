-- AlterTable: applicants are identified by email, not by a user
ALTER TABLE "applications" ADD COLUMN "email" TEXT,
ADD COLUMN "name" TEXT,
ADD COLUMN "status_token" TEXT;

-- Backfill: each application takes its user's email and name, and a random status token
UPDATE "applications"
SET "email" = lower("users"."email"),
    "name" = "users"."name",
    "status_token" = replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
FROM "users"
WHERE "users"."id" = "applications"."user_id";

ALTER TABLE "applications" ALTER COLUMN "email" SET NOT NULL,
ALTER COLUMN "name" SET NOT NULL,
ALTER COLUMN "status_token" SET NOT NULL;

-- DropForeignKey
ALTER TABLE "applications" DROP CONSTRAINT "applications_user_id_fkey";

-- DropIndex
DROP INDEX "applications_job_posting_id_user_id_key";

-- DropIndex
DROP INDEX "applications_user_id_idx";

-- AlterTable
ALTER TABLE "applications" DROP COLUMN "user_id";

-- CreateIndex
CREATE UNIQUE INDEX "applications_job_posting_id_email_key" ON "applications"("job_posting_id", "email");

-- CreateIndex
CREATE UNIQUE INDEX "applications_status_token_key" ON "applications"("status_token");

-- CreateIndex
CREATE INDEX "applications_email_idx" ON "applications"("email");
