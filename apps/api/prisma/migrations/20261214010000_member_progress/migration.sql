-- CreateEnum
CREATE TYPE "MemberGoalType" AS ENUM ('WEIGHT', 'BODY_FAT', 'MEASUREMENT', 'LIFT', 'CUSTOM');

-- CreateEnum
CREATE TYPE "MemberGoalStatus" AS ENUM ('ACTIVE', 'ACHIEVED', 'CANCELED');

-- CreateEnum
CREATE TYPE "GoalDirection" AS ENUM ('UP', 'DOWN');

-- CreateTable
CREATE TABLE "member_training_profiles" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "member_id" TEXT NOT NULL,
    "goal" "WorkoutGoal",
    "weekly_target" INTEGER,
    "notes" TEXT,
    "updated_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "member_training_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "member_goals" (
    "id" TEXT NOT NULL,
    "organization_id" TEXT NOT NULL,
    "member_id" TEXT NOT NULL,
    "type" "MemberGoalType" NOT NULL,
    "title" TEXT,
    "site" TEXT,
    "exercise_id" TEXT,
    "direction" "GoalDirection",
    "start_value" INTEGER,
    "target_value" INTEGER,
    "deadline" DATE,
    "status" "MemberGoalStatus" NOT NULL DEFAULT 'ACTIVE',
    "achieved_at" TIMESTAMP(3),
    "notes" TEXT,
    "created_by_user_id" TEXT,
    "updated_by_user_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "member_goals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "member_training_profiles_member_id_key" ON "member_training_profiles"("member_id");

-- CreateIndex
CREATE UNIQUE INDEX "member_training_profiles_organization_id_member_id_key" ON "member_training_profiles"("organization_id", "member_id");

-- CreateIndex
CREATE INDEX "member_goals_organization_id_member_id_status_idx" ON "member_goals"("organization_id", "member_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "member_goals_organization_id_id_key" ON "member_goals"("organization_id", "id");

-- AddForeignKey
ALTER TABLE "member_training_profiles" ADD CONSTRAINT "member_training_profiles_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_training_profiles" ADD CONSTRAINT "member_training_profiles_organization_id_member_id_fkey" FOREIGN KEY ("organization_id", "member_id") REFERENCES "members"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_goals" ADD CONSTRAINT "member_goals_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_goals" ADD CONSTRAINT "member_goals_organization_id_member_id_fkey" FOREIGN KEY ("organization_id", "member_id") REFERENCES "members"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_goals" ADD CONSTRAINT "member_goals_exercise_id_fkey" FOREIGN KEY ("exercise_id") REFERENCES "exercises"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Valores válidos (a API já valida; o banco garante).
ALTER TABLE "member_training_profiles" ADD CONSTRAINT "member_training_profiles_weekly_check" CHECK ("weekly_target" IS NULL OR "weekly_target" BETWEEN 1 AND 7);
ALTER TABLE "member_goals" ADD CONSTRAINT "member_goals_shape_check" CHECK (
  ("type" = 'CUSTOM' AND "title" IS NOT NULL AND "target_value" IS NULL)
  OR ("type" <> 'CUSTOM' AND "target_value" > 0 AND "direction" IS NOT NULL)
) ;
ALTER TABLE "member_goals" ADD CONSTRAINT "member_goals_refs_check" CHECK (
  ("type" = 'MEASUREMENT') = ("site" IS NOT NULL) AND ("type" = 'LIFT') = ("exercise_id" IS NOT NULL)
);
ALTER TABLE "member_goals" ADD CONSTRAINT "member_goals_achieved_check" CHECK (("status" = 'ACHIEVED') = ("achieved_at" IS NOT NULL));
