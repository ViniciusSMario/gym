/** Cliente do CrossFit (Fase 6). */
import { MemberWodHistorySchema, WodDetailSchema, WodListResponseSchema } from '@shapeiro/contracts';
import type { MemberWodHistory, SaveWodInput, SaveWodResultInput, WodDetail, WodListResponse } from '@shapeiro/contracts';
import { apiRequest } from './api-client';

const id = (value: string) => encodeURIComponent(value);

export const crossfitApi = {
  async list(from: string, to: string, signal?: AbortSignal): Promise<WodListResponse> {
    return WodListResponseSchema.parse(await apiRequest<unknown>(`/wods?from=${from}&to=${to}`, { method: 'GET', signal }));
  },
  async get(wodId: string, signal?: AbortSignal): Promise<WodDetail> {
    return WodDetailSchema.parse(await apiRequest<unknown>(`/wods/${id(wodId)}`, { method: 'GET', signal }));
  },
  async create(input: SaveWodInput): Promise<WodDetail> {
    return WodDetailSchema.parse(await apiRequest<unknown>('/wods', { method: 'POST', body: input }));
  },
  async save(wodId: string, input: SaveWodInput): Promise<WodDetail> {
    return WodDetailSchema.parse(await apiRequest<unknown>(`/wods/${id(wodId)}`, { method: 'PUT', body: input }));
  },
  async remove(wodId: string): Promise<void> {
    await apiRequest<void>(`/wods/${id(wodId)}`, { method: 'DELETE' });
  },
  async saveResult(wodId: string, input: SaveWodResultInput): Promise<WodDetail> {
    return WodDetailSchema.parse(await apiRequest<unknown>(`/wods/${id(wodId)}/results`, { method: 'PUT', body: input }));
  },
  async removeResult(wodId: string, resultId: string): Promise<WodDetail> {
    return WodDetailSchema.parse(await apiRequest<unknown>(`/wods/${id(wodId)}/results/${id(resultId)}`, { method: 'DELETE' }));
  },
  async memberHistory(memberId: string, signal?: AbortSignal): Promise<MemberWodHistory> {
    return MemberWodHistorySchema.parse(await apiRequest<unknown>(`/members/${id(memberId)}/wod-results`, { method: 'GET', signal }));
  },
};
