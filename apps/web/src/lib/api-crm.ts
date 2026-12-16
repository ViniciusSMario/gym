/** Cliente da API da catraca e do WhatsApp. */
import {
  AccessCommandViewSchema, AccessCredentialsSchema, AccessDeviceListSchema, AccessDeviceSchema, LeadBoardSchema, LeadSchema, PairedAccessDeviceSchema,
  TurnstileEventListSchema, WaAutomationListSchema, WaAutomationPreviewSchema, WaContextSchema, WaConversationListSchema, WaConversationSchema, WaMessageSchema,
  WaQuickReplyListSchema, WaQuickReplySchema, WaStatusSchema, WaTeamSchema, WaThreadSchema, WaUnreadSchema,
} from '@shapeiro/contracts';
import type {
  AccessPersonKind, AutomationKey, CreateAccessDeviceInput, CreateLeadInput, EnrollCredentialInput, ReleaseTurnstileInput, SaveQuickReplyInput,
  UpdateAccessDeviceInput, UpdateAutomationInput, UpdateLeadInput, UpdateWaConversationInput, WaConversationFilter,
} from '@shapeiro/contracts';
import { API_BASE_URL, apiRequest } from './api-client';

const id = (value: string) => encodeURIComponent(value);
const none = { unitId: null } as const;
const get = (path: string, signal?: AbortSignal) => apiRequest<unknown>(path, { method: 'GET', signal, ...none });
const send = (method: 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown) => apiRequest<unknown>(path, { method, ...(body === undefined ? {} : { body }), ...none });

/** Disparado quando a pessoa lê ou responde uma conversa: o contador do menu atualiza na hora. */
export const WA_READ_EVENT = 'shapeiro:wa-read';

const person = (kind: AccessPersonKind, personId: string) => `/turnstiles/people/${kind}/${id(personId)}`;
export const turnstileApi = {
  list: async (signal?: AbortSignal) => AccessDeviceListSchema.parse(await get('/turnstiles', signal)).items,
  // Catraca nova fica na unidade que está aberta no topo
  create: async (input: CreateAccessDeviceInput) => PairedAccessDeviceSchema.parse(await apiRequest<unknown>('/turnstiles', { method: 'POST', body: input })),
  update: async (deviceId: string, input: UpdateAccessDeviceInput) => AccessDeviceSchema.parse(await send('PATCH', `/turnstiles/${id(deviceId)}`, input)),
  remove: async (deviceId: string) => { await send('DELETE', `/turnstiles/${id(deviceId)}`); },
  pairing: async (deviceId: string) => PairedAccessDeviceSchema.parse(await send('POST', `/turnstiles/${id(deviceId)}/pairing`)),
  release: async (deviceId: string, input: ReleaseTurnstileInput) => AccessCommandViewSchema.parse(await send('POST', `/turnstiles/${id(deviceId)}/release`, input)),
  command: async (commandId: string) => AccessCommandViewSchema.parse(await get(`/turnstiles/commands/${id(commandId)}`)),
  events: async (limit: number, signal?: AbortSignal) => TurnstileEventListSchema.parse(await get(`/turnstiles/events?limit=${limit}`, signal)).items,
  credentials: async (kind: AccessPersonKind, personId: string, signal?: AbortSignal) => AccessCredentialsSchema.parse(await get(person(kind, personId), signal)),
  enroll: async (kind: AccessPersonKind, personId: string, input: EnrollCredentialInput) => AccessCommandViewSchema.parse(await send('POST', `${person(kind, personId)}/enroll`, input)),
  setCard: async (kind: AccessPersonKind, personId: string, cardNumber: string) => AccessCredentialsSchema.parse(await send('PUT', `${person(kind, personId)}/card`, { cardNumber })),
  forget: async (kind: AccessPersonKind, personId: string) => AccessCredentialsSchema.parse(await send('DELETE', person(kind, personId))),
};

