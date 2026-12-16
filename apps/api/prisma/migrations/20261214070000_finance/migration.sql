-- CreateEnum
CREATE TYPE "ChargeKind" AS ENUM ('MEMBERSHIP', 'ENROLLMENT_FEE', 'CANCELLATION_FEE', 'OTHER');

-- CreateEnum
CREATE TYPE "ChargeStatus" AS ENUM ('OPEN', 'PAID', 'CANCELED');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'PIX', 'CARD', 'BANK_TRANSFER', 'OTHER');

-- CreateEnum
CREATE TYPE "CashSessionStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "CashMovementType" AS ENUM ('SUPPLY', 'WITHDRAWAL');

-- CreateTable
CREATE TABLE "charges" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "unit_id" TEXT NOT NULL,
    "member_id" TEXT NOT NULL,
    "subscription_id" TEXT,
    "kind" "ChargeKind" NOT NULL,
    "description" TEXT NOT NULL,
    "amount_cents" INTEGER NOT NULL,
    "due_date" DATE NOT NULL,
    "period_start" DATE,
    "period_end" DATE,
    "status" "ChargeStatus" NOT NULL DEFAULT 'OPEN',
    "paid_at" TIMESTAMP(3),
    "canceled_at" TIMESTAMP(3),
    "cancel_reason" TEXT,
    "canceled_by_user_id" TEXT,
    "created_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "charges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "charge_id" TEXT NOT NULL,
    "member_id" TEXT NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "amount_cents" INTEGER NOT NULL,
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "received_by_user_id" TEXT,
    "cash_session_id" TEXT,
    "refunded_at" TIMESTAMP(3),
    "refund_reason" TEXT,
    "refunded_by_user_id" TEXT,
    "refund_cash_session_id" TEXT,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_sessions" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "unit_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "status" "CashSessionStatus" NOT NULL DEFAULT 'OPEN',
    "opened_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "opening_cents" INTEGER NOT NULL,
    "closed_at" TIMESTAMP(3),
    "closed_by_user_id" TEXT,
    "counted_cents" INTEGER,
    "expected_cents" INTEGER,
    "difference_cents" INTEGER,
    "close_note" TEXT,
    "alert" BOOLEAN NOT NULL DEFAULT false,
    "reopened_at" TIMESTAMP(3),
    "reopened_by_user_id" TEXT,
    "reopen_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cash_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cash_movements" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "cash_session_id" TEXT NOT NULL,
    "type" "CashMovementType" NOT NULL,
    "amount_cents" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "created_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cash_movements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "charges_organization_id_status_due_date_idx" ON "charges"("organization_id", "status", "due_date");

-- CreateIndex
CREATE INDEX "charges_organization_id_member_id_idx" ON "charges"("organization_id", "member_id");

-- CreateIndex
CREATE INDEX "charges_organization_id_subscription_id_idx" ON "charges"("organization_id", "subscription_id");

-- CreateIndex
CREATE UNIQUE INDEX "charges_organization_id_id_key" ON "charges"("organization_id", "id");

-- CreateIndex
CREATE INDEX "payments_organization_id_received_at_idx" ON "payments"("organization_id", "received_at");

-- CreateIndex
CREATE INDEX "payments_organization_id_refunded_at_idx" ON "payments"("organization_id", "refunded_at");

-- CreateIndex
CREATE INDEX "payments_organization_id_charge_id_idx" ON "payments"("organization_id", "charge_id");

-- CreateIndex
CREATE INDEX "payments_organization_id_cash_session_id_idx" ON "payments"("organization_id", "cash_session_id");

-- CreateIndex
CREATE INDEX "payments_organization_id_refund_cash_session_id_idx" ON "payments"("organization_id", "refund_cash_session_id");

-- CreateIndex
CREATE INDEX "cash_sessions_organization_id_unit_id_opened_at_idx" ON "cash_sessions"("organization_id", "unit_id", "opened_at");

-- CreateIndex
CREATE INDEX "cash_sessions_organization_id_user_id_opened_at_idx" ON "cash_sessions"("organization_id", "user_id", "opened_at");

-- CreateIndex
CREATE UNIQUE INDEX "cash_sessions_organization_id_id_key" ON "cash_sessions"("organization_id", "id");

-- CreateIndex
CREATE INDEX "cash_movements_organization_id_cash_session_id_idx" ON "cash_movements"("organization_id", "cash_session_id");

