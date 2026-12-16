/** Cliente da ficha e evolução do aluno (Fase 5). */
import { GoalSchema, MemberProgressSchema, TrainingProfileSchema } from '@shapeiro/contracts';
import type { CreateGoalInput, Goal, MemberProgress, SaveTrainingProfileInput, TrainingProfile, UpdateGoalInput } from '@shapeiro/contracts';
import { apiRequest } from './api-client';

const id = (value: string) => encodeURIComponent(value);

export const progressApi = {
  async get(memberId: string, weeks = 12, signal?: AbortSignal): Promise<MemberProgress> {
    return MemberProgressSchema.parse(await apiRequest<unknown>(`/members/${id(memberId)}/progress?weeks=${weeks}`, { method: 'GET', signal }));
  },
  async saveProfile(memberId: string, input: SaveTrainingProfileInput): Promise<TrainingProfile> {
    return TrainingProfileSchema.parse(await apiRequest<unknown>(`/members/${id(memberId)}/training-profile`, { method: 'PUT', body: input }));
  },
  async createGoal(input: CreateGoalInput): Promise<Goal> {
    return GoalSchema.parse(await apiRequest<unknown>('/member-goals', { method: 'POST', body: input }));
  },
  async updateGoal(goalId: string, input: UpdateGoalInput): Promise<Goal> {
    return GoalSchema.parse(await apiRequest<unknown>(`/member-goals/${id(goalId)}`, { method: 'PATCH', body: input }));
  },
  async removeGoal(goalId: string): Promise<void> {
    await apiRequest<void>(`/member-goals/${id(goalId)}`, { method: 'DELETE' });
  },
};
