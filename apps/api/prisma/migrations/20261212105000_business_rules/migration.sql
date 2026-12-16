-- CreateEnum
CREATE TYPE "DiscountApprovalStatus" AS ENUM ('NONE', 'PENDING', 'APPROVED', 'REJECTED');

-- AlterTable
ALTER TABLE "members" ADD COLUMN     "blocked_reason" TEXT,
ADD COLUMN     "holder_member_id" TEXT,
ADD COLUMN     "legal_guardian_document_number" TEXT,
ADD COLUMN     "legal_guardian_member_id" TEXT,
ADD COLUMN     "legal_guardian_name" TEXT,
ADD COLUMN     "legal_guardian_phone" TEXT,
ALTER COLUMN "status" SET DEFAULT 'INACTIVE';

-- AlterTable
ALTER TABLE "subscriptions" ADD COLUMN     "discount_approved_by_user_id" TEXT,
ADD COLUMN     "discount_given_by_user_id" TEXT,
ADD COLUMN     "discount_reason" TEXT,
ADD COLUMN     "discount_status" "DiscountApprovalStatus" NOT NULL DEFAULT 'NONE',
ADD COLUMN     "previous_subscription_id" TEXT;

-- AlterTable
ALTER TABLE "enrollments" ADD COLUMN     "discount_approved_by_user_id" TEXT,
ADD COLUMN     "discount_given_by_user_id" TEXT,
ADD COLUMN     "discount_reason" TEXT,
ADD COLUMN     "discount_status" "DiscountApprovalStatus" NOT NULL DEFAULT 'NONE';

-- CreateTable
CREATE TABLE "business_rule_settings" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "unit_id" TEXT,
    "settings" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "business_rule_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "business_rule_changes" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "unit_id" TEXT,
    "rule_key" TEXT NOT NULL,
    "old_value" JSONB,
    "new_value" JSONB NOT NULL,
    "changed_by_user_id" TEXT NOT NULL,
    "changed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "business_rule_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_freezes" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "subscription_id" TEXT NOT NULL,
    "starts_at" DATE NOT NULL,
    "ends_at" DATE NOT NULL,
    "actual_ended_at" DATE,
    "days" INTEGER NOT NULL,
    "used_days" INTEGER,
    "reason" TEXT NOT NULL,
    "registered_by_user_id" TEXT NOT NULL,
    "registered_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscription_freezes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "business_rule_settings_organization_id_idx" ON "business_rule_settings"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "business_rule_settings_organization_id_id_key" ON "business_rule_settings"("organization_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "business_rule_settings_organization_id_unit_id_key" ON "business_rule_settings"("organization_id", "unit_id");

-- CreateIndex
CREATE INDEX "business_rule_changes_organization_id_changed_at_idx" ON "business_rule_changes"("organization_id", "changed_at");

-- CreateIndex
CREATE INDEX "business_rule_changes_organization_id_unit_id_rule_key_idx" ON "business_rule_changes"("organization_id", "unit_id", "rule_key");

-- CreateIndex
CREATE UNIQUE INDEX "business_rule_changes_organization_id_id_key" ON "business_rule_changes"("organization_id", "id");

-- CreateIndex
CREATE INDEX "subscription_freezes_organization_id_subscription_id_starts_idx" ON "subscription_freezes"("organization_id", "subscription_id", "starts_at");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_freezes_organization_id_id_key" ON "subscription_freezes"("organization_id", "id");

-- CreateIndex
CREATE INDEX "members_organization_id_holder_member_id_idx" ON "members"("organization_id", "holder_member_id");

-- CreateIndex
CREATE INDEX "members_organization_id_legal_guardian_member_id_idx" ON "members"("organization_id", "legal_guardian_member_id");

-- CreateIndex
CREATE INDEX "subscriptions_organization_id_previous_subscription_id_idx" ON "subscriptions"("organization_id", "previous_subscription_id");

-- CreateIndex
CREATE INDEX "subscriptions_organization_id_discount_status_idx" ON "subscriptions"("organization_id", "discount_status");

-- CreateIndex
CREATE INDEX "enrollments_organization_id_discount_status_idx" ON "enrollments"("organization_id", "discount_status");

