-- Modelo de treino: da academia (compartilhado) ou só do professor que criou (ADR-025)
ALTER TABLE "workout_plans" ADD COLUMN "shared" BOOLEAN NOT NULL DEFAULT true;
