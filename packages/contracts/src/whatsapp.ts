/** WhatsApp e contatos (ADR-029): conversas, funil de interessados e avisos automáticos. */
import { z } from 'zod';
import { EntityIdSchema, IsoDateSchema, IsoDateTimeSchema } from './common';

// --- Telefone ---------------------------------------------------------------------------------

/** Só dígitos, com DDI 55 quando é número brasileiro. Nulo = não dá para mandar WhatsApp. */
export function normalizePhone(value: string | null | undefined): string | null {
  const d = (value ?? '').replace(/\D/g, '').replace(/^0+/, '');
  if (d.length === 10 || d.length === 11) return `55${d}`;
  if (d.length >= 12 && d.length <= 15) return d;
  return null;
}

/** Chave para casar o mesmo número com e sem o 55 e com e sem o nono dígito. */
export function phoneKey(value: string | null | undefined): string | null {
  const full = normalizePhone(value);
  if (!full) return null;
  if (!/^55\d{10,11}$/.test(full)) return full.slice(-12);
  const local = full.slice(2);
  return local.length === 11 ? local.slice(0, 2) + local.slice(3) : local;
}

// --- Conexão ----------------------------------------------------------------------------------

export const WaStatusSchema = z.object({
  state: z.enum(['off', 'connecting', 'qr', 'connected']),
  /** Conteúdo do QR Code para a tela desenhar. */
  qr: z.string().nullable(),
  number: z.string().nullable(),
  connectedAt: IsoDateTimeSchema.nullable(),
  /** Modo de teste: nada sai de verdade. */
  simulated: z.boolean(),
});
export type WaStatus = z.infer<typeof WaStatusSchema>;

// --- Conversas --------------------------------------------------------------------------------

export const WA_MESSAGE_MAX = 4000;
/** O que a equipe pode anexar. */
export const WA_UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const;
export const WA_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;
export const WaPersonSchema = z.object({ id: EntityIdSchema, name: z.string() });

export const LEAD_STAGES = ['NEW', 'TALKING', 'TRIAL', 'VISITED', 'WON', 'LOST'] as const;
export const LeadStageSchema = z.enum(LEAD_STAGES);
export type LeadStage = z.infer<typeof LeadStageSchema>;
export const LEAD_SOURCES = ['WHATSAPP', 'WALK_IN', 'REFERRAL', 'INSTAGRAM', 'OTHER'] as const;
export const LeadSourceSchema = z.enum(LEAD_SOURCES);
export type LeadSource = z.infer<typeof LeadSourceSchema>;

export const LeadSchema = z.object({
  id: EntityIdSchema, name: z.string(), phone: z.string().nullable(), source: LeadSourceSchema, stage: LeadStageSchema,
  interest: z.string().nullable(), notes: z.string().nullable(), trialAt: IsoDateTimeSchema.nullable(), lostReason: z.string().nullable(),
  memberId: z.string().nullable(), assigned: WaPersonSchema.nullable(), conversationId: z.string().nullable(),
  stageChangedAt: IsoDateTimeSchema, createdAt: IsoDateTimeSchema,
});
export type Lead = z.infer<typeof LeadSchema>;
export const LeadBoardSchema = z.object({
  items: z.array(LeadSchema),
  month: z.object({ arrived: z.number().int(), won: z.number().int(), lost: z.number().int() }),
});
export type LeadBoard = z.infer<typeof LeadBoardSchema>;

const leadFields = {
  name: z.string().trim().min(2, 'Escreva o nome.').max(160),
  phone: z.string().trim().max(20).nullable().optional().refine((v) => !v || normalizePhone(v) !== null, 'Telefone com DDD, por favor.'),
  source: LeadSourceSchema,
  interest: z.string().trim().max(120).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  trialAt: IsoDateTimeSchema.nullable().optional(),
  assignedUserId: EntityIdSchema.nullable().optional(),
};
export const CreateLeadSchema = z.object({ ...leadFields, source: LeadSourceSchema.default('WALK_IN') });
export type CreateLeadInput = z.infer<typeof CreateLeadSchema>;
/** "Matriculou" não se marca na mão: acontece quando o plano é vendido. */
export const UpdateLeadSchema = z.object({
  ...leadFields, stage: LeadStageSchema.exclude(['WON']), lostReason: z.string().trim().max(160).nullable(),
}).partial().refine((v) => v.stage !== 'LOST' || Boolean(v.lostReason?.trim()), { path: ['lostReason'], message: 'Escolha por que não fechou.' })
  .refine((v) => v.stage !== 'TRIAL' || Boolean(v.trialAt), { path: ['trialAt'], message: 'Marque o dia e a hora da aula experimental.' });