-- AddForeignKey
ALTER TABLE "business_rule_settings" ADD CONSTRAINT "business_rule_settings_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_rule_settings" ADD CONSTRAINT "business_rule_settings_organization_id_unit_id_fkey" FOREIGN KEY ("organization_id", "unit_id") REFERENCES "units"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_rule_changes" ADD CONSTRAINT "business_rule_changes_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_rule_changes" ADD CONSTRAINT "business_rule_changes_organization_id_unit_id_fkey" FOREIGN KEY ("organization_id", "unit_id") REFERENCES "units"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_rule_changes" ADD CONSTRAINT "business_rule_changes_organization_id_changed_by_user_id_fkey" FOREIGN KEY ("organization_id", "changed_by_user_id") REFERENCES "users"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "members" ADD CONSTRAINT "members_organization_id_holder_member_id_fkey" FOREIGN KEY ("organization_id", "holder_member_id") REFERENCES "members"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "members" ADD CONSTRAINT "members_organization_id_legal_guardian_member_id_fkey" FOREIGN KEY ("organization_id", "legal_guardian_member_id") REFERENCES "members"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_organization_id_previous_subscription_id_fkey" FOREIGN KEY ("organization_id", "previous_subscription_id") REFERENCES "subscriptions"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_organization_id_discount_given_by_user_id_fkey" FOREIGN KEY ("organization_id", "discount_given_by_user_id") REFERENCES "users"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_organization_id_discount_approved_by_user_id_fkey" FOREIGN KEY ("organization_id", "discount_approved_by_user_id") REFERENCES "users"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_freezes" ADD CONSTRAINT "subscription_freezes_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_freezes" ADD CONSTRAINT "subscription_freezes_organization_id_subscription_id_fkey" FOREIGN KEY ("organization_id", "subscription_id") REFERENCES "subscriptions"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_freezes" ADD CONSTRAINT "subscription_freezes_organization_id_registered_by_user_id_fkey" FOREIGN KEY ("organization_id", "registered_by_user_id") REFERENCES "users"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_organization_id_discount_given_by_user_id_fkey" FOREIGN KEY ("organization_id", "discount_given_by_user_id") REFERENCES "users"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_organization_id_discount_approved_by_user_id_fkey" FOREIGN KEY ("organization_id", "discount_approved_by_user_id") REFERENCES "users"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Prisma allows repeated NULL values in a composite unique index. Keep exactly one
-- organization-wide row while retaining the normal unique index for unit overrides.
CREATE UNIQUE INDEX "business_rule_settings_one_global_per_organization"
  ON "business_rule_settings" ("organization_id") WHERE "unit_id" IS NULL;

-- CPF uses only digits so formatted and unformatted values cannot coexist.
-- Soft-deleted records do not reserve the CPF for a new active cadastro.
CREATE UNIQUE INDEX "members_unique_active_cpf_per_organization"
  ON "members" ("organization_id", regexp_replace("document_number", '[^0-9]', '', 'g'))
  WHERE "document_number" IS NOT NULL
    AND btrim("document_number") <> ''
    AND regexp_replace("document_number", '[^0-9]', '', 'g') <> ''
    AND "deleted_at" IS NULL;

ALTER TABLE "business_rule_settings" ADD CONSTRAINT "business_rule_settings_object"
  CHECK (jsonb_typeof("settings") = 'object');
ALTER TABLE "subscription_freezes" ADD CONSTRAINT "subscription_freezes_valid_days"
  CHECK ("days" > 0 AND "ends_at" >= "starts_at" AND
    ("actual_ended_at" IS NULL OR "actual_ended_at" BETWEEN "starts_at" AND "ends_at") AND
    ("used_days" IS NULL OR "used_days" BETWEEN 0 AND "days"));

-- History is append-only even if a caller bypasses the application service.
CREATE FUNCTION reject_business_rule_change_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'business_rule_changes is append-only';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER business_rule_changes_immutable
  BEFORE UPDATE OR DELETE ON "business_rule_changes"
  FOR EACH ROW EXECUTE FUNCTION reject_business_rule_change_mutation();
