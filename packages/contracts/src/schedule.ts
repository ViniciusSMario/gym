/**
 * Agenda de aulas: modalidades, grade semanal, reservas e presença. Os esquemas descrevem a API;
 * as funções puras guardam as regras (quem pode dar a aula, choque de horário, quando a reserva
 * vale), testadas aqui e usadas pela API e pela tela.
 */
import { z } from 'zod';
import type { BusinessRuleValues } from './business-rules';
import { EntityIdSchema, HexColorSchema, IsoDateSchema, IsoDateTimeSchema } from './common';
import { daysBetween } from './finance';
import { ModalityCategorySchema, type ModalityCategory } from './plans';

const TimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Horário no formato 07:30.');
const name = z.string().trim().min(2).max(80);

// --- Modalidades ---------------------------------------------------------------------------

export const AgendaModalitySchema = z.object({
  id: EntityIdSchema,
  name: z.string(),
  category: ModalityCategorySchema,
  colorHex: z.string().nullable(),
  defaultDurationMinutes: z.number().int().nullable(),
  requiresBooking: z.boolean(),
  isActive: z.boolean(),
});
export type AgendaModality = z.infer<typeof AgendaModalitySchema>;

export const SaveModalitySchema = z.object({
  name,
  category: ModalityCategorySchema,
  colorHex: HexColorSchema.nullable().optional(),
  defaultDurationMinutes: z.number().int().min(15).max(240).default(60),
  requiresBooking: z.boolean().default(true),
  isActive: z.boolean().default(true),
}).strict();
export type SaveModalityInput = z.input<typeof SaveModalitySchema>;
export const PatchModalitySchema = SaveModalitySchema.partial().strict();

// --- Equipe ---------------------------------------------------------------------------------

export const AgendaInstructorSchema = z.object({
  id: EntityIdSchema,
  name: z.string(),
  specialties: z.array(ModalityCategorySchema),
  crefNumber: z.string().nullable(),
});
export type AgendaInstructor = z.infer<typeof AgendaInstructorSchema>;

// --- Grade semanal --------------------------------------------------------------------------

/** 0 = domingo … 6 = sábado (igual ao Date#getUTCDay). */
export const WeekdaySchema = z.number().int().min(0).max(6);

export const ClassScheduleSchema = z.object({
  id: EntityIdSchema,
  modality: AgendaModalitySchema.pick({ id: true, name: true, category: true, colorHex: true }),
  instructor: z.object({ id: EntityIdSchema, name: z.string() }),
  weekday: WeekdaySchema,
  startTime: TimeSchema,
  durationMinutes: z.number().int(),
  capacity: z.number().int().nullable(),
  room: z.string().nullable(),
  validFrom: IsoDateSchema,
  validUntil: IsoDateSchema.nullable(),
  isActive: z.boolean(),
});
export type ClassSchedule = z.infer<typeof ClassScheduleSchema>;

const scheduleFields = {
  modalityId: EntityIdSchema,
  instructorUserId: EntityIdSchema,
  startTime: TimeSchema,
  durationMinutes: z.number().int().min(15).max(240),
  /** null = sem limite de vagas. */
  capacity: z.number().int().min(1).max(200).nullable(),
  room: z.string().trim().max(60).nullable().optional(),
  validFrom: IsoDateSchema.optional(),
  validUntil: IsoDateSchema.nullable().optional(),
};
/** Cria uma aula por dia da semana escolhido (seg, qua e sex = 3 aulas na grade). */
export const CreateClassScheduleSchema = z.object({ ...scheduleFields, weekdays: z.array(WeekdaySchema).min(1).max(7) }).strict()
  .refine((v) => new Set(v.weekdays).size === v.weekdays.length, { message: 'Dia repetido.', path: ['weekdays'] })
  .refine((v) => !v.validUntil || !v.validFrom || v.validUntil >= v.validFrom, { message: 'O fim vem depois do início.', path: ['validUntil'] });
export type CreateClassScheduleInput = z.input<typeof CreateClassScheduleSchema>;
export const UpdateClassScheduleSchema = z.object({ ...scheduleFields, weekday: WeekdaySchema, isActive: z.boolean() }).partial().strict();
export type UpdateClassScheduleInput = z.input<typeof UpdateClassScheduleSchema>;

// --- Calendário e reservas ------------------------------------------------------------------

export const AgendaQuerySchema = z.object({ from: IsoDateSchema, to: IsoDateSchema })
  .refine((v) => v.to >= v.from && daysBetween(v.from, v.to) <= 41, { message: 'Período de até 6 semanas.', path: ['to'] });

export const ClassBookingStatusSchema = z.enum(['BOOKED', 'CANCELED', 'ATTENDED', 'NO_SHOW']);
export type ClassBookingStatus = z.infer<typeof ClassBookingStatusSchema>;

