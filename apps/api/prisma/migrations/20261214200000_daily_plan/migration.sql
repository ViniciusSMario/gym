-- Diária: plano de um dia só (ADR-025)
ALTER TYPE "PlanBillingCycle" ADD VALUE IF NOT EXISTS 'DAILY' BEFORE 'WEEKLY';
