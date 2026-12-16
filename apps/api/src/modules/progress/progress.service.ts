import { HttpStatus, Injectable } from '@nestjs/common';
import type { MemberGoal, Prisma } from '@prisma/client';
import {
  bodyComposition, ageOnDate, GOAL_UNITS, GoalSchema, MemberProgressSchema, PERMISSIONS,
  type BodySite, type CreateGoalSchema, type Goal, type GoalType, type LoadSeries, type MemberProgress, type PersonalRecord,
  type SaveTrainingProfileSchema, type SkinfoldSite, type TrainingProfile, type UpdateGoalSchema,
} from '@shapeiro/contracts';
import type { z } from 'zod';
import { ApiException } from '../../common/exceptions/api.exception';
import type { AuthenticatedUser } from '../../common/types/request-context';
import { businessDateOf, dateColumnToBusinessDate, diffDays, startOfBusinessDay } from '../../common/utils/business-time';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import type { MutationMeta } from '../members/members.service';
import { bucketByWeek, epley1Rm, goalDirection, goalProgress, weeksOnTarget } from './progress-math';

type CreateGoal = z.output<typeof CreateGoalSchema>;
type UpdateGoal = z.output<typeof UpdateGoalSchema>;
type SaveProfile = z.output<typeof SaveTrainingProfileSchema>;
type GoalRow = MemberGoal & { exercise: { name: string } | null };

/** Fator entre o valor da API e o inteiro guardado. */
const SCALE: Record<Exclude<GoalType, 'CUSTOM'>, number> = { WEIGHT: 1000, BODY_FAT: 10, MEASUREMENT: 10, LIFT: 1000 };
const BODY_TYPES: GoalType[] = ['WEIGHT', 'BODY_FAT', 'MEASUREMENT'];
const CHECK_IN_ACTIONS = ['access.check_in', 'access.manual_override'];
const DAY = 86_400_000;
const round = (value: number, places: number) => Math.round(value * 10 ** places) / 10 ** places;
const notFound = () => new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Meta não encontrada.');

interface BodyNow { weightGrams: number | null; bodyFatTenths: number | null; measurementsMm: Partial<Record<BodySite, number>> }

