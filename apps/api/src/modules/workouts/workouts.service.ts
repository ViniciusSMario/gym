import { HttpStatus, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  WorkoutPlanListQuerySchema, WorkoutPlanSchema, WorkoutPlanSummarySchema, WorkoutSessionSchema,
  type CreateWorkoutPlanSchema, type LogWorkoutSessionSchema, type PrescribeWorkoutInput, type SaveAsTemplateInput,
  type SaveWorkoutPlanSchema, type WorkoutExerciseRef, type WorkoutPlan, type WorkoutPlanListResponse, type WorkoutPlanStatus,
  type WorkoutSession, type WorkoutSessionListResponse,
} from '@shapeiro/contracts';
import type { z } from 'zod';
import { ApiException } from '../../common/exceptions/api.exception';
import type { AuthenticatedUser } from '../../common/types/request-context';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import type { MutationMeta } from '../members/members.service';
import { MediaUrlService } from '../storage/media-url.service';

type SavePlan = z.output<typeof SaveWorkoutPlanSchema>;
type CreatePlan = z.output<typeof CreateWorkoutPlanSchema>;
type ListQuery = z.output<typeof WorkoutPlanListQuerySchema>;
type LogSession = z.output<typeof LogWorkoutSessionSchema>;

const EXERCISE_REF = {
  select: {
    id: true, name: true, category: true, source: true,
    media: { orderBy: [{ position: 'asc' }, { createdAt: 'asc' }], select: { id: true, kind: true, storageKey: true } },
  },
} as const satisfies Prisma.ExerciseDefaultArgs;

const PLAN_INCLUDE = {
  member: { select: { fullName: true, socialName: true } },
  days: {
    orderBy: { position: 'asc' },
    include: { items: { orderBy: { position: 'asc' }, include: { exercise: EXERCISE_REF } } },
  },
} as const satisfies Prisma.WorkoutPlanInclude;
type PlanRow = Prisma.WorkoutPlanGetPayload<{ include: typeof PLAN_INCLUDE }>;
type ExerciseRefRow = Prisma.ExerciseGetPayload<typeof EXERCISE_REF>;

const toDate = (value: string | null | undefined) => (value ? new Date(`${value}T00:00:00.000Z`) : null);
const fromDate = (value: Date | null) => (value ? value.toISOString().slice(0, 10) : null);
const toGrams = (kg: number | null) => (kg === null ? null : Math.round(kg * 1000));
const toKg = (grams: number | null) => (grams === null ? null : grams / 1000);
const notFound = (what = 'Ficha de treino') => new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', `${what} não encontrada.`);

/**
 * Dono da regra dos modelos (ADR-025): o professor cria os dele (privados por padrão) e usa os da academia;
 * dono e gestor (quem não é professor) cuidam de todos. Ficha de aluno qualquer professor ajusta (cobre o colega).
 */
const managesAll = (user: AuthenticatedUser) => user.roleCode !== 'INSTRUCTOR';
type Ownable = { memberId: string | null; shared: boolean; createdByUserId: string | null };
const canSee = (row: Ownable, user?: AuthenticatedUser) =>
  !user || row.memberId !== null || row.shared || managesAll(user) || row.createdByUserId === user.userId;
const canEdit = (row: Ownable, user?: AuthenticatedUser) =>
  Boolean(user) && (row.memberId !== null || managesAll(user!) || row.createdByUserId === user!.userId);
const notYours = () => new ApiException(HttpStatus.FORBIDDEN, 'FORBIDDEN',
  'Este modelo é de outro professor: só quem criou, o dono ou o gestor muda. Use "Passar para aluno" ou salve uma cópia.');