-- AddForeignKey
ALTER TABLE "charges" ADD CONSTRAINT "charges_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "charges" ADD CONSTRAINT "charges_organization_id_unit_id_fkey" FOREIGN KEY ("organization_id", "unit_id") REFERENCES "units"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "charges" ADD CONSTRAINT "charges_organization_id_member_id_fkey" FOREIGN KEY ("organization_id", "member_id") REFERENCES "members"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "charges" ADD CONSTRAINT "charges_organization_id_subscription_id_fkey" FOREIGN KEY ("organization_id", "subscription_id") REFERENCES "subscriptions"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_organization_id_charge_id_fkey" FOREIGN KEY ("organization_id", "charge_id") REFERENCES "charges"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_organization_id_member_id_fkey" FOREIGN KEY ("organization_id", "member_id") REFERENCES "members"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_organization_id_cash_session_id_fkey" FOREIGN KEY ("organization_id", "cash_session_id") REFERENCES "cash_sessions"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_organization_id_refund_cash_session_id_fkey" FOREIGN KEY ("organization_id", "refund_cash_session_id") REFERENCES "cash_sessions"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_sessions" ADD CONSTRAINT "cash_sessions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_sessions" ADD CONSTRAINT "cash_sessions_organization_id_unit_id_fkey" FOREIGN KEY ("organization_id", "unit_id") REFERENCES "units"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_movements" ADD CONSTRAINT "cash_movements_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_movements" ADD CONSTRAINT "cash_movements_organization_id_cash_session_id_fkey" FOREIGN KEY ("organization_id", "cash_session_id") REFERENCES "cash_sessions"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Regras de integridade (Fase 8)
ALTER TABLE "charges" ADD CONSTRAINT "charges_amount_check" CHECK ("amount_cents" > 0 AND "amount_cents" <= 10000000);
ALTER TABLE "charges" ADD CONSTRAINT "charges_period_check" CHECK (
  ("kind" = 'MEMBERSHIP' AND "subscription_id" IS NOT NULL AND "period_start" IS NOT NULL AND "period_end" IS NOT NULL AND "period_end" > "period_start")
  OR ("kind" <> 'MEMBERSHIP' AND "period_start" IS NULL AND "period_end" IS NULL));
ALTER TABLE "charges" ADD CONSTRAINT "charges_status_check" CHECK (
  ("status" = 'PAID' AND "paid_at" IS NOT NULL AND "canceled_at" IS NULL)
  OR ("status" = 'CANCELED' AND "canceled_at" IS NOT NULL AND "cancel_reason" IS NOT NULL)
  OR ("status" = 'OPEN' AND "paid_at" IS NULL AND "canceled_at" IS NULL));
-- Um período de mensalidade por assinatura (a cancelada conta como abonada e não é gerada de novo)
CREATE UNIQUE INDEX "charges_membership_period_key" ON "charges" ("subscription_id", "period_start") WHERE "kind" = 'MEMBERSHIP';
-- Taxa de matrícula: uma por assinatura
CREATE UNIQUE INDEX "charges_enrollment_fee_key" ON "charges" ("subscription_id") WHERE "kind" = 'ENROLLMENT_FEE';

ALTER TABLE "payments" ADD CONSTRAINT "payments_amount_check" CHECK ("amount_cents" > 0);
ALTER TABLE "payments" ADD CONSTRAINT "payments_refund_check" CHECK (
  ("refunded_at" IS NULL AND "refund_reason" IS NULL) OR ("refunded_at" IS NOT NULL AND "refund_reason" IS NOT NULL));
-- Uma cobrança tem no máximo um pagamento valendo
CREATE UNIQUE INDEX "payments_one_valid_per_charge_key" ON "payments" ("charge_id") WHERE "refunded_at" IS NULL;

ALTER TABLE "cash_sessions" ADD CONSTRAINT "cash_sessions_amounts_check" CHECK (
  "opening_cents" >= 0 AND ("counted_cents" IS NULL OR "counted_cents" >= 0));
ALTER TABLE "cash_sessions" ADD CONSTRAINT "cash_sessions_status_check" CHECK (
  ("status" = 'OPEN' AND "closed_at" IS NULL AND "counted_cents" IS NULL)
  OR ("status" = 'CLOSED' AND "closed_at" IS NOT NULL AND "counted_cents" IS NOT NULL AND "expected_cents" IS NOT NULL AND "difference_cents" IS NOT NULL));
-- Cada pessoa tem no máximo um caixa aberto
CREATE UNIQUE INDEX "cash_sessions_one_open_per_user_key" ON "cash_sessions" ("organization_id", "user_id") WHERE "status" = 'OPEN';

ALTER TABLE "cash_movements" ADD CONSTRAINT "cash_movements_amount_check" CHECK ("amount_cents" > 0);
