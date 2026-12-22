import { HttpStatus, Injectable } from '@nestjs/common';
import type { ClassBookingStatus as BookingStatusRow, Prisma } from '@prisma/client';
import {
  BOOKING_PROBLEM_MESSAGES, INSTRUCTOR_PROBLEM_MESSAGES, MEMBER_BOOKING_MESSAGES, MODALITY_CATEGORY_LABELS, bookingProblem, instructorProblem, isLateCancel,
  minutesToTime, occurrencesBetween, scheduleConflicts, timeToMinutes, weekdayOf,
  type AgendaInstructor, type AgendaModality, type AgendaOccurrence, type AgendaResponse, type BookClassInput, type ClassSchedule,
  type CreateClassScheduleInput, type MemberClass, type MemberClassesResponse, type ModalityCategory, type OccurrenceDetail, type OccurrenceOverrideInput, type SaveModalityInput,
  type UpdateClassScheduleInput,
} from '@shapeiro/contracts';
import { ApiException } from '../../common/exceptions/api.exception';
import type { AuthenticatedUser } from '../../common/types/request-context';
import {
  addDays, businessDateOf, businessDateToDateColumn, businessMinutesOf, dateColumnToBusinessDate,
} from '../../common/utils/business-time';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { BusinessRulesService } from '../business-rules/business-rules.service';
import type { MutationMeta } from '../members/members.service';

type Db = Prisma.TransactionClient | PrismaService;
const LIVE = ['PENDING', 'ACTIVE', 'PAST_DUE', 'FROZEN'] as const;
const ACTIVE_BOOKING: BookingStatusRow[] = ['BOOKED', 'ATTENDED'];
const SCHEDULE_INCLUDE = {
  modality: { select: { id: true, name: true, category: true, colorHex: true } },
  instructor: { select: { id: true, fullName: true, displayName: true } },
} as const;
type ScheduleRow = Prisma.ClassScheduleGetPayload<{ include: typeof SCHEDULE_INCLUDE }>;

