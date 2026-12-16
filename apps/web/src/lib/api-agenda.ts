/** Agenda de aulas: modalidades, grade semanal, calendário, reservas e presença. */
import {
  AgendaInstructorSchema, AgendaModalitySchema, AgendaResponseSchema, ClassScheduleSchema, OccurrenceDetailSchema,
  type AgendaInstructor, type AgendaModality, type AgendaResponse, type BookClassInput, type ClassSchedule, type CreateClassScheduleInput,
  type OccurrenceDetail, type OccurrenceOverrideInput, type SaveModalityInput, type UpdateClassScheduleInput,
} from '@shapeiro/contracts';
import { apiRequest } from './api-client';

const id = (v: string) => encodeURIComponent(v);
const detail = async (p: Promise<unknown>): Promise<OccurrenceDetail> => OccurrenceDetailSchema.parse(await p);

export const agendaApi = {
  async week(from: string, to: string, signal?: AbortSignal): Promise<AgendaResponse> {
    return AgendaResponseSchema.parse(await apiRequest<unknown>(`/agenda?from=${from}&to=${to}`, { method: 'GET', signal }));
  },
  occurrence(scheduleId: string, date: string, signal?: AbortSignal): Promise<OccurrenceDetail> {
    return detail(apiRequest<unknown>(`/agenda/occurrence?scheduleId=${id(scheduleId)}&date=${date}`, { method: 'GET', signal }));
  },
  async modalities(signal?: AbortSignal): Promise<AgendaModality[]> {
    return AgendaModalitySchema.array().parse(await apiRequest<unknown>('/modalities', { method: 'GET', signal }));
  },
  async createModality(input: SaveModalityInput): Promise<AgendaModality> {
    return AgendaModalitySchema.parse(await apiRequest<unknown>('/modalities', { method: 'POST', body: input }));
  },
  async updateModality(modalityId: string, input: Partial<SaveModalityInput>): Promise<AgendaModality> {
    return AgendaModalitySchema.parse(await apiRequest<unknown>(`/modalities/${id(modalityId)}`, { method: 'PATCH', body: input }));
  },
  async instructors(signal?: AbortSignal): Promise<AgendaInstructor[]> {
    return AgendaInstructorSchema.array().parse(await apiRequest<unknown>('/agenda/instructors', { method: 'GET', signal }));
  },
  async schedules(signal?: AbortSignal): Promise<ClassSchedule[]> {
    return ClassScheduleSchema.array().parse(await apiRequest<unknown>('/class-schedules', { method: 'GET', signal }));
  },
  async createSchedules(input: CreateClassScheduleInput): Promise<ClassSchedule[]> {
    return ClassScheduleSchema.array().parse(await apiRequest<unknown>('/class-schedules', { method: 'POST', body: input }));
  },
  async updateSchedule(scheduleId: string, input: UpdateClassScheduleInput): Promise<ClassSchedule> {
    return ClassScheduleSchema.parse(await apiRequest<unknown>(`/class-schedules/${id(scheduleId)}`, { method: 'PATCH', body: input }));
  },
  async removeSchedule(scheduleId: string): Promise<void> {
    await apiRequest<unknown>(`/class-schedules/${id(scheduleId)}`, { method: 'DELETE' });
  },
  override(input: OccurrenceOverrideInput): Promise<OccurrenceDetail> {
    return detail(apiRequest<unknown>('/class-occurrences', { method: 'PUT', body: input }));
  },
  book(input: BookClassInput): Promise<OccurrenceDetail> {
    return detail(apiRequest<unknown>('/class-bookings', { method: 'POST', body: input }));
  },
  cancel(bookingId: string): Promise<OccurrenceDetail> {
    return detail(apiRequest<unknown>(`/class-bookings/${id(bookingId)}/cancel`, { method: 'POST' }));
  },
  attendance(bookingId: string, status: 'BOOKED' | 'ATTENDED' | 'NO_SHOW'): Promise<OccurrenceDetail> {
    return detail(apiRequest<unknown>(`/class-bookings/${id(bookingId)}/attendance`, { method: 'POST', body: { status } }));
  },
};
