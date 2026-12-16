/** Cliente da avaliação física (Fase 4). */
import { AssessmentListResponseSchema, AssessmentSchema } from '@shapeiro/contracts';
import type { Assessment, AssessmentListResponse, CreateAssessmentInput, PhotoPose, SaveAssessmentInput } from '@shapeiro/contracts';
import { API_BASE_URL, apiRequest } from './api-client';

const id = (value: string) => encodeURIComponent(value);

/** As fotos vêm da API (URL assinada relativa). */
export function assessmentPhotoSrc(url: string): string {
  return `${API_BASE_URL}${url}`;
}

export const assessmentsApi = {
  async list(memberId: string, signal?: AbortSignal): Promise<AssessmentListResponse> {
    return AssessmentListResponseSchema.parse(await apiRequest<unknown>(`/assessments?memberId=${id(memberId)}`, { method: 'GET', signal }));
  },
  async get(assessmentId: string, signal?: AbortSignal): Promise<Assessment> {
    return AssessmentSchema.parse(await apiRequest<unknown>(`/assessments/${id(assessmentId)}`, { method: 'GET', signal }));
  },
  async create(input: CreateAssessmentInput): Promise<Assessment> {
    return AssessmentSchema.parse(await apiRequest<unknown>('/assessments', { method: 'POST', body: input }));
  },
  async save(assessmentId: string, input: SaveAssessmentInput): Promise<Assessment> {
    return AssessmentSchema.parse(await apiRequest<unknown>(`/assessments/${id(assessmentId)}`, { method: 'PUT', body: input }));
  },
  async remove(assessmentId: string): Promise<void> {
    await apiRequest<void>(`/assessments/${id(assessmentId)}`, { method: 'DELETE' });
  },
  async addPhoto(assessmentId: string, pose: PhotoPose, file: Blob): Promise<Assessment> {
    return AssessmentSchema.parse(await apiRequest<unknown>(`/assessments/${id(assessmentId)}/photos?pose=${pose}`, { method: 'POST', rawBody: file }));
  },
  async removePhoto(assessmentId: string, photoId: string): Promise<Assessment> {
    return AssessmentSchema.parse(await apiRequest<unknown>(`/assessments/${id(assessmentId)}/photos/${id(photoId)}`, { method: 'DELETE' }));
  },
};