export type UpdateLeadInput = z.infer<typeof UpdateLeadSchema>;
export const LOST_REASONS = ['Achou caro', 'Horário não serve', 'Mora longe', 'Foi para outra academia', 'Sumiu, não respondeu', 'Só queria saber'] as const;

export const WaConversationSchema = z.object({
  id: EntityIdSchema, name: z.string(), phone: z.string(), avatarUrl: z.string().nullable(),
  memberId: z.string().nullable(), leadId: z.string().nullable(), leadStage: LeadStageSchema.nullable(),
  /** Situação do aluno hoje (ACTIVE, GRACE, PAST_DUE…). */
  accessStatus: z.string().nullable(),
  assigned: WaPersonSchema.nullable(), done: z.boolean(), unread: z.number().int().min(0),
  lastMessageAt: IsoDateTimeSchema, lastPreview: z.string().nullable(), lastFromMe: z.boolean(), optedOut: z.boolean(),
});
export type WaConversation = z.infer<typeof WaConversationSchema>;
export const WaConversationFilterSchema = z.enum(['open', 'unread', 'mine', 'done']);
export type WaConversationFilter = z.infer<typeof WaConversationFilterSchema>;
export const WaConversationQuerySchema = z.object({
  filter: WaConversationFilterSchema.default('open'), q: z.string().trim().max(80).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(60),
});
export type WaConversationQuery = z.infer<typeof WaConversationQuerySchema>;
export const WaConversationListSchema = z.object({
  items: z.array(WaConversationSchema), hasMore: z.boolean(),
  counts: z.object({ open: z.number().int(), unread: z.number().int(), mine: z.number().int() }),
});
export type WaConversationList = z.infer<typeof WaConversationListSchema>;

export const WaMessageSchema = z.object({
  id: EntityIdSchema, direction: z.enum(['IN', 'OUT', 'NOTE']), body: z.string(),
  status: z.enum(['PENDING', 'SENT', 'DELIVERED', 'READ', 'FAILED']), error: z.string().nullable(),
  media: z.object({ kind: z.enum(['image', 'audio', 'video', 'document']), path: z.string().nullable(), name: z.string().nullable() }).nullable(),
  author: z.string().nullable(), automatic: z.boolean(), createdAt: IsoDateTimeSchema,
});
export type WaMessage = z.infer<typeof WaMessageSchema>;
export const WaThreadQuerySchema = z.object({ before: EntityIdSchema.optional(), limit: z.coerce.number().int().min(1).max(100).default(60) });
export type WaThreadQuery = z.infer<typeof WaThreadQuerySchema>;
export const WaThreadSchema = z.object({ conversation: WaConversationSchema, messages: z.array(WaMessageSchema), hasMore: z.boolean() });
export type WaThread = z.infer<typeof WaThreadSchema>;

export const WaContextSchema = z.object({
  member: z.object({
    id: EntityIdSchema, name: z.string(), status: z.string(), reason: z.string(), allowed: z.boolean(), planName: z.string().nullable(),
    dueDate: IsoDateSchema.nullable(), lastVisitAt: IsoDateTimeSchema.nullable(),
    openCharges: z.array(z.object({ id: EntityIdSchema, description: z.string(), amountCents: z.number().int(), dueDate: IsoDateSchema })),
  }).nullable(),
  lead: LeadSchema.nullable(),
});
export type WaContext = z.infer<typeof WaContextSchema>;

export const SendWaMessageSchema = z.object({
  body: z.string().trim().min(1, 'Escreva a mensagem.').max(WA_MESSAGE_MAX, `Até ${WA_MESSAGE_MAX} caracteres.`),
  /** Anotação da equipe: fica na conversa e não sai no WhatsApp. */
  note: z.boolean().default(false),
});
export type SendWaMessageInput = z.infer<typeof SendWaMessageSchema>;
export const StartWaConversationSchema = z.object({
  memberId: EntityIdSchema.optional(), leadId: EntityIdSchema.optional(),
}).refine((v) => Boolean(v.memberId) !== Boolean(v.leadId), { message: 'Escolha o aluno ou o interessado.' });
export type StartWaConversationInput = z.infer<typeof StartWaConversationSchema>;
export const UpdateWaConversationSchema = z.object({
  done: z.boolean(), assignedUserId: EntityIdSchema.nullable(), optedOut: z.boolean(), memberId: EntityIdSchema.nullable(),
}).partial();
export type UpdateWaConversationInput = z.infer<typeof UpdateWaConversationSchema>;
export const WaUnreadSchema = z.object({ unread: z.number().int().min(0) });

