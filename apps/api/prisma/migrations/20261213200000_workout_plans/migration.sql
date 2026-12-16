-- CreateEnum
CREATE TYPE "WorkoutGoal" AS ENUM ('HYPERTROPHY', 'WEIGHT_LOSS', 'STRENGTH', 'CONDITIONING', 'CROSSFIT', 'MOBILITY', 'HEALTH');

-- CreateEnum
CREATE TYPE "WorkoutLevel" AS ENUM ('BEGINNER', 'INTERMEDIATE', 'ADVANCED');

-- CreateEnum
CREATE TYPE "WorkoutMethod" AS ENUM ('NORMAL', 'BISET', 'TRISET', 'DROP_SET', 'REST_PAUSE', 'PYRAMID', 'CIRCUIT', 'ISOMETRY');

-- CreateEnum
CREATE TYPE "WorkoutPlanStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateTable
CREATE TABLE "workout_plans" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "member_id" TEXT,
    "source_plan_id" TEXT,
    "name" TEXT NOT NULL,
    "goal" "WorkoutGoal" NOT NULL,
    "level" "WorkoutLevel" NOT NULL,
    "status" "WorkoutPlanStatus" NOT NULL DEFAULT 'ACTIVE',
    "notes" TEXT,
    "starts_on" DATE,
    "ends_on" DATE,
    "created_by_user_id" TEXT,
    "updated_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "workout_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workout_days" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "plan_id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "name" TEXT,
    "notes" TEXT,
    "position" INTEGER NOT NULL,

    CONSTRAINT "workout_days_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workout_items" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "day_id" TEXT NOT NULL,
    "exercise_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "sets" INTEGER NOT NULL,
    "reps" TEXT NOT NULL,
    "load_grams" INTEGER,
    "rest_seconds" INTEGER,
    "method" "WorkoutMethod" NOT NULL DEFAULT 'NORMAL',
    "tempo" TEXT,
    "notes" TEXT,

    CONSTRAINT "workout_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workout_sessions" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "member_id" TEXT NOT NULL,
    "plan_id" TEXT,
    "day_id" TEXT,
    "plan_name" TEXT NOT NULL,
    "day_label" TEXT NOT NULL,
    "day_name" TEXT,
    "performed_at" TIMESTAMP(3) NOT NULL,
    "perceived_effort" INTEGER,
    "notes" TEXT,
    "recorded_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workout_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workout_set_logs" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "item_id" TEXT,
    "exercise_id" TEXT NOT NULL,
    "exercise_name" TEXT NOT NULL,
    "set_number" INTEGER NOT NULL,
    "reps" INTEGER NOT NULL,
    "load_grams" INTEGER,

    CONSTRAINT "workout_set_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "workout_plans_organization_id_member_id_status_idx" ON "workout_plans"("organization_id", "member_id", "status");

-- CreateIndex
CREATE INDEX "workout_plans_organization_id_deleted_at_idx" ON "workout_plans"("organization_id", "deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "workout_plans_organization_id_id_key" ON "workout_plans"("organization_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "workout_days_organization_id_id_key" ON "workout_days"("organization_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "workout_days_plan_id_label_key" ON "workout_days"("plan_id", "label");

-- CreateIndex
CREATE INDEX "workout_items_day_id_position_idx" ON "workout_items"("day_id", "position");

-- CreateIndex
CREATE INDEX "workout_items_exercise_id_idx" ON "workout_items"("exercise_id");

-- CreateIndex
CREATE UNIQUE INDEX "workout_items_organization_id_id_key" ON "workout_items"("organization_id", "id");

-- CreateIndex
CREATE INDEX "workout_sessions_organization_id_member_id_performed_at_idx" ON "workout_sessions"("organization_id", "member_id", "performed_at");

-- CreateIndex
CREATE UNIQUE INDEX "workout_sessions_organization_id_id_key" ON "workout_sessions"("organization_id", "id");

-- CreateIndex
CREATE INDEX "workout_set_logs_session_id_set_number_idx" ON "workout_set_logs"("session_id", "set_number");

-- CreateIndex
CREATE INDEX "workout_set_logs_organization_id_exercise_id_idx" ON "workout_set_logs"("organization_id", "exercise_id");

-- AddForeignKey
ALTER TABLE "workout_plans" ADD CONSTRAINT "workout_plans_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workout_plans" ADD CONSTRAINT "workout_plans_organization_id_member_id_fkey" FOREIGN KEY ("organization_id", "member_id") REFERENCES "members"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workout_days" ADD CONSTRAINT "workout_days_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workout_days" ADD CONSTRAINT "workout_days_organization_id_plan_id_fkey" FOREIGN KEY ("organization_id", "plan_id") REFERENCES "workout_plans"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workout_items" ADD CONSTRAINT "workout_items_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workout_items" ADD CONSTRAINT "workout_items_organization_id_day_id_fkey" FOREIGN KEY ("organization_id", "day_id") REFERENCES "workout_days"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workout_items" ADD CONSTRAINT "workout_items_exercise_id_fkey" FOREIGN KEY ("exercise_id") REFERENCES "exercises"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workout_sessions" ADD CONSTRAINT "workout_sessions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workout_sessions" ADD CONSTRAINT "workout_sessions_organization_id_member_id_fkey" FOREIGN KEY ("organization_id", "member_id") REFERENCES "members"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workout_sessions" ADD CONSTRAINT "workout_sessions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "workout_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workout_sessions" ADD CONSTRAINT "workout_sessions_day_id_fkey" FOREIGN KEY ("day_id") REFERENCES "workout_days"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workout_set_logs" ADD CONSTRAINT "workout_set_logs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workout_set_logs" ADD CONSTRAINT "workout_set_logs_organization_id_session_id_fkey" FOREIGN KEY ("organization_id", "session_id") REFERENCES "workout_sessions"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workout_set_logs" ADD CONSTRAINT "workout_set_logs_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "workout_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workout_set_logs" ADD CONSTRAINT "workout_set_logs_exercise_id_fkey" FOREIGN KEY ("exercise_id") REFERENCES "exercises"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Valores válidos (a API já valida; o banco garante).
ALTER TABLE "workout_items" ADD CONSTRAINT "workout_items_values_check" CHECK (
  "sets" BETWEEN 1 AND 20 AND "position" >= 0 AND ("load_grams" IS NULL OR "load_grams" >= 0)
  AND ("rest_seconds" IS NULL OR "rest_seconds" BETWEEN 0 AND 900)
);
ALTER TABLE "workout_set_logs" ADD CONSTRAINT "workout_set_logs_values_check" CHECK (
  "set_number" >= 1 AND "reps" >= 0 AND ("load_grams" IS NULL OR "load_grams" >= 0)
);
ALTER TABLE "workout_sessions" ADD CONSTRAINT "workout_sessions_effort_check" CHECK (
  "perceived_effort" IS NULL OR "perceived_effort" BETWEEN 1 AND 10
);
ALTER TABLE "workout_plans" ADD CONSTRAINT "workout_plans_dates_check" CHECK (
  "starts_on" IS NULL OR "ends_on" IS NULL OR "ends_on" >= "starts_on"
);