@Injectable()
export class ProgressService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  private async member(organizationId: string, memberId: string) {
    const member = await this.prisma.member.findFirst({
      where: { organizationId, id: memberId, deletedAt: null }, select: { id: true, birthDate: true },
    });
    if (!member) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Aluno não encontrado.',
        [{ field: 'memberId', code: 'invalid_member', message: 'Aluno não encontrado.' }]);
    }
    return member;
  }

  private async timezone(organizationId: string): Promise<string> {
    const org = await this.prisma.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } });
    return org?.timezone ?? 'America/Sao_Paulo';
  }

  /** Peso, % de gordura e perímetros da última avaliação, em inteiros (g, décimos de %, mm). */
  private async bodyNow(organizationId: string, memberId: string, birthDate: Date | null): Promise<BodyNow> {
    const last = await this.prisma.physicalAssessment.findFirst({
      where: { organizationId, memberId }, orderBy: [{ assessedOn: 'desc' }, { createdAt: 'desc' }],
    });
    if (!last) return { weightGrams: null, bodyFatTenths: null, measurementsMm: {} };
    const toMap = (json: Prisma.JsonValue) => (json && typeof json === 'object' && !Array.isArray(json) ? json as Record<string, number> : {});
    const assessedOn = last.assessedOn.toISOString().slice(0, 10);
    const composition = bodyComposition({
      sex: last.sex, age: birthDate ? ageOnDate(birthDate.toISOString().slice(0, 10), assessedOn) : null,
      weightKg: last.weightGrams === null ? null : last.weightGrams / 1000, heightCm: last.heightMm === null ? null : last.heightMm / 10,
      protocol: last.protocol, bodyFatPercentInput: last.bodyFatTenths === null ? null : last.bodyFatTenths / 10,
      skinfolds: Object.fromEntries(Object.entries(toMap(last.skinfolds)).map(([k, v]) => [k, v / 10])) as Partial<Record<SkinfoldSite, number>>,
      measurements: {},
    });
    return {
      weightGrams: last.weightGrams,
      bodyFatTenths: composition.bodyFatPercent === null ? null : Math.round(composition.bodyFatPercent * 10),
      measurementsMm: toMap(last.measurements) as Partial<Record<BodySite, number>>,
    };
  }

  private async bestLiftGrams(organizationId: string, memberId: string, exerciseId: string): Promise<number | null> {
    const best = await this.prisma.workoutSetLog.aggregate({
      where: { organizationId, exerciseId, session: { memberId } }, _max: { loadGrams: true },
    });
    return best._max.loadGrams ?? null;
  }

  private currentScaled(goal: Pick<MemberGoal, 'type' | 'site'>, body: BodyNow, lift: number | null): number | null {
    switch (goal.type) {
      case 'WEIGHT': return body.weightGrams;
      case 'BODY_FAT': return body.bodyFatTenths;
      case 'MEASUREMENT': return goal.site ? body.measurementsMm[goal.site as BodySite] ?? null : null;
      case 'LIFT': return lift;
      default: return null;
    }
  }

  private serializeGoal(row: GoalRow, current: number | null, today: string, names: Map<string, string>, canSeeBody: boolean): Goal {
    const hidden = BODY_TYPES.includes(row.type) && !canSeeBody;
    const scale = row.type === 'CUSTOM' ? 1 : SCALE[row.type];
    const unscale = (v: number | null) => (v === null || hidden ? null : round(v / scale, 2));
    const progress = row.type === 'CUSTOM' || row.targetValue === null || row.direction === null || hidden
      ? { progressPercent: null, reached: false }
      : goalProgress(row.direction, row.startValue, row.targetValue, current);
    const deadline = row.deadline ? row.deadline.toISOString().slice(0, 10) : null;
    return GoalSchema.parse({
      id: row.id, memberId: row.memberId, type: row.type, title: row.title, site: row.site, exerciseId: row.exerciseId,
      exerciseName: row.exercise?.name ?? null, unit: GOAL_UNITS[row.type], direction: row.direction,
      startValue: unscale(row.startValue), targetValue: row.targetValue === null ? null : round(row.targetValue / scale, 2),
      currentValue: unscale(current), ...progress, deadline, daysLeft: deadline ? diffDays(today, deadline) : null,
      status: row.status, achievedAt: row.achievedAt?.toISOString() ?? null, notes: row.notes,
      createdByName: row.createdByUserId ? names.get(row.createdByUserId) ?? null : null, createdAt: row.createdAt.toISOString(),
    });
  }

  private async goals(organizationId: string, memberId: string, birthDate: Date | null, tz: string, canSeeBody: boolean,
    onlyId?: string): Promise<Goal[]> {
    const rows = await this.prisma.memberGoal.findMany({
      where: { organizationId, memberId, ...(onlyId ? { id: onlyId } : {}) }, include: { exercise: { select: { name: true } } },
      orderBy: [{ status: 'asc' }, { deadline: { sort: 'asc', nulls: 'last' } }, { createdAt: 'desc' }],
    });
    if (rows.length === 0) return [];
    const body = rows.some((r) => BODY_TYPES.includes(r.type)) ? await this.bodyNow(organizationId, memberId, birthDate) : null;
    const lifts = new Map<string, number | null>();
    for (const exerciseId of new Set(rows.map((r) => r.exerciseId).filter((id): id is string => Boolean(id)))) {
      lifts.set(exerciseId, await this.bestLiftGrams(organizationId, memberId, exerciseId));
    }
    const ids = [...new Set(rows.map((r) => r.createdByUserId).filter((id): id is string => Boolean(id)))];
    const users = ids.length ? await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true, displayName: true } }) : [];
    const names = new Map(users.map((u) => [u.id, u.displayName || u.fullName]));
    const today = businessDateOf(new Date(), tz);
    return rows.map((row) => this.serializeGoal(row,
      this.currentScaled(row, body ?? { weightGrams: null, bodyFatTenths: null, measurementsMm: {} }, row.exerciseId ? lifts.get(row.exerciseId) ?? null : null),
      today, names, canSeeBody));
  }

  // --- Evolução ------------------------------------------------------------------------------

  /** `canSeeBody`: equipe com acesso à avaliação, ou o próprio aluno no app. */
  async progress(organizationId: string, canSeeBody: boolean, memberId: string, weeks: number): Promise<MemberProgress> {
    const member = await this.member(organizationId, memberId);
    const tz = await this.timezone(organizationId);
    const now = new Date();
    const since = new Date(now.getTime() - (Math.max(weeks, 5) + 1) * 7 * DAY);
    const [profileRow, sessions, checkIns, lastSession, lastCheckIn, logs, wods] = await Promise.all([
      this.prisma.memberTrainingProfile.findFirst({ where: { organizationId, memberId } }),
      this.prisma.workoutSession.findMany({ where: { organizationId, memberId, performedAt: { gte: since } }, select: { performedAt: true } }),
      this.prisma.auditLog.findMany({
        where: { organizationId, resourceType: 'member', resourceId: memberId, action: { in: CHECK_IN_ACTIONS }, createdAt: { gte: since } },
        select: { createdAt: true },
      }),
      this.prisma.workoutSession.findFirst({ where: { organizationId, memberId }, orderBy: { performedAt: 'desc' }, select: { performedAt: true } }),
      this.prisma.auditLog.findFirst({
        where: { organizationId, resourceType: 'member', resourceId: memberId, action: { in: CHECK_IN_ACTIONS } },
        orderBy: { createdAt: 'desc' }, select: { createdAt: true },
      }),
      this.prisma.workoutSetLog.findMany({
        where: { organizationId, session: { memberId } },
        select: { exerciseId: true, exerciseName: true, reps: true, loadGrams: true, sessionId: true, session: { select: { performedAt: true } } },
        orderBy: { session: { performedAt: 'desc' } }, take: 5000,
      }),
      // WOD com resultado é treino feito: aluno de CrossFit não registra ficha
      this.prisma.wodResult.findMany({ where: { organizationId, memberId }, select: { wod: { select: { date: true } } } }),
    ]);

    // O WOD só tem a data: conta como treino ao meio-dia daquele dia, no fuso da academia
    const wodTimes = wods.map((w) => new Date(startOfBusinessDay(dateColumnToBusinessDate(w.wod.date), tz).getTime() + 12 * 3_600_000));
    const lastTraining = [lastSession?.performedAt, ...wodTimes].filter((d): d is Date => Boolean(d))
      .reduce<Date | null>((max, d) => (max && max.getTime() >= d.getTime() ? max : d), null);
    const sessionTimes = [...sessions.map((s) => s.performedAt), ...wodTimes.filter((t) => t.getTime() >= since.getTime())];
    const checkInTimes = checkIns.map((c) => c.createdAt);
    const sessionWeeks = bucketByWeek(sessionTimes, weeks, now, tz);
    const checkInWeeks = bucketByWeek(checkInTimes, weeks, now, tz);
    const lastFive = bucketByWeek(sessionTimes, 5, now, tz).counts.slice(0, 4);
    const profile: TrainingProfile = {
      goal: profileRow?.goal ?? null, weeklyTarget: profileRow?.weeklyTarget ?? null, notes: profileRow?.notes ?? null,
      updatedAt: profileRow?.updatedAt.toISOString() ?? null,
    };
    const cutoff30 = now.getTime() - 30 * DAY;

    // Recordes e evolução de carga a partir das séries registradas
    type Agg = { name: string; sessions: Set<string>; lastAt: number; record: PersonalRecord; byDate: Map<string, { load: number | null; rm: number | null; reps: number }> };
    const byExercise = new Map<string, Agg>();
    for (const log of logs) {
      const date = businessDateOf(log.session.performedAt, tz);
      const loadKg = log.loadGrams === null ? null : log.loadGrams / 1000;
      const rm = epley1Rm(loadKg, log.reps);
      let agg = byExercise.get(log.exerciseId);
      if (!agg) {
        agg = {
          name: log.exerciseName, sessions: new Set(), lastAt: log.session.performedAt.getTime(), byDate: new Map(),
          record: { exerciseId: log.exerciseId, exerciseName: log.exerciseName, bestLoadKg: null, bestLoadReps: null, bestLoadOn: null,
            best1RmKg: null, best1RmOn: null, maxReps: 0, sessions: 0 },
        };
        byExercise.set(log.exerciseId, agg);
      }
      agg.sessions.add(log.sessionId);
      const r = agg.record;
      if (loadKg !== null && (r.bestLoadKg === null || loadKg > r.bestLoadKg || (loadKg === r.bestLoadKg && log.reps > (r.bestLoadReps ?? 0)))) {
        r.bestLoadKg = loadKg; r.bestLoadReps = log.reps; r.bestLoadOn = date;
      }
      if (rm !== null && (r.best1RmKg === null || rm > r.best1RmKg)) { r.best1RmKg = rm; r.best1RmOn = date; }
      r.maxReps = Math.max(r.maxReps, log.reps);
      const point = agg.byDate.get(date) ?? { load: null, rm: null, reps: 0 };
      if (loadKg !== null) point.load = Math.max(point.load ?? 0, loadKg);
      if (rm !== null) point.rm = Math.max(point.rm ?? 0, rm);
      point.reps = Math.max(point.reps, log.reps);
      agg.byDate.set(date, point);
    }
    const aggs = [...byExercise.values()].map((a) => ({ ...a, record: { ...a.record, sessions: a.sessions.size } }));
    const records = [...aggs].sort((a, b) => b.lastAt - a.lastAt).slice(0, 30).map((a) => a.record);
    const loads: LoadSeries[] = [...aggs].sort((a, b) => b.sessions.size - a.sessions.size || b.lastAt - a.lastAt).slice(0, 12).map((a) => ({
      exerciseId: a.record.exerciseId, exerciseName: a.name,
      points: [...a.byDate.entries()].sort(([x], [y]) => x.localeCompare(y))
        .map(([date, p]) => ({ date, maxLoadKg: p.load, est1RmKg: p.rm, maxReps: p.reps })),
    }));

    return MemberProgressSchema.parse({
      memberId, timezone: tz, profile,
      frequency: {
        weeks: sessionWeeks.weekStarts.map((weekStart, i) => ({ weekStart, sessions: sessionWeeks.counts[i]!, checkIns: checkInWeeks.counts[i]! })),
        sessionsLast30: sessionTimes.filter((t) => t.getTime() >= cutoff30).length,
        checkInsLast30: checkInTimes.filter((t) => t.getTime() >= cutoff30).length,
        averagePerWeek: round(lastFive.reduce((a, b) => a + b, 0) / 4, 1),
        weeksOnTarget: weeksOnTarget(sessionWeeks.counts, profile.weeklyTarget),
        lastSessionAt: lastTraining?.toISOString() ?? null,
        lastCheckInAt: lastCheckIn?.createdAt.toISOString() ?? null,
      },
      records, loads,
      goals: await this.goals(organizationId, memberId, member.birthDate, tz, canSeeBody),
    });
  }

  // --- Objetivo ------------------------------------------------------------------------------

  async saveProfile(organizationId: string, user: AuthenticatedUser, memberId: string, input: SaveProfile, meta: MutationMeta): Promise<TrainingProfile> {
    await this.member(organizationId, memberId);
    const data = { goal: input.goal, weeklyTarget: input.weeklyTarget, notes: input.notes, updatedByUserId: user.userId };
    const row = await this.prisma.memberTrainingProfile.upsert({
      where: { memberId }, create: { organizationId, memberId, ...data }, update: data,
    });
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'member_training_profile.updated', resourceType: 'member',
      resourceId: memberId, metadata: { goal: input.goal, weeklyTarget: input.weeklyTarget }, ...meta });
    return { goal: row.goal, weeklyTarget: row.weeklyTarget, notes: row.notes, updatedAt: row.updatedAt.toISOString() };
  }

  // --- Metas ---------------------------------------------------------------------------------

  async createGoal(organizationId: string, user: AuthenticatedUser, input: CreateGoal, meta: MutationMeta): Promise<Goal> {
    const member = await this.member(organizationId, input.memberId);
    if (input.exerciseId) {
      const exercise = await this.prisma.exercise.count({
        where: { id: input.exerciseId, deletedAt: null, OR: [{ source: 'CATALOG', organizationId: null }, { source: 'CUSTOM', organizationId }] },
      });
      if (!exercise) {
        throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Exercício não encontrado na biblioteca.',
          [{ field: 'exerciseId', code: 'invalid_exercise', message: 'Exercício não encontrado.' }]);
      }
    }
    let direction: 'UP' | 'DOWN' | null = null;
    let startValue: number | null = null;
    let targetValue: number | null = null;
    if (input.type !== 'CUSTOM') {
      targetValue = Math.round(input.targetValue! * SCALE[input.type]);
      const body = BODY_TYPES.includes(input.type) ? await this.bodyNow(organizationId, input.memberId, member.birthDate) : null;
      const lift = input.exerciseId ? await this.bestLiftGrams(organizationId, input.memberId, input.exerciseId) : null;
      startValue = this.currentScaled({ type: input.type, site: input.site }, body ?? { weightGrams: null, bodyFatTenths: null, measurementsMm: {} }, lift);
      direction = goalDirection(input.type, startValue, targetValue);
    }
    const row = await this.prisma.memberGoal.create({
      data: {
        organizationId, memberId: input.memberId, type: input.type, title: input.title, site: input.site, exerciseId: input.exerciseId,
        direction, startValue, targetValue, deadline: input.deadline ? new Date(`${input.deadline}T00:00:00.000Z`) : null,
        notes: input.notes, createdByUserId: user.userId, updatedByUserId: user.userId,
      },
    });
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'member_goal.created', resourceType: 'member_goal',
      resourceId: row.id, metadata: { memberId: input.memberId, type: input.type, deadline: input.deadline }, ...meta });
    return this.oneGoal(organizationId, user, row.id);
  }

  private async findGoal(organizationId: string, id: string) {
    const row = await this.prisma.memberGoal.findFirst({ where: { organizationId, id } });
    if (!row) throw notFound();
    return row;
  }

  private async oneGoal(organizationId: string, user: AuthenticatedUser, id: string): Promise<Goal> {
    const row = await this.findGoal(organizationId, id);
    const member = await this.prisma.member.findFirst({ where: { organizationId, id: row.memberId }, select: { birthDate: true } });
    const [goal] = await this.goals(organizationId, row.memberId, member?.birthDate ?? null, await this.timezone(organizationId),
      user.permissions.includes(PERMISSIONS.ASSESSMENTS_READ), id);
    return goal!;
  }

  async updateGoal(organizationId: string, user: AuthenticatedUser, id: string, input: UpdateGoal, meta: MutationMeta): Promise<Goal> {
    const row = await this.findGoal(organizationId, id);
    if (input.title === null && row.type === 'CUSTOM') {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Descreva a meta.', [{ field: 'title', code: 'required', message: 'Descreva a meta.' }]);
    }
    if (input.targetValue !== undefined && row.type === 'CUSTOM') {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Meta livre não tem valor numérico.');
    }
    const data: Prisma.MemberGoalUpdateInput = { updatedByUserId: user.userId };
    if (input.title !== undefined) data.title = input.title;
    if (input.notes !== undefined) data.notes = input.notes;
    if (input.deadline !== undefined) data.deadline = input.deadline ? new Date(`${input.deadline}T00:00:00.000Z`) : null;
    if (input.targetValue !== undefined && row.type !== 'CUSTOM') {
      data.targetValue = Math.round(input.targetValue * SCALE[row.type]);
      data.direction = goalDirection(row.type, row.startValue, data.targetValue);
    }
    if (input.status !== undefined && input.status !== row.status) {
      data.status = input.status;
      data.achievedAt = input.status === 'ACHIEVED' ? new Date() : null;
    }
    await this.prisma.memberGoal.update({ where: { id }, data });
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'member_goal.updated', resourceType: 'member_goal',
      resourceId: id, metadata: { memberId: row.memberId, fields: Object.keys(input).filter((k) => input[k as keyof UpdateGoal] !== undefined), status: input.status }, ...meta });
    return this.oneGoal(organizationId, user, id);
  }

  async deleteGoal(organizationId: string, user: AuthenticatedUser, id: string, meta: MutationMeta): Promise<void> {
    const row = await this.findGoal(organizationId, id);
    await this.prisma.memberGoal.delete({ where: { id } });
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'member_goal.deleted', resourceType: 'member_goal',
      resourceId: id, metadata: { memberId: row.memberId, type: row.type }, ...meta });
  }
}