/** Quem pode assumir conversa ou interessado. */
export const WaTeamSchema = z.object({ items: z.array(WaPersonSchema) });

export const WaQuickReplySchema = z.object({ id: EntityIdSchema, title: z.string(), body: z.string() });
export type WaQuickReply = z.infer<typeof WaQuickReplySchema>;
export const WaQuickReplyListSchema = z.object({ items: z.array(WaQuickReplySchema) });
export const SaveQuickReplySchema = z.object({
  title: z.string().trim().min(2, 'Dê um nome curto.').max(60), body: z.string().trim().min(2, 'Escreva a resposta.').max(1000),
});
export type SaveQuickReplyInput = z.infer<typeof SaveQuickReplySchema>;

// --- Avisos automáticos -----------------------------------------------------------------------

export const AUTOMATION_KEYS = ['WELCOME', 'DUE_SOON', 'OVERDUE', 'PLAN_ENDING', 'ABSENT', 'ABSENT_AGAIN', 'BIRTHDAY', 'TRIAL_REMINDER'] as const;
export const AutomationKeySchema = z.enum(AUTOMATION_KEYS);
export type AutomationKey = z.infer<typeof AutomationKeySchema>;

export interface AutomationDefinition {
  key: AutomationKey;
  name: string;
  when: string;
  /** Nulo = o aviso não depende de número de dias. */
  days: { default: number; min: number; max: number } | null;
  variables: readonly string[];
  template: string;
}

/** Todos nascem desligados: o dono lê o texto, vê quem receberia hoje e só então liga. */
export const AUTOMATIONS: readonly AutomationDefinition[] = [
  { key: 'WELCOME', name: 'Boas-vindas', when: 'No dia em que o aluno entra no plano', days: null, variables: ['nome', 'academia', 'plano'],
    template: 'Oi, {nome}! Que bom ter você na {academia}. Seu plano {plano} já está valendo. Qualquer dúvida, é só chamar por aqui.' },
  { key: 'DUE_SOON', name: 'Mensalidade vencendo', when: 'Dias antes do vencimento', days: { default: 3, min: 0, max: 15 }, variables: ['nome', 'academia', 'valor', 'vencimento'],
    template: 'Oi, {nome}! Passando para lembrar que sua mensalidade de {valor} vence em {vencimento}. Se já pagou, pode desconsiderar.' },
  { key: 'OVERDUE', name: 'Mensalidade vencida', when: 'Dias depois do vencimento', days: { default: 2, min: 1, max: 30 }, variables: ['nome', 'academia', 'valor', 'vencimento'],
    template: 'Oi, {nome}! Vimos que a mensalidade de {valor}, vencida em {vencimento}, ainda está em aberto. Quer acertar por aqui ou na recepção?' },
  { key: 'PLAN_ENDING', name: 'Plano acabando', when: 'Dias antes do fim, em plano que não renova sozinho', days: { default: 5, min: 1, max: 30 }, variables: ['nome', 'academia', 'plano', 'vencimento'],
    template: 'Oi, {nome}! Seu plano {plano} vai até {vencimento}. Quer renovar para não perder o ritmo?' },
  { key: 'ABSENT', name: 'Aluno sumido', when: 'Dias sem aparecer na academia', days: { default: 10, min: 3, max: 60 }, variables: ['nome', 'academia', 'dias'],
    template: 'Oi, {nome}! Faz {dias} dias que você não aparece na {academia}. Está tudo bem? Se precisar ajustar o horário ou o treino, fala com a gente.' },
  { key: 'ABSENT_AGAIN', name: 'Sumido: segunda tentativa', when: 'Dias sem aparecer, para quem recebeu o primeiro aviso e não voltou', days: { default: 25, min: 10, max: 60 }, variables: ['nome', 'academia', 'dias'],
    template: 'Oi, {nome}! Aqui é da {academia}. Sentimos sua falta: já são {dias} dias. Quer que a gente monte um treino mais curto para você voltar com calma? É só responder por aqui.' },
  { key: 'BIRTHDAY', name: 'Aniversário', when: 'No dia do aniversário', days: null, variables: ['nome', 'academia'],
    template: 'Parabéns, {nome}! Toda a equipe da {academia} deseja um feliz aniversário.' },
  { key: 'TRIAL_REMINDER', name: 'Lembrete da aula experimental', when: 'Nas 24 horas antes da aula', days: null, variables: ['nome', 'academia', 'dia', 'hora'],
    template: 'Oi, {nome}! Sua aula experimental na {academia} é {dia} às {hora}. Venha com roupa leve e traga uma garrafinha de água. Posso confirmar?' },
];
export const automationDefinition = (key: AutomationKey): AutomationDefinition => AUTOMATIONS.find((a) => a.key === key)!;

