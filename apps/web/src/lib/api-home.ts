/** Início da equipe: um painel por função. */
import { HomeSummarySchema, type HomeSummary } from '@shapeiro/contracts';
import { apiRequest } from './api-client';

export const homeApi = {
  async get(signal?: AbortSignal): Promise<HomeSummary> {
    return HomeSummarySchema.parse(await apiRequest<unknown>('/home', { method: 'GET', signal }));
  },
};
