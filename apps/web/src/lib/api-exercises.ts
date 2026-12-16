/** Cliente da biblioteca de exercícios (Fase 2). */
import { ExerciseListResponseSchema, ExerciseSchema } from '@shapeiro/contracts';
import type { CreateExerciseInput, Exercise, ExerciseListQuery, ExerciseListResponse, UpdateExerciseInput } from '@shapeiro/contracts';
import { API_BASE_URL, apiRequest } from './api-client';

const id = (value: string) => encodeURIComponent(value);

function qs(query: ExerciseListQuery): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, Array.isArray(value) ? value.join(',') : String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

/** Catálogo vem do próprio painel (/exercicios/...); arquivo da academia vem da API por URL assinada. */
export function exerciseMediaSrc(url: string): string {
  return url.startsWith('/exercise-media/') ? `${API_BASE_URL}${url}` : url;
}

export const exercisesApi = {
  async list(query: ExerciseListQuery, signal?: AbortSignal): Promise<ExerciseListResponse> {
    return ExerciseListResponseSchema.parse(await apiRequest<unknown>(`/exercises${qs(query)}`, { method: 'GET', signal }));
  },
  async get(exerciseId: string, signal?: AbortSignal): Promise<Exercise> {
    return ExerciseSchema.parse(await apiRequest<unknown>(`/exercises/${id(exerciseId)}`, { method: 'GET', signal }));
  },
  async create(input: CreateExerciseInput): Promise<Exercise> {
    return ExerciseSchema.parse(await apiRequest<unknown>('/exercises', { method: 'POST', body: input }));
  },
  async update(exerciseId: string, input: UpdateExerciseInput): Promise<Exercise> {
    return ExerciseSchema.parse(await apiRequest<unknown>(`/exercises/${id(exerciseId)}`, { method: 'PATCH', body: input }));
  },
  async remove(exerciseId: string): Promise<void> {
    await apiRequest<void>(`/exercises/${id(exerciseId)}`, { method: 'DELETE' });
  },
  async uploadMedia(exerciseId: string, file: File): Promise<Exercise> {
    return ExerciseSchema.parse(await apiRequest<unknown>(`/exercises/${id(exerciseId)}/media`, {
      method: 'POST', rawBody: file, headers: { 'Content-Type': file.type || 'application/octet-stream' },
    }));
  },
  async removeMedia(exerciseId: string, mediaId: string): Promise<Exercise> {
    return ExerciseSchema.parse(await apiRequest<unknown>(`/exercises/${id(exerciseId)}/media/${id(mediaId)}`, { method: 'DELETE' }));
  },
};