export const AgendaOccurrenceSchema = z.object({
  scheduleId: EntityIdSchema,
  date: IsoDateSchema,
  startTime: TimeSchema,
  endTime: TimeSchema,
  modality: ClassScheduleSchema.shape.modality,
  /** Quem dá a aula nesse dia (o substituto, se houver). */
  instructor: z.object({ id: EntityIdSchema, name: z.string() }),
  substitute: z.boolean(),
  room: z.string().nullable(),
  capacity: z.number().int().nullable(),
  booked: z.number().int(),
  attended: z.number().int(),
  canceled: z.boolean(),
  cancelReason: z.string().nullable(),
});
export type AgendaOccurrence = z.infer<typeof AgendaOccurrenceSchema>;

export const AgendaResponseSchema = z.object({
  from: IsoDateSchema,
  to: IsoDateSchema,
  today: IsoDateSchema,
  occurrences: z.array(AgendaOccurrenceSchema),
});
export type AgendaResponse = z.infer<typeof AgendaResponseSchema>;

export const ClassBookingSchema = z.object({
  id: EntityIdSchema,
  member: z.object({ id: EntityIdSchema, name: z.string() }),
  status: ClassBookingStatusSchema,
  lateCancel: z.boolean(),
  createdAt: IsoDateTimeSchema,
});
export type ClassBooking = z.infer<typeof ClassBookingSchema>;

export const OccurrenceDetailSchema = AgendaOccurrenceSchema.extend({ bookings: z.array(ClassBookingSchema) });
export type OccurrenceDetail = z.infer<typeof OccurrenceDetailSchema>;

export const OccurrenceQuerySchema = z.object({ scheduleId: EntityIdSchema, date: IsoDateSchema });
export const BookClassSchema = z.object({ scheduleId: EntityIdSchema, classDate: IsoDateSchema, memberId: EntityIdSchema }).strict();
export type BookClassInput = z.infer<typeof BookClassSchema>;
export const AttendanceSchema = z.object({ status: z.enum(['BOOKED', 'ATTENDED', 'NO_SHOW']) }).strict();
export const OccurrenceOverrideSchema = z.object({
  scheduleId: EntityIdSchema,
  classDate: IsoDateSchema,
  canceled: z.boolean(),
  reason: z.string().trim().max(200).nullable().optional(),
  substituteInstructorUserId: EntityIdSchema.nullable().optional(),
}).strict().refine((v) => !v.canceled || Boolean(v.reason?.trim()), { message: 'Diga o motivo do cancelamento.', path: ['reason'] });
export type OccurrenceOverrideInput = z.input<typeof OccurrenceOverrideSchema>;

// --- Regras puras ---------------------------------------------------------------------------

