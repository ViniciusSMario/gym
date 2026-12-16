import { describe, expect, it } from 'vitest';
import { DEFAULT_BUSINESS_RULES } from './business-rules';
import {
  bookingProblem, instructorProblem, isLateCancel, minutesToTime, occurrencesBetween, scheduleConflicts, timeToMinutes, weekdayOf,
  type BookingInput, type ScheduleSlot,
} from './schedule';
import { CreateUserSchema, normalizeCref } from './users';

const rules = DEFAULT_BUSINESS_RULES;
const slot = (over: Partial<ScheduleSlot> = {}): ScheduleSlot => ({
  id: 'a', weekday: 1, startTime: '07:00', durationMinutes: 60, instructorUserId: 'prof1', room: 'Sala 1',
  validFrom: '2026-01-01', validUntil: null, ...over,
});
const booking = (over: Partial<BookingInput> = {}): BookingInput => ({
  today: '2026-12-14', nowMinutes: 8 * 60, classDate: '2026-12-15', startTime: '07:00', durationMinutes: 60, capacity: 10, taken: 3,
  occurrenceCanceled: false, memberBlocked: false, hasLivePlan: true, planModalityIds: [], modalityId: 'cf', alreadyBooked: false,
  clashes: false, ...over,
});

describe('agenda — horários', () => {
  it('converte horário e dia da semana', () => {
    expect(timeToMinutes('07:30')).toBe(450);
    expect(minutesToTime(1290)).toBe('21:30');
    expect(weekdayOf('2026-12-14')).toBe(1); // segunda
    expect(weekdayOf('2026-12-13')).toBe(0); // domingo
  });

  it('expande a grade nas datas do período, respeitando início e fim', () => {
    const grade = [{ id: 'seg', weekday: 1, validFrom: '2026-12-08', validUntil: null }, { id: 'qua', weekday: 3, validFrom: '2026-01-01', validUntil: '2026-12-15' }];
    expect(occurrencesBetween(grade, '2026-12-07', '2026-12-20').map((o) => `${o.schedule.id}:${o.date}`))
      .toEqual(['qua:2026-12-09', 'seg:2026-12-14']);
  });
});

describe('agenda — quem pode dar a aula', () => {
  const prof = { active: true, specialties: ['CROSSFIT', 'STRENGTH'] as const, crefNumber: '012345-G/SP' };
  it('precisa da especialidade e, em educação física, de CREF', () => {
    expect(instructorProblem({ ...prof, specialties: [...prof.specialties] }, 'CROSSFIT', rules)).toBeNull();
    expect(instructorProblem({ ...prof, specialties: [...prof.specialties] }, 'PILATES', rules)).toBe('NO_SPECIALTY');
    expect(instructorProblem({ ...prof, specialties: ['CROSSFIT'], crefNumber: null }, 'CROSSFIT', rules)).toBe('NO_CREF');
    expect(instructorProblem({ ...prof, specialties: ['CROSSFIT'], crefNumber: null }, 'CROSSFIT', { classInstructorRequiresCref: false })).toBeNull();
    expect(instructorProblem({ active: true, specialties: ['DANCE'], crefNumber: null }, 'DANCE', rules)).toBeNull(); // dança não exige CREF
    expect(instructorProblem({ ...prof, active: false, specialties: ['CROSSFIT'] }, 'CROSSFIT', rules)).toBe('INACTIVE');
  });

  it('normaliza e valida o CREF', () => {
    expect(normalizeCref('12345g sp')).toBe('012345-G/SP');
    expect(normalizeCref('012345-P/MG')).toBe('012345-P/MG');
    expect(normalizeCref('abc')).toBeNull();
    const base = { email: 'a@b.co', password: '12345678', fullName: 'Prof', roleId: 'r' };
    expect(CreateUserSchema.safeParse({ ...base, crefNumber: '012345-G/SP', specialties: ['CROSSFIT'] }).success).toBe(true);
    expect(CreateUserSchema.safeParse({ ...base, crefNumber: '12345' }).success).toBe(false);
    expect(CreateUserSchema.safeParse({ ...base, specialties: ['CROSSFIT', 'CROSSFIT'] }).success).toBe(false);
  });
});