/** Freios para o número da academia não ser bloqueado pelo WhatsApp. */
export const AUTOMATION_LIMITS = { startHour: 9, endHour: 19, perDay: 60, minGapSeconds: 25, maxGapSeconds: 70 } as const;

/** Avisos para quem parou de vir. */
export const ABSENCE_KEYS = ['ABSENT', 'ABSENT_AGAIN'] as const satisfies readonly AutomationKey[];
export const isAbsenceKey = (key: AutomationKey): boolean => (ABSENCE_KEYS as readonly AutomationKey[]).includes(key);
/**
 * Ao ligar, quem já estava sumido também recebe, aos poucos: poucos por dia, começando por quem parou há menos tempo.
 * Depois de `maxDays` o contato é da equipe, não de mensagem pronta. A segunda tentativa espera `gapDays` da primeira.
 */
export const ABSENCE_LIMITS = { perDay: 15, maxDays: 90, gapDays: 7 } as const;

/** Avisos só de segunda a sábado, das 9h às 19h. `weekday`: 0 = domingo. */
export function canSendNow(hour: number, weekday: number): boolean {
  return weekday !== 0 && hour >= AUTOMATION_LIMITS.startHour && hour < AUTOMATION_LIMITS.endHour;
}

/** Troca {variavel} pelo valor; variável desconhecida fica como está para o erro aparecer na prévia. */
export function renderTemplate(template: string, values: Readonly<Record<string, string>>): string {
  return template.replace(/\{([a-z]+)\}/g, (whole, name: string) => values[name] ?? whole);
}
export function unknownVariables(template: string, allowed: readonly string[]): string[] {
  return [...new Set([...template.matchAll(/\{([^{}\s]+)\}/g)].map((m) => m[1]!).filter((v) => !allowed.includes(v)))];
}

const STOP_WORDS = new Set(['parar', 'pare', 'sair', 'stop', 'cancelar avisos', 'nao quero receber', 'nao quero mais receber', 'descadastrar']);
/** A pessoa pediu para não receber aviso automático. Só a mensagem inteira vale: "vou parar de treinar" não é isso. */
export function isOptOutMessage(text: string): boolean {
  const clean = text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z\s]/g, '').replace(/\s+/g, ' ').trim();
  return STOP_WORDS.has(clean);
}

export const WaAutomationSchema = z.object({
  key: AutomationKeySchema, enabled: z.boolean(), template: z.string(), days: z.number().int().min(0), sentLast30Days: z.number().int(),
  /** Só nos avisos de sumido: de quem recebeu nos últimos 30 dias, quantos já voltaram a treinar. */
  returnedLast30Days: z.number().int().nullable(),
});
export type WaAutomation = z.infer<typeof WaAutomationSchema>;
export const WaAutomationListSchema = z.object({ items: z.array(WaAutomationSchema), sentToday: z.number().int() });
export type WaAutomationList = z.infer<typeof WaAutomationListSchema>;
export const UpdateAutomationSchema = z.object({
  enabled: z.boolean(), template: z.string().trim().min(5, 'Escreva a mensagem.').max(1000), days: z.number().int().min(0).max(60),
}).partial();
export type UpdateAutomationInput = z.infer<typeof UpdateAutomationSchema>;
export const WaAutomationPreviewSchema = z.object({
  total: z.number().int(), items: z.array(z.object({ name: z.string(), phone: z.string(), text: z.string() })), withoutPhone: z.number().int(),
});
export type WaAutomationPreview = z.infer<typeof WaAutomationPreviewSchema>;