export function timeToMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number) as [number, number];
  return h * 60 + m;
}
export function minutesToTime(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
export function weekdayOf(date: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Categorias de educação física: quem dá essas aulas precisa de CREF (Lei 9.696/98), se a regra estiver ligada. */
export const CREF_REQUIRED_CATEGORIES: readonly ModalityCategory[] = ['STRENGTH', 'POWERLIFTING', 'CROSSFIT', 'FUNCTIONAL', 'STUDIO', 'AQUATICS', 'PERSONAL'];

export type InstructorProblem = 'INACTIVE' | 'NO_SPECIALTY' | 'NO_CREF';
/** Pode dar esta aula? Precisa estar ativo, ter a especialidade e, nas aulas de educação física, o CREF. */
export function instructorProblem(
  instructor: { active: boolean; specialties: readonly ModalityCategory[]; crefNumber: string | null },
  category: ModalityCategory,
  rules: Pick<BusinessRuleValues, 'classInstructorRequiresCref'>,
): InstructorProblem | null {
  if (!instructor.active) return 'INACTIVE';
  if (category !== 'CUSTOM' && !instructor.specialties.includes(category)) return 'NO_SPECIALTY';
  if (rules.classInstructorRequiresCref && CREF_REQUIRED_CATEGORIES.includes(category) && !instructor.crefNumber) return 'NO_CREF';
  return null;
}

export interface ScheduleSlot {
  id?: string;
  weekday: number;
  startTime: string;
  durationMinutes: number;
  instructorUserId: string;
  room: string | null;
  validFrom: string;
  validUntil: string | null;
}
export interface ScheduleConflict { kind: 'INSTRUCTOR' | 'ROOM'; scheduleId: string | undefined }

/** Choques com a grade: o mesmo professor ou a mesma sala em duas aulas ao mesmo tempo, no mesmo dia da semana. */
export function scheduleConflicts(candidate: ScheduleSlot, existing: readonly ScheduleSlot[]): ScheduleConflict[] {
  const start = timeToMinutes(candidate.startTime);
  const end = start + candidate.durationMinutes;
  const room = candidate.room?.trim().toLowerCase() || null;
  const out: ScheduleConflict[] = [];
  for (const other of existing) {
    if (other.id && other.id === candidate.id) continue;
    if (other.weekday !== candidate.weekday) continue;
    const oStart = timeToMinutes(other.startTime);
    if (!(start < oStart + other.durationMinutes && oStart < end)) continue;
    const periodsMeet = (!other.validUntil || other.validUntil >= candidate.validFrom) && (!candidate.validUntil || candidate.validUntil >= other.validFrom);
    if (!periodsMeet) continue;
    if (other.instructorUserId === candidate.instructorUserId) out.push({ kind: 'INSTRUCTOR', scheduleId: other.id });
    else if (room && other.room?.trim().toLowerCase() === room) out.push({ kind: 'ROOM', scheduleId: other.id });
  }
  return out;
}

/** Datas em que cada aula da grade acontece entre `from` e `to` (inclusive). */
export function occurrencesBetween<T extends { id: string; weekday: number; validFrom: string; validUntil: string | null }>(
  schedules: readonly T[], from: string, to: string,
): Array<{ schedule: T; date: string }> {
  const out: Array<{ schedule: T; date: string }> = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const wd = weekdayOf(date);
    for (const s of schedules) {
      if (s.weekday === wd && date >= s.validFrom && (!s.validUntil || date <= s.validUntil)) out.push({ schedule: s, date });
    }
  }
  return out;
}

export type BookingProblem =
  | 'CLASS_CANCELED' | 'CLASS_OVER' | 'TOO_EARLY' | 'FULL' | 'MEMBER_BLOCKED' | 'NO_PLAN' | 'PLAN_EXCLUDES_MODALITY'
  | 'ALREADY_BOOKED' | 'TIME_CLASH';

export interface BookingInput {
  today: string;
  /** Minutos do dia agora, no fuso da academia. */
  nowMinutes: number;
  classDate: string;
  startTime: string;
  durationMinutes: number;
  capacity: number | null;
  /** Reservas ativas (reservado ou presente) na turma. */
  taken: number;
  occurrenceCanceled: boolean;
  memberBlocked: boolean;
  hasLivePlan: boolean;
  /** Modalidades que o plano do aluno cobre; vazio = plano livre (todas). */
  planModalityIds: readonly string[];
  modalityId: string;
  alreadyBooked: boolean;
  /** Outra reserva ativa do aluno que se sobrepõe no mesmo dia. */
  clashes: boolean;
}

/**
 * A reserva vale? Ordem: a aula (cancelada, já acabou, fora da janela, lotada), depois o aluno
 * (bloqueado, sem plano, plano sem a modalidade, já reservado, outra aula no mesmo horário).
 * Encaixe: a recepção ainda reserva com a aula em andamento, até ela terminar.
 */
export function bookingProblem(input: BookingInput, rules: Pick<BusinessRuleValues, 'classBookingWindowDays'>): BookingProblem | null {
  if (input.occurrenceCanceled) return 'CLASS_CANCELED';
  const end = timeToMinutes(input.startTime) + input.durationMinutes;
  if (input.classDate < input.today || (input.classDate === input.today && input.nowMinutes >= end)) return 'CLASS_OVER';
  if (daysBetween(input.today, input.classDate) > rules.classBookingWindowDays) return 'TOO_EARLY';
  if (input.alreadyBooked) return 'ALREADY_BOOKED';
  if (input.capacity !== null && input.taken >= input.capacity) return 'FULL';
  if (input.memberBlocked) return 'MEMBER_BLOCKED';
  if (!input.hasLivePlan) return 'NO_PLAN';
  if (input.planModalityIds.length > 0 && !input.planModalityIds.includes(input.modalityId)) return 'PLAN_EXCLUDES_MODALITY';
  if (input.clashes) return 'TIME_CLASH';
  return null;
}

/** Cancelar com menos de X minutos para a aula fica marcado como "em cima da hora". */
export function isLateCancel(classDate: string, startTime: string, today: string, nowMinutes: number,
  rules: Pick<BusinessRuleValues, 'classLateCancelMinutes'>): boolean {
  const minutesUntil = daysBetween(today, classDate) * 1440 + timeToMinutes(startTime) - nowMinutes;
  return minutesUntil < rules.classLateCancelMinutes;
}

export const BOOKING_PROBLEM_MESSAGES: Readonly<Record<BookingProblem, string>> = {
  CLASS_CANCELED: 'Esta aula foi cancelada.',
  CLASS_OVER: 'Esta aula já terminou.',
  TOO_EARLY: 'A reserva para esta data ainda não abriu.',
  FULL: 'Turma cheia.',
  MEMBER_BLOCKED: 'Aluno bloqueado não pode reservar.',
  NO_PLAN: 'O aluno não tem plano em vigor.',
  PLAN_EXCLUDES_MODALITY: 'O plano do aluno não inclui esta modalidade.',
  ALREADY_BOOKED: 'O aluno já está nesta aula.',
  TIME_CLASH: 'O aluno já tem outra aula neste horário.',
};
export const INSTRUCTOR_PROBLEM_MESSAGES: Readonly<Record<InstructorProblem, string>> = {
  INACTIVE: 'Este professor não está ativo.',
  NO_SPECIALTY: 'O professor não tem a especialidade desta modalidade.',
  NO_CREF: 'Para esta modalidade o professor precisa ter CREF no cadastro.',
};
