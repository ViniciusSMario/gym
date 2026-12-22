/** Contrato de adesão e atestados: chamadas da equipe. */
import {
  ContractModelResponseSchema, MemberCertificatesSchema, MemberContractSchema, PendingCertificatesSchema,
  type ContractModelResponse, type MemberCertificates, type MemberContract, type PaperContractInput, type PendingCertificates, type ReviewCertificateInput, type SaveContractModelInput,
} from '@shapeiro/contracts';
import { API_BASE_URL, apiRequest } from './api-client';

const id = (value: string) => encodeURIComponent(value);
/** Arquivo servido pela API por link assinado. */
export const documentUrl = (path: string) => `${API_BASE_URL}${path}`;

export const contractsApi = {
  model: async (signal?: AbortSignal): Promise<ContractModelResponse> => ContractModelResponseSchema.parse(await apiRequest<unknown>('/contracts/model', { method: 'GET', signal })),
  saveModel: async (input: SaveContractModelInput): Promise<ContractModelResponse> =>
    ContractModelResponseSchema.parse(await apiRequest<unknown>('/contracts/model', { method: 'PUT', body: input })),
  removeModel: async (): Promise<ContractModelResponse> => ContractModelResponseSchema.parse(await apiRequest<unknown>('/contracts/model', { method: 'DELETE' })),
  member: async (memberId: string, signal?: AbortSignal): Promise<MemberContract> =>
    MemberContractSchema.parse(await apiRequest<unknown>(`/members/${id(memberId)}/contract`, { method: 'GET', signal })),
  paper: async (memberId: string, input: PaperContractInput): Promise<MemberContract> =>
    MemberContractSchema.parse(await apiRequest<unknown>(`/members/${id(memberId)}/contract/paper`, { method: 'POST', body: input })),
  undoPaper: async (contractId: string): Promise<MemberContract> =>
    MemberContractSchema.parse(await apiRequest<unknown>(`/contracts/${id(contractId)}/paper`, { method: 'DELETE' })),
};

export const certificatesApi = {
  pending: async (signal?: AbortSignal): Promise<PendingCertificates> => PendingCertificatesSchema.parse(await apiRequest<unknown>('/certificates/pending', { method: 'GET', signal })),
  member: async (memberId: string, signal?: AbortSignal): Promise<MemberCertificates> =>
    MemberCertificatesSchema.parse(await apiRequest<unknown>(`/members/${id(memberId)}/certificates`, { method: 'GET', signal })),
  send: async (memberId: string, file: Blob, dates: { issuedOn: string; expiresOn: string }): Promise<MemberCertificates> =>
    MemberCertificatesSchema.parse(await apiRequest<unknown>(`/members/${id(memberId)}/certificates?${new URLSearchParams(dates)}`, { method: 'POST', rawBody: file, headers: { 'Content-Type': file.type } })),
  review: async (certificateId: string, input: ReviewCertificateInput): Promise<MemberCertificates> =>
    MemberCertificatesSchema.parse(await apiRequest<unknown>(`/certificates/${id(certificateId)}/review`, { method: 'POST', body: input })),
  remove: async (certificateId: string): Promise<MemberCertificates> =>
    MemberCertificatesSchema.parse(await apiRequest<unknown>(`/certificates/${id(certificateId)}`, { method: 'DELETE' })),
};