@Injectable()
export class WorkoutsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly urls: MediaUrlService,
  ) {}

  // --- serialização --------------------------------------------------------------------------

  exerciseRef(row: ExerciseRefRow): WorkoutExerciseRef {
    const image = row.media.find((m) => m.kind === 'IMAGE');
    return {
      id: row.id, name: row.name, category: row.category, source: row.source,
      hasVideo: row.media.some((m) => m.kind === 'VIDEO'),
      thumbUrl: image ? (row.source === 'CATALOG' ? `/exercicios/${image.storageKey}` : this.urls.signedPath(image.id)) : null,
    };
  }

  private async userNames(ids: Array<string | null>): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
    if (unique.length === 0) return new Map();
    const users = await this.prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, fullName: true, displayName: true } });
    return new Map(users.map((u) => [u.id, u.displayName || u.fullName]));
  }

  private base(row: Omit<PlanRow, 'days'>, names: Map<string, string>, viewer?: AuthenticatedUser) {
    return {
      id: row.id, memberId: row.memberId, memberName: row.member ? row.member.socialName || row.member.fullName : null,
      isTemplate: row.memberId === null, sourcePlanId: row.sourcePlanId, name: row.name, goal: row.goal, level: row.level,
      status: row.status, notes: row.notes, startsOn: fromDate(row.startsOn), endsOn: fromDate(row.endsOn),
      createdByName: row.createdByUserId ? names.get(row.createdByUserId) ?? null : null,
      shared: row.shared, createdByMe: Boolean(viewer) && row.createdByUserId === viewer!.userId, canEdit: canEdit(row, viewer),
      createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
    };
  }

  private async serialize(row: PlanRow, viewer?: AuthenticatedUser): Promise<WorkoutPlan> {
    const names = await this.userNames([row.createdByUserId]);
    return WorkoutPlanSchema.parse({
      ...this.base(row, names, viewer),
      days: row.days.map((day) => ({
        id: day.id, label: day.label, name: day.name, notes: day.notes, position: day.position,
        items: day.items.map((item) => ({
          id: item.id, position: item.position, exercise: this.exerciseRef(item.exercise), sets: item.sets, reps: item.reps,
          loadKg: toKg(item.loadGrams), restSeconds: item.restSeconds, method: item.method, tempo: item.tempo, notes: item.notes,
        })),
      })),
    });
  }

  // --- leitura -------------------------------------------------------------------------------

  /** Ficha visível para quem pede (modelo privado de outro professor não aparece: 404). */
  private async findPlan(organizationId: string, id: string, viewer?: AuthenticatedUser): Promise<PlanRow> {
    const row = await this.prisma.workoutPlan.findFirst({ where: { organizationId, id, deletedAt: null }, include: PLAN_INCLUDE });
    if (!row || !canSee(row, viewer)) throw notFound();
    return row;
  }

  /** Para mudar: além de ver, precisa poder editar (modelo de outro professor → 403). */
  private async findEditable(organizationId: string, id: string, user: AuthenticatedUser): Promise<PlanRow> {
    const row = await this.findPlan(organizationId, id, user);
    if (!canEdit(row, user)) throw notYours();
    return row;
  }

  async get(organizationId: string, id: string, viewer?: AuthenticatedUser): Promise<WorkoutPlan> {
    return this.serialize(await this.findPlan(organizationId, id, viewer), viewer);
  }

  async list(organizationId: string, query: ListQuery, viewer: AuthenticatedUser): Promise<WorkoutPlanListResponse> {
    const and: Prisma.WorkoutPlanWhereInput[] = [{ organizationId, deletedAt: null }];
    and.push(query.scope === 'templates' ? { memberId: null } : { memberId: { not: null } });
    if (query.owner === 'mine') and.push({ createdByUserId: viewer.userId });
    else if (query.scope === 'templates') {
      // Da academia: os compartilhados; o dono/gestor vê também os particulares de cada professor
      and.push(managesAll(viewer) ? {} : { shared: true });
    }
    if (query.memberId) and.push({ memberId: query.memberId });
    if (query.status) and.push({ status: query.status });
    else if (query.scope === 'templates' || !query.memberId) and.push({ status: 'ACTIVE' });
    if (query.q) {
      const contains = { contains: query.q, mode: 'insensitive' as const };
      and.push({ OR: [{ name: contains }, { member: { fullName: contains } }, { member: { socialName: contains } }] });
    }
    const where: Prisma.WorkoutPlanWhereInput = { AND: and };
    const [totalItems, rows] = await this.prisma.$transaction([
      this.prisma.workoutPlan.count({ where }),
      this.prisma.workoutPlan.findMany({
        where,
        include: {
          member: { select: { fullName: true, socialName: true } },
          days: { orderBy: { position: 'asc' }, select: { label: true, _count: { select: { items: true } } } },
        },
        orderBy: [{ status: 'asc' }, { updatedAt: 'desc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.pageSize, take: query.pageSize,
      }),
    ]);
    const lastSessions = rows.length
      ? await this.prisma.workoutSession.groupBy({
        by: ['planId'], where: { organizationId, planId: { in: rows.map((r) => r.id) } }, _max: { performedAt: true },
      })
      : [];
    const lastByPlan = new Map(lastSessions.map((s) => [s.planId, s._max.performedAt]));
    const names = await this.userNames(rows.map((r) => r.createdByUserId));
    return {
      items: rows.map((row) => WorkoutPlanSummarySchema.parse({
        ...this.base(row, names, viewer),
        dayLabels: row.days.map((d) => d.label),
        exerciseCount: row.days.reduce((sum, d) => sum + d._count.items, 0),
        lastSessionAt: lastByPlan.get(row.id)?.toISOString() ?? null,
      })),
      meta: { page: query.page, pageSize: query.pageSize, totalItems, totalPages: Math.ceil(totalItems / query.pageSize) },
    };
  }

  // --- escrita -------------------------------------------------------------------------------

  private async assertMember(organizationId: string, memberId: string): Promise<void> {
    const member = await this.prisma.member.findFirst({ where: { organizationId, id: memberId, deletedAt: null }, select: { id: true } });
    if (!member) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Aluno não encontrado.',
        [{ field: 'memberId', code: 'invalid_member', message: 'Aluno não encontrado.' }]);
    }
  }

  /** Exercício precisa ser do catálogo ou da academia; os que já estão na ficha continuam valendo mesmo se excluídos. */
  private async assertExercises(organizationId: string, days: SavePlan['days'], keep: string[] = []): Promise<void> {
    const ids = [...new Set(days.flatMap((d) => d.items.map((i) => i.exerciseId)))].filter((id) => !keep.includes(id));
    if (ids.length === 0) return;
    const found = await this.prisma.exercise.count({
      where: { id: { in: ids }, deletedAt: null, OR: [{ source: 'CATALOG', organizationId: null }, { source: 'CUSTOM', organizationId }] },
    });
    if (found !== ids.length) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Exercício não encontrado na biblioteca.',
        [{ field: 'days', code: 'invalid_exercise', message: 'Algum exercício não existe ou foi excluído.' }]);
    }
  }

  private daysData(organizationId: string, days: SavePlan['days']) {
    return days.map((day, position) => ({
      organizationId, label: day.label, name: day.name, notes: day.notes, position,
      items: {
        // organizationId vem da chave composta do dia (organizationId, dayId)
        create: day.items.map((item, index) => ({
          exerciseId: item.exerciseId, position: index, sets: item.sets, reps: item.reps,
          loadGrams: toGrams(item.loadKg), restSeconds: item.restSeconds, method: item.method, tempo: item.tempo, notes: item.notes,
        })),
      },
    }));
  }

  /** Uma ficha ativa por aluno: ativar outra arquiva as anteriores. */
  private archiveOthers(tx: Prisma.TransactionClient, organizationId: string, memberId: string, exceptId: string) {
    return tx.workoutPlan.updateMany({
      where: { organizationId, memberId, status: 'ACTIVE', deletedAt: null, id: { not: exceptId } },
      data: { status: 'ARCHIVED' },
    });
  }

  private async createPlan(tx: Prisma.TransactionClient, organizationId: string, user: AuthenticatedUser, input: SavePlan,
    extra: { memberId: string | null; sourcePlanId?: string | null }) {
    const userId = user.userId;
    const plan = await tx.workoutPlan.create({
      data: {
        organizationId, memberId: extra.memberId, sourcePlanId: extra.sourcePlanId ?? null, name: input.name, goal: input.goal,
        level: input.level, notes: input.notes, startsOn: toDate(input.startsOn), endsOn: toDate(input.endsOn),
        shared: extra.memberId ? true : input.shared ?? managesAll(user),
        createdByUserId: userId, updatedByUserId: userId,
      },
    });
    for (const day of this.daysData(organizationId, input.days)) {
      await tx.workoutDay.create({ data: { ...day, planId: plan.id } });
    }
    if (extra.memberId) await this.archiveOthers(tx, organizationId, extra.memberId, plan.id);
    return plan;
  }

  async create(organizationId: string, user: AuthenticatedUser, input: CreatePlan, meta: MutationMeta): Promise<WorkoutPlan> {
    const memberId = input.memberId ?? null;
    if (memberId) await this.assertMember(organizationId, memberId);
    await this.assertExercises(organizationId, input.days);
    const plan = await this.prisma.$transaction((tx) => this.createPlan(tx, organizationId, user, input, { memberId }));
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'workout_plan.created', resourceType: 'workout_plan',
      resourceId: plan.id, metadata: { memberId, template: memberId === null }, ...meta });
    return this.get(organizationId, plan.id, user);
  }

  /** Salva a ficha inteira. Treinos já registrados guardam cópia dos nomes e não se perdem. */
  async save(organizationId: string, user: AuthenticatedUser, id: string, input: SavePlan, meta: MutationMeta): Promise<WorkoutPlan> {
    const current = await this.findEditable(organizationId, id, user);
    await this.assertExercises(organizationId, input.days, current.days.flatMap((d) => d.items.map((i) => i.exerciseId)));
    await this.prisma.$transaction(async (tx) => {
      await tx.workoutPlan.update({
        where: { id },
        data: {
          name: input.name, goal: input.goal, level: input.level, notes: input.notes, startsOn: toDate(input.startsOn),
          endsOn: toDate(input.endsOn), updatedByUserId: user.userId,
          ...(current.memberId === null && input.shared !== undefined ? { shared: input.shared } : {}),
        },
      });
      await tx.workoutDay.deleteMany({ where: { organizationId, planId: id } });
      for (const day of this.daysData(organizationId, input.days)) {
        await tx.workoutDay.create({ data: { ...day, planId: id } });
      }
    });
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'workout_plan.updated', resourceType: 'workout_plan',
      resourceId: id, metadata: { days: input.days.length, exercises: input.days.reduce((n, d) => n + d.items.length, 0) }, ...meta });
    return this.get(organizationId, id, user);
  }

  private copyInput(row: PlanRow, overrides: Partial<SavePlan>): SavePlan {
    return {
      name: row.name, goal: row.goal, level: row.level, notes: row.notes, startsOn: null, endsOn: null,
      days: row.days.map((day) => ({
        label: day.label, name: day.name, notes: day.notes,
        items: day.items.map((item) => ({
          exerciseId: item.exerciseId, sets: item.sets, reps: item.reps, loadKg: toKg(item.loadGrams),
          restSeconds: item.restSeconds, method: item.method, tempo: item.tempo, notes: item.notes,
        })),
      })),
      ...overrides,
    };
  }

  async prescribe(organizationId: string, user: AuthenticatedUser, sourceId: string, input: PrescribeWorkoutInput,
    meta: MutationMeta): Promise<WorkoutPlan> {
    const source = await this.findPlan(organizationId, sourceId, user);
    await this.assertMember(organizationId, input.memberId);
    const copy = this.copyInput(source, { startsOn: input.startsOn ?? null, endsOn: input.endsOn ?? null });
    if (copy.startsOn && copy.endsOn && copy.endsOn < copy.startsOn) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'O fim não pode ser antes do início.',
        [{ field: 'endsOn', code: 'invalid_range', message: 'O fim não pode ser antes do início.' }]);
    }
    const plan = await this.prisma.$transaction((tx) => this.createPlan(tx, organizationId, user, copy,
      { memberId: input.memberId, sourcePlanId: source.id }));
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'workout_plan.prescribed', resourceType: 'workout_plan',
      resourceId: plan.id, metadata: { sourcePlanId: source.id, memberId: input.memberId }, ...meta });
    return this.get(organizationId, plan.id, user);
  }

  async saveAsTemplate(organizationId: string, user: AuthenticatedUser, sourceId: string, input: SaveAsTemplateInput,
    meta: MutationMeta): Promise<WorkoutPlan> {
    const source = await this.findPlan(organizationId, sourceId, user);
    const plan = await this.prisma.$transaction((tx) => this.createPlan(tx, organizationId, user,
      this.copyInput(source, { name: input.name ?? source.name, shared: undefined }), { memberId: null, sourcePlanId: source.id }));
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'workout_plan.saved_as_template',
      resourceType: 'workout_plan', resourceId: plan.id, metadata: { sourcePlanId: source.id }, ...meta });
    return this.get(organizationId, plan.id, user);
  }

  async setStatus(organizationId: string, user: AuthenticatedUser, id: string, status: WorkoutPlanStatus,
    meta: MutationMeta): Promise<WorkoutPlan> {
    const current = await this.findEditable(organizationId, id, user);
    await this.prisma.$transaction(async (tx) => {
      await tx.workoutPlan.update({ where: { id }, data: { status, updatedByUserId: user.userId } });
      if (status === 'ACTIVE' && current.memberId) await this.archiveOthers(tx, organizationId, current.memberId, id);
    });
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'workout_plan.status_changed',
      resourceType: 'workout_plan', resourceId: id, metadata: { from: current.status, to: status }, ...meta });
    return this.get(organizationId, id, user);
  }

  async remove(organizationId: string, user: AuthenticatedUser, id: string, meta: MutationMeta): Promise<void> {
    await this.findEditable(organizationId, id, user);
    await this.prisma.workoutPlan.update({ where: { id }, data: { deletedAt: new Date(), status: 'ARCHIVED' } });
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'workout_plan.deleted', resourceType: 'workout_plan',
      resourceId: id, ...meta });
  }

  // --- treino feito --------------------------------------------------------------------------

  private async serializeSessions(rows: Array<Prisma.WorkoutSessionGetPayload<{ include: { sets: true } }>>): Promise<WorkoutSession[]> {
    const names = await this.userNames(rows.map((r) => r.recordedByUserId));
    return rows.map((row) => WorkoutSessionSchema.parse({
      id: row.id, memberId: row.memberId, planId: row.planId, planName: row.planName, dayId: row.dayId, dayLabel: row.dayLabel,
      dayName: row.dayName, performedAt: row.performedAt.toISOString(), perceivedEffort: row.perceivedEffort, notes: row.notes,
      recordedByName: row.recordedByUserId ? names.get(row.recordedByUserId) ?? null : null,
      selfRecorded: row.selfRecorded,
      volumeKg: Math.round(row.sets.reduce((sum, s) => sum + s.reps * (s.loadGrams ?? 0), 0)) / 1000,
      sets: [...row.sets].sort((a, b) => a.exerciseName.localeCompare(b.exerciseName) || a.setNumber - b.setNumber).map((s) => ({
        itemId: s.itemId, exerciseId: s.exerciseId, exerciseName: s.exerciseName, setNumber: s.setNumber, reps: s.reps,
        loadKg: toKg(s.loadGrams),
      })),
      createdAt: row.createdAt.toISOString(),
    }));
  }

  /**
   * Registra o treino feito. Pela equipe (`user`) ou pelo próprio aluno no app (`user` nulo e
   * `selfMemberId`): nesse caso a ficha precisa ser dele, senão responde como inexistente.
   */
  async logSession(organizationId: string, user: AuthenticatedUser | null, input: LogSession, meta: MutationMeta,
    selfMemberId?: string): Promise<WorkoutSession> {
    const plan = await this.findPlan(organizationId, input.planId);
    if (!user && (!selfMemberId || plan.memberId !== selfMemberId || plan.status !== 'ACTIVE')) throw notFound('Ficha de treino');
    if (!plan.memberId) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Modelo de treino não recebe registro; prescreva para um aluno.');
    }
    const day = plan.days.find((d) => d.id === input.dayId);
    if (!day) throw notFound('Dia do treino');
    const items = new Map(day.items.map((item) => [item.id, item]));
    const unknown = input.sets.find((s) => !items.has(s.itemId));
    if (unknown) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Exercício fora deste dia do treino.',
        [{ field: 'sets', code: 'invalid_item', message: 'Alguma série não pertence ao dia escolhido.' }]);
    }
    const performedAt = input.performedAt ? new Date(input.performedAt) : new Date();
    if (performedAt.getTime() > Date.now() + 5 * 60_000) {
      throw new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'O treino não pode ter data no futuro.',
        [{ field: 'performedAt', code: 'future', message: 'Use a data em que o treino foi feito.' }]);
    }
    const session = await this.prisma.workoutSession.create({
      data: {
        organizationId, memberId: plan.memberId, planId: plan.id, dayId: day.id, planName: plan.name, dayLabel: day.label,
        dayName: day.name, performedAt, perceivedEffort: input.perceivedEffort, notes: input.notes, recordedByUserId: user?.userId ?? null,
        selfRecorded: !user,
        sets: {
          create: input.sets.map((set) => {
            const item = items.get(set.itemId)!;
            return { // organizationId vem da chave composta do treino feito
              itemId: item.id, exerciseId: item.exerciseId, exerciseName: item.exercise.name,
              setNumber: set.setNumber, reps: set.reps, loadGrams: toGrams(set.loadKg),
            };
          }),
        },
      },
      include: { sets: true },
    });
    await this.audit.record({ organizationId, actorUserId: user?.userId ?? null, action: 'workout_session.logged', resourceType: 'workout_session',
      resourceId: session.id, metadata: { memberId: plan.memberId, planId: plan.id, day: day.label, sets: input.sets.length, selfRecorded: !user }, ...meta });
    return (await this.serializeSessions([session]))[0]!;
  }

  async listSessions(organizationId: string, memberId: string, limit: number): Promise<WorkoutSessionListResponse> {
    await this.assertMember(organizationId, memberId);
    const rows = await this.prisma.workoutSession.findMany({
      where: { organizationId, memberId }, include: { sets: true }, orderBy: [{ performedAt: 'desc' }, { id: 'desc' }], take: limit,
    });
    return { items: await this.serializeSessions(rows) };
  }

  async removeSession(organizationId: string, user: AuthenticatedUser, id: string, meta: MutationMeta): Promise<void> {
    const session = await this.prisma.workoutSession.findFirst({ where: { organizationId, id }, select: { id: true, memberId: true } });
    if (!session) throw notFound('Registro de treino');
    await this.prisma.workoutSession.delete({ where: { id } });
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'workout_session.deleted', resourceType: 'workout_session',
      resourceId: id, metadata: { memberId: session.memberId }, ...meta });
  }
}