const conv = (conversationId: string) => `/whatsapp/conversations/${id(conversationId)}`;
export const whatsappApi = {
  status: async (signal?: AbortSignal) => WaStatusSchema.parse(await get('/whatsapp/status', signal)),
  connect: async () => WaStatusSchema.parse(await send('POST', '/whatsapp/connect')),
  disconnect: async () => WaStatusSchema.parse(await send('POST', '/whatsapp/disconnect')),
  unread: async (signal?: AbortSignal) => WaUnreadSchema.parse(await get('/whatsapp/unread', signal)).unread,
  team: async (signal?: AbortSignal) => WaTeamSchema.parse(await get('/whatsapp/team', signal)).items,
  conversations: async (filter: WaConversationFilter, q: string, signal?: AbortSignal) =>
    WaConversationListSchema.parse(await get(`/whatsapp/conversations?${new URLSearchParams({ filter, ...(q ? { q } : {}) })}`, signal)),
  start: async (target: { memberId: string } | { leadId: string }) => WaConversationSchema.parse(await send('POST', '/whatsapp/conversations', target)),
  thread: async (conversationId: string, before?: string, signal?: AbortSignal) => WaThreadSchema.parse(await get(`${conv(conversationId)}${before ? `?before=${id(before)}` : ''}`, signal)),
  context: async (conversationId: string, signal?: AbortSignal) => WaContextSchema.parse(await get(`${conv(conversationId)}/context`, signal)),
  update: async (conversationId: string, input: UpdateWaConversationInput) => WaConversationSchema.parse(await send('PATCH', conv(conversationId), input)),
  read: async (conversationId: string) => { await send('POST', `${conv(conversationId)}/read`); },
  send: async (conversationId: string, body: string, note: boolean) => WaMessageSchema.parse(await send('POST', `${conv(conversationId)}/messages`, { body, note })),
  sendFile: async (conversationId: string, file: File, caption: string) => WaMessageSchema.parse(await apiRequest<unknown>(
    `${conv(conversationId)}/media?${new URLSearchParams({ name: file.name.slice(0, 200), caption })}`, { method: 'POST', rawBody: file, headers: { 'Content-Type': file.type }, ...none })),
  quickReplies: async (signal?: AbortSignal) => WaQuickReplyListSchema.parse(await get('/whatsapp/quick-replies', signal)).items,
  saveQuickReply: async (replyId: string | null, input: SaveQuickReplyInput) =>
    WaQuickReplySchema.parse(await (replyId ? send('PUT', `/whatsapp/quick-replies/${id(replyId)}`, input) : send('POST', '/whatsapp/quick-replies', input))),
  removeQuickReply: async (replyId: string) => { await send('DELETE', `/whatsapp/quick-replies/${id(replyId)}`); },
  automations: async (signal?: AbortSignal) => WaAutomationListSchema.parse(await get('/whatsapp/automations', signal)),
  saveAutomation: async (key: AutomationKey, input: UpdateAutomationInput) => WaAutomationListSchema.parse(await send('PUT', `/whatsapp/automations/${key}`, input)),
  previewAutomation: async (key: AutomationKey, input: UpdateAutomationInput) => WaAutomationPreviewSchema.parse(await send('POST', `/whatsapp/automations/${key}/preview`, input)),
};
export const waMediaUrl = (path: string) => `${API_BASE_URL}${path}`;

export const leadsApi = {
  board: async (signal?: AbortSignal) => LeadBoardSchema.parse(await get('/leads', signal)),
  get: async (leadId: string, signal?: AbortSignal) => LeadSchema.parse(await get(`/leads/${id(leadId)}`, signal)),
  create: async (input: CreateLeadInput) => LeadSchema.parse(await send('POST', '/leads', input)),
  update: async (leadId: string, input: UpdateLeadInput) => LeadSchema.parse(await send('PATCH', `/leads/${id(leadId)}`, input)),
  remove: async (leadId: string) => { await send('DELETE', `/leads/${id(leadId)}`); },
};