describe('agenda — choque de horário na grade', () => {
  it('mesmo professor ou mesma sala em horários que se cruzam', () => {
    const grade = [slot({ id: 'x' })];
    expect(scheduleConflicts(slot({ id: 'n', startTime: '07:30', room: null }), grade)).toEqual([{ kind: 'INSTRUCTOR', scheduleId: 'x' }]);
    expect(scheduleConflicts(slot({ id: 'n', startTime: '07:30', instructorUserId: 'prof2', room: 'sala 1' }), grade)).toEqual([{ kind: 'ROOM', scheduleId: 'x' }]);
  });
  it('encostar não é choque; outro dia, outra sala ou períodos que não se encontram também não', () => {
    const grade = [slot({ id: 'x', validUntil: '2026-06-30' })];
    expect(scheduleConflicts(slot({ id: 'n', startTime: '08:00' }), grade)).toEqual([]);
    expect(scheduleConflicts(slot({ id: 'n', weekday: 2 }), grade)).toEqual([]);
    expect(scheduleConflicts(slot({ id: 'n', instructorUserId: 'p2', room: 'Sala 2' }), grade)).toEqual([]);
    expect(scheduleConflicts(slot({ id: 'n', validFrom: '2026-07-01' }), grade)).toEqual([]);
    expect(scheduleConflicts(slot({ id: 'x' }), grade)).toEqual([]); // a própria aula, ao editar
  });
});

describe('agenda — reserva', () => {
  it('vale dentro da janela, com vaga e plano', () => {
    expect(bookingProblem(booking(), rules)).toBeNull();
  });
  it('a aula: cancelada, já terminou, fora da janela, lotada', () => {
    expect(bookingProblem(booking({ occurrenceCanceled: true }), rules)).toBe('CLASS_CANCELED');
    expect(bookingProblem(booking({ classDate: '2026-12-14', startTime: '06:00' }), rules)).toBe('CLASS_OVER');
    expect(bookingProblem(booking({ classDate: '2026-12-14', startTime: '07:30' }), rules)).toBeNull(); // encaixe com a aula em andamento
    expect(bookingProblem(booking({ classDate: '2026-12-22' }), rules)).toBe('TOO_EARLY');
    expect(bookingProblem(booking({ classDate: '2026-12-21' }), rules)).toBeNull(); // exatamente 7 dias
    expect(bookingProblem(booking({ taken: 10 }), rules)).toBe('FULL');
    expect(bookingProblem(booking({ capacity: null, taken: 999 }), rules)).toBeNull();
  });
  it('o aluno: bloqueado, sem plano, plano sem a modalidade, repetido, outra aula no horário', () => {
    expect(bookingProblem(booking({ memberBlocked: true }), rules)).toBe('MEMBER_BLOCKED');
    expect(bookingProblem(booking({ hasLivePlan: false }), rules)).toBe('NO_PLAN');
    expect(bookingProblem(booking({ planModalityIds: ['pilates'] }), rules)).toBe('PLAN_EXCLUDES_MODALITY');
    expect(bookingProblem(booking({ planModalityIds: ['pilates', 'cf'] }), rules)).toBeNull();
    expect(bookingProblem(booking({ alreadyBooked: true }), rules)).toBe('ALREADY_BOOKED');
    expect(bookingProblem(booking({ clashes: true }), rules)).toBe('TIME_CLASH');
  });
  it('cancelamento em cima da hora', () => {
    expect(isLateCancel('2026-12-14', '10:00', '2026-12-14', 8 * 60 + 1, rules)).toBe(true); // 1h59 antes
    expect(isLateCancel('2026-12-14', '10:00', '2026-12-14', 8 * 60, rules)).toBe(false); // 2h antes
    expect(isLateCancel('2026-12-15', '06:00', '2026-12-14', 23 * 60, rules)).toBe(false); // 7h antes, virando o dia
  });
});
