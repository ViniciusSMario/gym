-- Diária: o período começa e termina no mesmo dia (fim inclusivo, como nos outros ciclos) (ADR-025)
ALTER TABLE "charges" DROP CONSTRAINT "charges_period_check";
ALTER TABLE "charges" ADD CONSTRAINT "charges_period_check" CHECK (
  ("kind" = 'MEMBERSHIP' AND "subscription_id" IS NOT NULL AND "period_start" IS NOT NULL AND "period_end" IS NOT NULL AND "period_end" >= "period_start")
  OR ("kind" <> 'MEMBERSHIP' AND "period_start" IS NULL AND "period_end" IS NULL));
