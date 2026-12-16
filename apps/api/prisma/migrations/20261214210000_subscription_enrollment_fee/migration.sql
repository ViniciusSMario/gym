-- ADR-027: matrícula fundida na assinatura — a taxa e seu desconto passam a ser snapshot da própria assinatura.
ALTER TABLE "subscriptions" ADD COLUMN "enrollment_fee_cents" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "subscriptions" ADD COLUMN "enrollment_fee_discount_cents" INTEGER NOT NULL DEFAULT 0;