const userName = (u: { fullName: string; displayName: string | null }) => u.displayName || u.fullName;
const slugify = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'aula';
const bad = (field: string, code: string, message: string) =>
  new ApiException(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', message, [{ field, code, message }]);
const conflict = (field: string, code: string, message: string) =>
  new ApiException(HttpStatus.CONFLICT, 'CONFLICT', message, [{ field, code, message }]);

/**
 * Agenda de aulas (BUSINESS-RULES §18): modalidades, grade semanal com professor habilitado e sem
 * choque de horário, exceções do dia (cancelada/substituto), reservas com vaga e plano, e presença.
 */
@Injectable()
export class ScheduleService {
  constructor(private readonly prisma: PrismaService, private readonly rules: BusinessRulesService, private readonly audit: AuditService) {}

  private async clock(organizationId: string) {
    const org = await this.prisma.organization.findUnique({ where: { id: organizationId }, select: { timezone: true } });
    const tz = org?.timezone ?? 'America/Sao_Paulo';
    const now = new Date();
    return { tz, today: businessDateOf(now, tz), nowMinutes: businessMinutesOf(now, tz) };
  }

  // --- Modalidades -----------------------------------------------------------------------------

  private modality(row: { id: string; name: string; category: string; colorHex: string | null; defaultDurationMinutes: number | null; requiresBooking: boolean; isActive: boolean }): AgendaModality {
    return { id: row.id, name: row.name, category: row.category as ModalityCategory, colorHex: row.colorHex,
      defaultDurationMinutes: row.defaultDurationMinutes, requiresBooking: row.requiresBooking, isActive: row.isActive };
  }

  async listModalities(organizationId: string): Promise<AgendaModality[]> {
    const rows = await this.prisma.modality.findMany({ where: { organizationId, deletedAt: null }, orderBy: [{ isActive: 'desc' }, { sortOrder: 'asc' }, { name: 'asc' }] });
    return rows.map((r) => this.modality(r));
  }

  async createModality(organizationId: string, user: AuthenticatedUser, input: SaveModalityInput & { defaultDurationMinutes: number; requiresBooking: boolean; isActive: boolean }, meta: MutationMeta) {
    await this.assertModalityName(organizationId, input.name);
    const base = slugify(input.name);
    let slug = base;
    for (let i = 2; await this.prisma.modality.findFirst({ where: { organizationId, slug }, select: { id: true } }); i++) slug = `${base}-${i}`;
    const row = await this.prisma.modality.create({ data: {
      organizationId, name: input.name.trim(), slug, category: input.category, colorHex: input.colorHex ?? null,
      defaultDurationMinutes: input.defaultDurationMinutes, requiresBooking: input.requiresBooking, isActive: input.isActive,
    } });
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'modality.created', resourceType: 'modality', resourceId: row.id, ...meta });
    return this.modality(row);
  }

  async updateModality(organizationId: string, user: AuthenticatedUser, id: string, input: Partial<SaveModalityInput>, meta: MutationMeta) {
    const current = await this.prisma.modality.findFirst({ where: { organizationId, id, deletedAt: null } });
    if (!current) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Modalidade não encontrada.');
    if (input.name && input.name.trim().toLowerCase() !== current.name.toLowerCase()) await this.assertModalityName(organizationId, input.name, id);
    if (input.category && input.category !== current.category) {
      // Trocar a categoria pode deixar professor sem a especialidade: confere a grade em uso
      const rules = await this.rules.resolve(organizationId);
      const schedules = await this.prisma.classSchedule.findMany({ where: { organizationId, modalityId: id, deletedAt: null, isActive: true },
        select: { instructor: { select: { status: true, specialties: true, crefNumber: true, fullName: true, displayName: true } } } });
      const blocked = schedules.find((s) => instructorProblem({ active: s.instructor.status === 'ACTIVE', specialties: s.instructor.specialties, crefNumber: s.instructor.crefNumber }, input.category!, rules));
      if (blocked) throw conflict('category', 'instructor_not_qualified',
        `${userName(blocked.instructor)} dá aula desta modalidade e não tem a especialidade ${MODALITY_CATEGORY_LABELS[input.category]}.`);
    }
    const row = await this.prisma.modality.update({ where: { id }, data: {
      ...(input.name ? { name: input.name.trim() } : {}),
      ...(input.category ? { category: input.category } : {}),
      ...('colorHex' in input ? { colorHex: input.colorHex ?? null } : {}),
      ...(input.defaultDurationMinutes !== undefined ? { defaultDurationMinutes: input.defaultDurationMinutes } : {}),
      ...(input.requiresBooking !== undefined ? { requiresBooking: input.requiresBooking } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    } });
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'modality.updated', resourceType: 'modality', resourceId: id, metadata: { fields: Object.keys(input) }, ...meta });
    return this.modality(row);
  }

  private async assertModalityName(organizationId: string, name: string, exceptId?: string) {
    const dup = await this.prisma.modality.findFirst({ where: { organizationId, deletedAt: null, name: { equals: name.trim(), mode: 'insensitive' }, ...(exceptId ? { id: { not: exceptId } } : {}) } });
    if (dup) throw conflict('name', 'duplicate', 'Já existe uma modalidade com esse nome.');
  }

  // --- Equipe ----------------------------------------------------------------------------------

  async instructors(organizationId: string): Promise<AgendaInstructor[]> {
    const rows = await this.prisma.user.findMany({
      where: { organizationId, deletedAt: null, status: 'ACTIVE', NOT: { specialties: { isEmpty: true } } },
      select: { id: true, fullName: true, displayName: true, specialties: true, crefNumber: true }, orderBy: { fullName: 'asc' },
    });
    return rows.map((r) => ({ id: r.id, name: userName(r), specialties: r.specialties, crefNumber: r.crefNumber }));
  }

  private async assertInstructor(db: Db, organizationId: string, userId: string, category: ModalityCategory, field: string) {
    const u = await db.user.findFirst({ where: { organizationId, id: userId, deletedAt: null }, select: { status: true, specialties: true, crefNumber: true, fullName: true, displayName: true } });
    if (!u) throw bad(field, 'invalid_instructor', 'Professor não encontrado.');
    const rules = await this.rules.resolve(organizationId);
    const problem = instructorProblem({ active: u.status === 'ACTIVE', specialties: u.specialties, crefNumber: u.crefNumber }, category, rules);
    if (problem) {
      const msg = problem === 'NO_SPECIALTY' ? `${userName(u)} não tem a especialidade ${MODALITY_CATEGORY_LABELS[category]}.` : INSTRUCTOR_PROBLEM_MESSAGES[problem];
      throw bad(field, problem.toLowerCase(), msg);
    }
  }

  // --- Grade semanal ---------------------------------------------------------------------------

  private schedule(row: ScheduleRow): ClassSchedule {
    return {
      id: row.id,
      modality: { id: row.modality.id, name: row.modality.name, category: row.modality.category as ModalityCategory, colorHex: row.modality.colorHex },
      instructor: { id: row.instructor.id, name: userName(row.instructor) },
      weekday: row.weekday, startTime: minutesToTime(row.startMinute), durationMinutes: row.durationMinutes, capacity: row.capacity,
      room: row.room, validFrom: dateColumnToBusinessDate(row.validFrom), validUntil: row.validUntil ? dateColumnToBusinessDate(row.validUntil) : null,
      isActive: row.isActive,
    };
  }

  async listSchedules(organizationId: string): Promise<ClassSchedule[]> {
    const rows = await this.prisma.classSchedule.findMany({ where: { organizationId, deletedAt: null }, include: SCHEDULE_INCLUDE,
      orderBy: [{ weekday: 'asc' }, { startMinute: 'asc' }] });
    return rows.map((r) => this.schedule(r));
  }

  /** Grade que pode chocar: ativa, não apagada. */
  private async gradeSlots(db: Db, organizationId: string) {
    const rows = await db.classSchedule.findMany({ where: { organizationId, deletedAt: null, isActive: true },
      select: { id: true, weekday: true, startMinute: true, durationMinutes: true, instructorUserId: true, room: true, validFrom: true, validUntil: true,
        modality: { select: { name: true } } } });
    return rows.map((r) => ({ id: r.id, weekday: r.weekday, startTime: minutesToTime(r.startMinute), durationMinutes: r.durationMinutes,
      instructorUserId: r.instructorUserId, room: r.room, validFrom: dateColumnToBusinessDate(r.validFrom),
      validUntil: r.validUntil ? dateColumnToBusinessDate(r.validUntil) : null, label: `${r.modality.name} ${minutesToTime(r.startMinute)}` }));
  }

  private assertNoConflict(slot: Parameters<typeof scheduleConflicts>[0], grade: Awaited<ReturnType<ScheduleService['gradeSlots']>>) {
    const [first] = scheduleConflicts(slot, grade);
    if (!first) return;
    const other = grade.find((g) => g.id === first.scheduleId);
    throw first.kind === 'INSTRUCTOR'
      ? conflict('startTime', 'instructor_busy', `O professor já tem ${other?.label ?? 'outra aula'} nesse horário.`)
      : conflict('room', 'room_busy', `A sala já está ocupada por ${other?.label ?? 'outra aula'} nesse horário.`);
  }

  async createSchedules(organizationId: string, user: AuthenticatedUser, input: CreateClassScheduleInput, meta: MutationMeta): Promise<ClassSchedule[]> {
    const { today } = await this.clock(organizationId);
    const validFrom = input.validFrom ?? today;
    const rows = await this.prisma.$transaction(async (tx) => {
      // Serializa mudanças de grade da academia (evita dois cadastros simultâneos no mesmo horário)
      await tx.$queryRaw`SELECT id FROM organizations WHERE id = ${organizationId} FOR UPDATE`;
      const modality = await tx.modality.findFirst({ where: { organizationId, id: input.modalityId, deletedAt: null } });
      if (!modality || !modality.isActive) throw bad('modalityId', 'invalid_modality', 'Modalidade não encontrada ou desativada.');
      await this.assertInstructor(tx, organizationId, input.instructorUserId, modality.category as ModalityCategory, 'instructorUserId');
      const grade = await this.gradeSlots(tx, organizationId);
      const created: ScheduleRow[] = [];
      for (const weekday of input.weekdays) {
        const slot = { weekday, startTime: input.startTime, durationMinutes: input.durationMinutes, instructorUserId: input.instructorUserId,
          room: input.room ?? null, validFrom, validUntil: input.validUntil ?? null };
        this.assertNoConflict(slot, grade);
        const row = await tx.classSchedule.create({ data: {
          organizationId, modalityId: modality.id, instructorUserId: input.instructorUserId, weekday, startMinute: timeToMinutes(input.startTime),
          durationMinutes: input.durationMinutes, capacity: input.capacity, room: input.room?.trim() || null,
          validFrom: businessDateToDateColumn(validFrom), validUntil: input.validUntil ? businessDateToDateColumn(input.validUntil) : null,
          createdByUserId: user.userId,
        }, include: SCHEDULE_INCLUDE });
        grade.push({ ...slot, id: row.id, label: `${modality.name} ${input.startTime}` });
        created.push(row);
      }
      return created;
    });
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'class_schedule.created', resourceType: 'class_schedule',
      resourceId: rows[0]?.id, metadata: { ids: rows.map((r) => r.id), weekdays: input.weekdays, startTime: input.startTime }, ...meta });
    return rows.map((r) => this.schedule(r));
  }

  async updateSchedule(organizationId: string, user: AuthenticatedUser, id: string, input: UpdateClassScheduleInput, meta: MutationMeta): Promise<ClassSchedule> {
    const row = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM organizations WHERE id = ${organizationId} FOR UPDATE`;
      const current = await tx.classSchedule.findFirst({ where: { organizationId, id, deletedAt: null }, include: { modality: true } });
      if (!current) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Aula não encontrada.');
      const modality = input.modalityId && input.modalityId !== current.modalityId
        ? await tx.modality.findFirst({ where: { organizationId, id: input.modalityId, deletedAt: null, isActive: true } }) : current.modality;
      if (!modality) throw bad('modalityId', 'invalid_modality', 'Modalidade não encontrada ou desativada.');
      const instructorUserId = input.instructorUserId ?? current.instructorUserId;
      if (input.instructorUserId || input.modalityId) await this.assertInstructor(tx, organizationId, instructorUserId, modality.category as ModalityCategory, 'instructorUserId');
      const next = {
        id, weekday: input.weekday ?? current.weekday, startTime: input.startTime ?? minutesToTime(current.startMinute),
        durationMinutes: input.durationMinutes ?? current.durationMinutes, instructorUserId,
        room: input.room !== undefined ? input.room : current.room,
        validFrom: input.validFrom ?? dateColumnToBusinessDate(current.validFrom),
        validUntil: input.validUntil !== undefined ? input.validUntil : current.validUntil ? dateColumnToBusinessDate(current.validUntil) : null,
      };
      if (next.validUntil && next.validUntil < next.validFrom) throw bad('validUntil', 'invalid_period', 'O fim vem depois do início.');
      if (input.isActive !== false) this.assertNoConflict(next, await this.gradeSlots(tx, organizationId));
      if (input.capacity != null) {
        // Diminuir vagas não pode expulsar quem já reservou
        const { today } = await this.clock(organizationId);
        const crowded = await tx.classBooking.groupBy({ by: ['classDate'], where: { organizationId, scheduleId: id, status: 'BOOKED',
          classDate: { gte: businessDateToDateColumn(today) } }, _count: { _all: true } });
        const worst = Math.max(0, ...crowded.map((c) => c._count._all));
        if (worst > input.capacity) throw conflict('capacity', 'capacity_below_bookings', `Já há ${worst} alunos reservados numa data futura; aumente as vagas ou cancele reservas antes.`);
      }
      return tx.classSchedule.update({ where: { id }, data: {
        modalityId: modality.id, instructorUserId, weekday: next.weekday, startMinute: timeToMinutes(next.startTime), durationMinutes: next.durationMinutes,
        ...(input.capacity !== undefined ? { capacity: input.capacity } : {}),
        room: next.room?.trim() || null, validFrom: businessDateToDateColumn(next.validFrom),
        validUntil: next.validUntil ? businessDateToDateColumn(next.validUntil) : null,
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      }, include: SCHEDULE_INCLUDE });
    });
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'class_schedule.updated', resourceType: 'class_schedule', resourceId: id,
      metadata: { fields: Object.keys(input) }, ...meta });
    return this.schedule(row);
  }

  /** Tira a aula da grade. Reservas futuras são canceladas (não contam como em cima da hora). */
  async removeSchedule(organizationId: string, user: AuthenticatedUser, id: string, meta: MutationMeta): Promise<{ canceledBookings: number }> {
    const { today } = await this.clock(organizationId);
    const canceled = await this.prisma.$transaction(async (tx) => {
      const current = await tx.classSchedule.findFirst({ where: { organizationId, id, deletedAt: null } });
      if (!current) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Aula não encontrada.');
      const res = await tx.classBooking.updateMany({ where: { organizationId, scheduleId: id, status: 'BOOKED', classDate: { gte: businessDateToDateColumn(today) } },
        data: { status: 'CANCELED', canceledAt: new Date(), canceledByUserId: user.userId } });
      await tx.classSchedule.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } });
      return res.count;
    });
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'class_schedule.removed', resourceType: 'class_schedule', resourceId: id,
      metadata: { canceledBookings: canceled }, ...meta });
    return { canceledBookings: canceled };
  }

  // --- Calendário ------------------------------------------------------------------------------

  async agenda(organizationId: string, from: string, to: string): Promise<AgendaResponse> {
    const { today } = await this.clock(organizationId);
    return { from, to, today, occurrences: await this.occurrences(organizationId, from, to) };
  }

  private async occurrences(organizationId: string, from: string, to: string, onlySchedule?: string): Promise<AgendaOccurrence[]> {
    const fromCol = businessDateToDateColumn(from); const toCol = businessDateToDateColumn(to);
    const rows = await this.prisma.classSchedule.findMany({
      where: { organizationId, deletedAt: null, isActive: true, validFrom: { lte: toCol }, OR: [{ validUntil: null }, { validUntil: { gte: fromCol } }],
        ...(onlySchedule ? { id: onlySchedule } : {}) },
      include: SCHEDULE_INCLUDE,
    });
    const ids = rows.map((r) => r.id);
    const [overrides, counts] = await Promise.all([
      this.prisma.classOccurrence.findMany({ where: { organizationId, scheduleId: { in: ids }, classDate: { gte: fromCol, lte: toCol } },
        include: { substitute: { select: { id: true, fullName: true, displayName: true } } } }),
      this.prisma.classBooking.groupBy({ by: ['scheduleId', 'classDate', 'status'], where: { organizationId, scheduleId: { in: ids }, classDate: { gte: fromCol, lte: toCol },
        status: { in: ACTIVE_BOOKING } }, _count: { _all: true } }),
    ]);
    const key = (id: string, d: Date | string) => `${id}|${typeof d === 'string' ? d : dateColumnToBusinessDate(d)}`;
    const ov = new Map(overrides.map((o) => [key(o.scheduleId, o.classDate), o]));
    const booked = new Map<string, number>(); const attended = new Map<string, number>();
    for (const c of counts) {
      const k = key(c.scheduleId, c.classDate);
      booked.set(k, (booked.get(k) ?? 0) + c._count._all);
      if (c.status === 'ATTENDED') attended.set(k, (attended.get(k) ?? 0) + c._count._all);
    }
    const grade = rows.map((r) => ({ ...r, id: r.id, weekday: r.weekday, validFrom: dateColumnToBusinessDate(r.validFrom),
      validUntil: r.validUntil ? dateColumnToBusinessDate(r.validUntil) : null }));
    return occurrencesBetween(grade, from, to).map(({ schedule: s, date }) => {
      const k = key(s.id, date); const o = ov.get(k);
      const sub = o?.substitute;
      return {
        scheduleId: s.id, date, startTime: minutesToTime(s.startMinute), endTime: minutesToTime(s.startMinute + s.durationMinutes),
        modality: { id: s.modality.id, name: s.modality.name, category: s.modality.category as ModalityCategory, colorHex: s.modality.colorHex },
        instructor: sub ? { id: sub.id, name: userName(sub) } : { id: s.instructor.id, name: userName(s.instructor) },
        substitute: Boolean(sub), room: s.room, capacity: s.capacity, booked: booked.get(k) ?? 0, attended: attended.get(k) ?? 0,
        canceled: o?.canceled ?? false, cancelReason: o?.canceled ? o.reason : null,
      };
    }).sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime) || a.modality.name.localeCompare(b.modality.name));
  }

  async occurrence(organizationId: string, scheduleId: string, date: string): Promise<OccurrenceDetail> {
    const [occ] = await this.occurrences(organizationId, date, date, scheduleId);
    if (!occ) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Não há esta aula nesta data.');
    const bookings = await this.prisma.classBooking.findMany({
      where: { organizationId, scheduleId, classDate: businessDateToDateColumn(date) },
      include: { member: { select: { id: true, fullName: true, socialName: true } } }, orderBy: { createdAt: 'asc' },
    });
    const rank: Record<string, number> = { ATTENDED: 0, BOOKED: 0, NO_SHOW: 1, CANCELED: 2 };
    return { ...occ, bookings: bookings.sort((a, b) => rank[a.status]! - rank[b.status]!).map((b) => ({
      id: b.id, member: { id: b.member.id, name: b.member.socialName || b.member.fullName }, status: b.status, lateCancel: b.lateCancel,
      createdAt: b.createdAt.toISOString(),
    })) };
  }

  /** Planos em vigor do aluno e as modalidades que cobrem (vazio = plano livre). */
  private async memberCoverage(db: Db, organizationId: string, memberId: string) {
    const subs = await db.subscription.findMany({ where: { organizationId, memberId, deletedAt: null, status: { in: [...LIVE] },
      OR: [{ currentPeriodEnd: null }, { currentPeriodEnd: { gte: new Date() } }] }, select: { plan: { select: { planModalities: { select: { modalityId: true } } } } } });
    const lists = subs.map((x) => x.plan.planModalities.map((m) => m.modalityId));
    return { hasLivePlan: subs.length > 0, planModalityIds: lists.some((l) => l.length === 0) ? [] : [...new Set(lists.flat())] };
  }

  /** Aulas de hoje até onde a reserva está aberta, com a situação deste aluno em cada uma (app do aluno). */
  async memberClasses(organizationId: string, memberId: string): Promise<MemberClassesResponse> {
    const { today, nowMinutes } = await this.clock(organizationId);
    const rules = await this.rules.resolve(organizationId);
    const until = addDays(today, Math.min(rules.classBookingWindowDays, 41));
    const [occurrences, member, coverage, mine, modalities] = await Promise.all([
      this.occurrences(organizationId, today, until),
      this.prisma.member.findFirst({ where: { organizationId, id: memberId }, select: { status: true } }),
      this.memberCoverage(this.prisma, organizationId, memberId),
      this.prisma.classBooking.findMany({
        where: { organizationId, memberId, status: { not: 'CANCELED' }, classDate: { gte: businessDateToDateColumn(today), lte: businessDateToDateColumn(until) } },
        select: { id: true, status: true, scheduleId: true, classDate: true, schedule: { select: { startMinute: true, durationMinutes: true } } },
      }),
      this.prisma.modality.findMany({ where: { organizationId }, select: { id: true, requiresBooking: true } }),
    ]);
    const needsBooking = new Map(modalities.map((m) => [m.id, m.requiresBooking]));
    const bookings = mine.map((b) => ({ ...b, date: dateColumnToBusinessDate(b.classDate) }));
    const classes = occurrences.map((o): MemberClass => {
      const start = timeToMinutes(o.startTime);
      const end = start + ((timeToMinutes(o.endTime) - start + 1440) % 1440);
      const booking = bookings.find((b) => b.scheduleId === o.scheduleId && b.date === o.date);
      const started = o.date === today && nowMinutes >= start;
      return {
        scheduleId: o.scheduleId, date: o.date, startTime: o.startTime, endTime: o.endTime, modality: o.modality, substitute: o.substitute,
        room: o.room, capacity: o.capacity, canceled: o.canceled, cancelReason: o.cancelReason, instructorName: o.instructor.name,
        spotsLeft: o.capacity === null ? null : Math.max(0, o.capacity - o.booked),
        requiresBooking: needsBooking.get(o.modality.id) ?? true,
        booking: booking ? { id: booking.id, status: booking.status } : null,
        problem: bookingProblem({
          today, nowMinutes, classDate: o.date, startTime: o.startTime, durationMinutes: 0, // o aluno só reserva até a aula começar
          capacity: o.capacity, taken: o.booked, occurrenceCanceled: o.canceled, memberBlocked: member?.status === 'BLOCKED', ...coverage,
          modalityId: o.modality.id, alreadyBooked: Boolean(booking && ACTIVE_BOOKING.includes(booking.status)),
          clashes: bookings.some((b) => b.date === o.date && b.scheduleId !== o.scheduleId && ACTIVE_BOOKING.includes(b.status)
            && b.schedule.startMinute < end && start < b.schedule.startMinute + b.schedule.durationMinutes),
        }, rules),
        canCancel: booking?.status === 'BOOKED' && !started,
        lateCancel: isLateCancel(o.date, o.startTime, today, nowMinutes, rules),
      };
    });
    return { today, until, lateCancelMinutes: rules.classLateCancelMinutes, classes };
  }

  /** Exceção do dia: cancelar a aula (cancela as reservas) ou pôr um substituto habilitado. */
  async overrideOccurrence(organizationId: string, user: AuthenticatedUser, input: OccurrenceOverrideInput, meta: MutationMeta): Promise<OccurrenceDetail> {
    const { today } = await this.clock(organizationId);
    if (input.classDate < today) throw bad('classDate', 'past', 'Esta aula já passou.');
    const [occ] = await this.occurrences(organizationId, input.classDate, input.classDate, input.scheduleId);
    if (!occ) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Não há esta aula nesta data.');
    const dateCol = businessDateToDateColumn(input.classDate);
    await this.prisma.$transaction(async (tx) => {
      if (input.substituteInstructorUserId) {
        await this.assertInstructor(tx, organizationId, input.substituteInstructorUserId, occ.modality.category, 'substituteInstructorUserId');
        const schedule = await tx.classSchedule.findUniqueOrThrow({ where: { id: input.scheduleId } });
        // O substituto não pode estar dando outra aula no mesmo horário
        const busy = (await this.occurrences(organizationId, input.classDate, input.classDate)).find((o) => o.scheduleId !== input.scheduleId && !o.canceled
          && o.instructor.id === input.substituteInstructorUserId
          && timeToMinutes(o.startTime) < schedule.startMinute + schedule.durationMinutes && schedule.startMinute < timeToMinutes(o.endTime));
        if (busy) throw conflict('substituteInstructorUserId', 'instructor_busy', `O substituto já dá ${busy.modality.name} às ${busy.startTime}.`);
      }
      const data = { canceled: input.canceled, reason: input.reason?.trim() || null, substituteInstructorUserId: input.canceled ? null : input.substituteInstructorUserId ?? null, updatedByUserId: user.userId };
      await tx.classOccurrence.upsert({
        where: { organizationId_scheduleId_classDate: { organizationId, scheduleId: input.scheduleId, classDate: dateCol } },
        create: { organizationId, scheduleId: input.scheduleId, classDate: dateCol, ...data }, update: data,
      });
      if (input.canceled) {
        await tx.classBooking.updateMany({ where: { organizationId, scheduleId: input.scheduleId, classDate: dateCol, status: 'BOOKED' },
          data: { status: 'CANCELED', canceledAt: new Date(), canceledByUserId: user.userId } });
      }
    });
    await this.audit.record({ organizationId, actorUserId: user.userId, action: input.canceled ? 'class_occurrence.canceled' : 'class_occurrence.updated',
      resourceType: 'class_schedule', resourceId: input.scheduleId, metadata: { classDate: input.classDate, reason: input.reason ?? null,
        substitute: input.substituteInstructorUserId ?? null }, ...meta });
    return this.occurrence(organizationId, input.scheduleId, input.classDate);
  }

  // --- Reservas e presença ---------------------------------------------------------------------

  /** `user` nulo = o próprio aluno, pelo app: só até a aula começar e só em modalidade com reserva. */
  async book(organizationId: string, user: AuthenticatedUser | null, input: BookClassInput, meta: MutationMeta): Promise<OccurrenceDetail> {
    const { today, nowMinutes } = await this.clock(organizationId);
    const rules = await this.rules.resolve(organizationId);
    const dateCol = businessDateToDateColumn(input.classDate);
    await this.prisma.$transaction(async (tx) => {
      // Uma reserva por vez em cada aula: a contagem de vagas não estoura com cliques simultâneos
      await tx.$queryRaw`SELECT id FROM class_schedules WHERE organization_id = ${organizationId} AND id = ${input.scheduleId} FOR UPDATE`;
      const s = await tx.classSchedule.findFirst({ where: { organizationId, id: input.scheduleId, deletedAt: null, isActive: true }, include: { modality: { select: { requiresBooking: true } } } });
      if (!s) throw bad('scheduleId', 'invalid_class', 'Aula não encontrada.');
      if (!user && !s.modality.requiresBooking) throw conflict('scheduleId', 'no_booking_needed', 'Esta aula não precisa de reserva. É só chegar.');
      const validFrom = dateColumnToBusinessDate(s.validFrom); const validUntil = s.validUntil ? dateColumnToBusinessDate(s.validUntil) : null;
      if (weekdayOf(input.classDate) !== s.weekday || input.classDate < validFrom || (validUntil && input.classDate > validUntil)) {
        throw bad('classDate', 'no_class_on_date', 'Não há esta aula nesta data.');
      }
      const member = await tx.member.findFirst({ where: { organizationId, id: input.memberId, deletedAt: null }, select: { id: true, status: true } });
      if (!member) throw bad('memberId', 'invalid_member', 'Aluno não encontrado.');
      const [override, taken, mine, coverage, sameDay] = await Promise.all([
        tx.classOccurrence.findUnique({ where: { organizationId_scheduleId_classDate: { organizationId, scheduleId: s.id, classDate: dateCol } } }),
        tx.classBooking.count({ where: { organizationId, scheduleId: s.id, classDate: dateCol, status: { in: ACTIVE_BOOKING } } }),
        tx.classBooking.findUnique({ where: { organizationId_scheduleId_classDate_memberId: { organizationId, scheduleId: s.id, classDate: dateCol, memberId: member.id } } }),
        this.memberCoverage(tx, organizationId, member.id),
        tx.classBooking.findMany({ where: { organizationId, memberId: member.id, classDate: dateCol, status: { in: ACTIVE_BOOKING }, scheduleId: { not: s.id } },
          select: { schedule: { select: { startMinute: true, durationMinutes: true } } } }),
      ]);
      const problem = bookingProblem({
        today, nowMinutes, classDate: input.classDate, startTime: minutesToTime(s.startMinute), durationMinutes: user ? s.durationMinutes : 0,
        capacity: s.capacity, taken, occurrenceCanceled: override?.canceled ?? false, memberBlocked: member.status === 'BLOCKED',
        ...coverage, modalityId: s.modalityId,
        alreadyBooked: Boolean(mine && ACTIVE_BOOKING.includes(mine.status)),
        clashes: sameDay.some((b) => b.schedule.startMinute < s.startMinute + s.durationMinutes && s.startMinute < b.schedule.startMinute + b.schedule.durationMinutes),
      }, rules);
      if (problem) throw conflict(problem === 'NO_PLAN' || problem === 'PLAN_EXCLUDES_MODALITY' || problem === 'MEMBER_BLOCKED' || problem === 'ALREADY_BOOKED' || problem === 'TIME_CLASH' ? 'memberId' : 'classDate',
        problem.toLowerCase(), (user ? BOOKING_PROBLEM_MESSAGES : MEMBER_BOOKING_MESSAGES)[problem]);
      const data = { status: 'BOOKED' as const, lateCancel: false, canceledAt: null, canceledByUserId: null, attendanceByUserId: null, createdByUserId: user?.userId ?? null };
      if (mine) await tx.classBooking.update({ where: { id: mine.id }, data });
      else await tx.classBooking.create({ data: { organizationId, scheduleId: s.id, memberId: member.id, classDate: dateCol, ...data } });
    });
    await this.audit.record({ organizationId, actorUserId: user?.userId ?? null, action: 'class_booking.created', resourceType: 'member', resourceId: input.memberId,
      metadata: { scheduleId: input.scheduleId, classDate: input.classDate, selfBooked: !user }, ...meta });
    return this.occurrence(organizationId, input.scheduleId, input.classDate);
  }

  private async bookingRow(organizationId: string, id: string) {
    const b = await this.prisma.classBooking.findFirst({ where: { organizationId, id }, include: { schedule: true } });
    if (!b) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Reserva não encontrada.');
    return b;
  }

  /** Cancela a reserva até a aula começar; com menos antecedência que a regra, fica marcada como em cima da hora. */
  /** `user` nulo = o próprio aluno (`selfMemberId`): a reserva de outra pessoa é como se não existisse. */
  async cancelBooking(organizationId: string, user: AuthenticatedUser | null, id: string, meta: MutationMeta, selfMemberId?: string): Promise<OccurrenceDetail> {
    const { today, nowMinutes } = await this.clock(organizationId);
    const rules = await this.rules.resolve(organizationId);
    const b = await this.bookingRow(organizationId, id);
    if (!user && (!selfMemberId || b.memberId !== selfMemberId)) throw new ApiException(HttpStatus.NOT_FOUND, 'NOT_FOUND', 'Reserva não encontrada.');
    const date = dateColumnToBusinessDate(b.classDate);
    const start = minutesToTime(b.schedule.startMinute);
    if (b.status !== 'BOOKED') throw conflict('status', 'not_booked', 'Só dá para cancelar uma reserva ativa.');
    if (date < today || (date === today && nowMinutes >= b.schedule.startMinute)) {
      throw conflict('classDate', 'class_started', user ? 'A aula já começou: marque presença ou falta.' : 'A aula já começou. Fale com a recepção.');
    }
    const late = isLateCancel(date, start, today, nowMinutes, rules);
    await this.prisma.classBooking.update({ where: { id }, data: { status: 'CANCELED', lateCancel: late, canceledAt: new Date(), canceledByUserId: user?.userId ?? null } });
    await this.audit.record({ organizationId, actorUserId: user?.userId ?? null, action: 'class_booking.canceled', resourceType: 'member', resourceId: b.memberId,
      metadata: { scheduleId: b.scheduleId, classDate: date, lateCancel: late, selfCanceled: !user }, ...meta });
    return this.occurrence(organizationId, b.scheduleId, date);
  }

  /** Presença ou falta, a partir do início da aula. Professor da aula marca; quem gerencia a agenda também. */
  async attendance(organizationId: string, user: AuthenticatedUser, id: string, status: 'BOOKED' | 'ATTENDED' | 'NO_SHOW', canManage: boolean, meta: MutationMeta) {
    const { today, nowMinutes } = await this.clock(organizationId);
    const b = await this.bookingRow(organizationId, id);
    const date = dateColumnToBusinessDate(b.classDate);
    if (!canManage) {
      const [occ] = await this.occurrences(organizationId, date, date, b.scheduleId);
      if (occ?.instructor.id !== user.userId) throw new ApiException(HttpStatus.FORBIDDEN, 'PERMISSION_DENIED', 'Só o professor da aula marca a presença.');
    }
    if (b.status === 'CANCELED') throw conflict('status', 'canceled', 'Reserva cancelada.');
    if (date > today || (date === today && nowMinutes < b.schedule.startMinute)) throw conflict('classDate', 'not_started', 'A presença é marcada a partir do início da aula.');
    await this.prisma.classBooking.update({ where: { id }, data: { status, attendanceByUserId: user.userId } });
    await this.audit.record({ organizationId, actorUserId: user.userId, action: 'class_booking.attendance', resourceType: 'member', resourceId: b.memberId,
      metadata: { scheduleId: b.scheduleId, classDate: date, status }, ...meta });
    return this.occurrence(organizationId, b.scheduleId, date);
  }
}
