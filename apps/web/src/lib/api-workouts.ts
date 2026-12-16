/** Cliente da montagem de treino (Fase 3). */
import {
  WorkoutPlanListResponseSchema, WorkoutPlanSchema, WorkoutSessionListResponseSchema, WorkoutSessionSchema,
} from '@shapeiro/contracts';
import type {
  CreateWorkoutPlanInput, LogWorkoutSessionInput, PrescribeWorkoutInput, SaveWorkoutPlanInput, WorkoutPlan,
  WorkoutPlanListQuery, WorkoutPlanListResponse, WorkoutPlanStatus, WorkoutSession, WorkoutSessionListResponse,
} from '@shapeiro/contracts';
import { apiRequest } from './api-client';

const id = (value: string) => encodeURIComponent(value);
const qs = (params: Record<string, string | number | undefined | null>) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
};

export const workoutsApi = {
  async list(query: WorkoutPlanListQuery, signal?: AbortSignal): Promise<WorkoutPlanListResponse> {
    return WorkoutPlanListResponseSchema.parse(await apiRequest<unknown>(`/workout-plans${qs(query)}`, { method: 'GET', signal }));
  },
  async get(planId: string, signal?: AbortSignal): Promise<WorkoutPlan> {
    return WorkoutPlanSchema.parse(await apiRequest<unknown>(`/workout-plans/${id(planId)}`, { method: 'GET', signal }));
  },
  async create(input: CreateWorkoutPlanInput): Promise<WorkoutPlan> {
    return WorkoutPlanSchema.parse(await apiRequest<unknown>('/workout-plans', { method: 'POST', body: input }));
  },
  async save(planId: string, input: SaveWorkoutPlanInput): Promise<WorkoutPlan> {
    return WorkoutPlanSchema.parse(await apiRequest<unknown>(`/workout-plans/${id(planId)}`, { method: 'PUT', body: input }));
  },
  async prescribe(planId: string, input: PrescribeWorkoutInput): Promise<WorkoutPlan> {
    return WorkoutPlanSchema.parse(await apiRequest<unknown>(`/workout-plans/${id(planId)}/prescribe`, { method: 'POST', body: input }));
  },
  async saveAsTemplate(planId: string, name?: string): Promise<WorkoutPlan> {
    return WorkoutPlanSchema.parse(await apiRequest<unknown>(`/workout-plans/${id(planId)}/save-as-template`, { method: 'POST', body: name ? { name } : {} }));
  },
  async setStatus(planId: string, status: WorkoutPlanStatus): Promise<WorkoutPlan> {
    return WorkoutPlanSchema.parse(await apiRequest<unknown>(`/workout-plans/${id(planId)}/status`, { method: 'PATCH', body: { status } }));
  },
  async remove(planId: string): Promise<void> {
    await apiRequest<void>(`/workout-plans/${id(planId)}`, { method: 'DELETE' });
  },
  async sessions(memberId: string, limit = 20, signal?: AbortSignal): Promise<WorkoutSessionListResponse> {
    return WorkoutSessionListResponseSchema.parse(await apiRequest<unknown>(`/workout-sessions${qs({ memberId, limit })}`, { method: 'GET', signal }));
  },
  async logSession(input: LogWorkoutSessionInput): Promise<WorkoutSession> {
    return WorkoutSessionSchema.parse(await apiRequest<unknown>('/workout-sessions', { method: 'POST', body: input }));
  },
  async removeSession(sessionId: string): Promise<void> {
    await apiRequest<void>(`/workout-sessions/${id(sessionId)}`, { method: 'DELETE' });
  },
};
