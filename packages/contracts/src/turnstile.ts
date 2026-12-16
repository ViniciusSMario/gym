/** Catraca no check-in (ADR-028): contratos da tela, da ponte e as regras puras. */
import { z } from 'zod';
import { EntityIdSchema, IsoDateTimeSchema } from './common';

export const ACCESS_DEVICE_KINDS = ['CONTROL_ID', 'RELAY', 'SIMULATOR'] as const;
export const AccessDeviceKindSchema = z.enum(ACCESS_DEVICE_KINDS);
export type AccessDeviceKind = z.infer<typeof AccessDeviceKindSchema>;

export const EntrySideSchema = z.enum(['clockwise', 'anticlockwise']);
export type EntrySide = z.infer<typeof EntrySideSchema>;

export const TurnstileMethodSchema = z.enum(['FACE', 'FINGER', 'CARD', 'QR', 'DESK', 'OTHER']);
export type TurnstileMethod = z.infer<typeof TurnstileMethodSchema>;
export const TurnstilePersonSchema = z.enum(['MEMBER', 'STAFF', 'VISITOR', 'UNKNOWN']);
export type TurnstilePerson = z.infer<typeof TurnstilePersonSchema>;

/** Sem notícia da ponte por mais que isso = fora do ar (ela chama a cada 25 s, no máximo). */
export const BRIDGE_OFFLINE_AFTER_SECONDS = 45;
/** A ordem de liberar vence rápido: catraca nunca abre depois que a pessoa já saiu dali. */
export const RELEASE_TTL_SECONDS = 10;
/** Tempo para a pessoa olhar para a câmera ou encostar o cartão. */
export const ENROLL_TTL_SECONDS = 75;
export const PAIRING_PREFIX = 'SHP1.';
/** Cabeçalho com o segredo da ponte. */
export const BRIDGE_TOKEN_HEADER = 'x-catraca-token';

export const AccessDeviceSchema = z.object({
  id: EntityIdSchema,
  name: z.string(),
  kind: AccessDeviceKindSchema,
  entrySide: EntrySideSchema,
  enabled: z.boolean(),
  /** A ponte (programa no computador da recepção) está respondendo. */
  bridgeOnline: z.boolean(),
  /** A catraca responde para a ponte. Nulo = ainda não se sabe. */
  deviceOnline: z.boolean().nullable(),
  /** Nunca foi ligada: falta colar o código na ponte. */
  neverConnected: z.boolean(),
  lastSeenAt: IsoDateTimeSchema.nullable(),
  deviceInfo: z.string().nullable(),
  peopleCount: z.number().int(),
});
export type AccessDevice = z.infer<typeof AccessDeviceSchema>;
export const AccessDeviceListSchema = z.object({ items: z.array(AccessDeviceSchema) });

export const CreateAccessDeviceSchema = z.object({
  name: z.string().trim().min(2, 'Dê um nome para a catraca.').max(60),
  kind: AccessDeviceKindSchema,
  entrySide: EntrySideSchema.default('clockwise'),
});
export type CreateAccessDeviceInput = z.infer<typeof CreateAccessDeviceSchema>;
export const UpdateAccessDeviceSchema = z.object({
  name: z.string().trim().min(2).max(60),
  entrySide: EntrySideSchema,
  enabled: z.boolean(),
}).partial();
export type UpdateAccessDeviceInput = z.infer<typeof UpdateAccessDeviceSchema>;

/** O código só aparece uma vez; perdeu, gera outro (e o antigo para de valer). */
export const PairedAccessDeviceSchema = z.object({ device: AccessDeviceSchema, pairingCode: z.string() });
export type PairedAccessDevice = z.infer<typeof PairedAccessDeviceSchema>;

export const RELEASE_REASONS = ['VISITOR', 'DELIVERY', 'HELP', 'OTHER'] as const;
export const ReleaseReasonSchema = z.enum(RELEASE_REASONS);
export type ReleaseReason = z.infer<typeof ReleaseReasonSchema>;
export const ReleaseTurnstileSchema = z.object({
  reason: ReleaseReasonSchema,
  /** Nome de quem está entrando (visitante) ou o que aconteceu. */
  name: z.string().trim().min(2, 'Escreva o nome de quem está entrando.').max(120),
  phone: z.string().trim().max(20).optional(),
});
export type ReleaseTurnstileInput = z.infer<typeof ReleaseTurnstileSchema>;

export const AccessCommandStatusSchema = z.enum(['PENDING', 'SENT', 'DONE', 'FAILED', 'EXPIRED']);
export type AccessCommandStatus = z.infer<typeof AccessCommandStatusSchema>;
export const AccessCommandViewSchema = z.object({
  id: EntityIdSchema, status: AccessCommandStatusSchema, error: z.string().nullable(),
});
export type AccessCommandView = z.infer<typeof AccessCommandViewSchema>;

export const TurnstileEventSchema = z.object({
  id: EntityIdSchema,
  deviceName: z.string(),
  person: TurnstilePersonSchema,
  memberId: z.string().nullable(),
  name: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  method: TurnstileMethodSchema,
  allowed: z.boolean(),
  reason: z.string(),
  accessStatus: z.string().nullable(),
  passed: z.boolean().nullable(),
  offline: z.boolean(),
  at: IsoDateTimeSchema,
});
export type TurnstileEvent = z.infer<typeof TurnstileEventSchema>;
export const TurnstileEventListSchema = z.object({ items: z.array(TurnstileEventSchema) });

/** O que a pessoa usa para passar. O rosto fica só na catraca: aqui só a data do cadastro. */
export const AccessCredentialsSchema = z.object({
  number: z.number().int().nullable(),
  faceAt: IsoDateTimeSchema.nullable(),
  cardNumber: z.string().nullable(),
  cardAt: IsoDateTimeSchema.nullable(),
});
export type AccessCredentials = z.infer<typeof AccessCredentialsSchema>;
export const AccessPersonKindSchema = z.enum(['member', 'user']);
export type AccessPersonKind = z.infer<typeof AccessPersonKindSchema>;
export const EnrollCredentialSchema = z.object({
  deviceId: EntityIdSchema,
  type: z.enum(['face', 'card']),
  /** LGPD: biometria é dado sensível; sem a confirmação da pessoa não cadastra o rosto. */
  consent: z.boolean().default(false),
}).refine((v) => v.type !== 'face' || v.consent, { path: ['consent'], message: 'Confirme que a pessoa autorizou o uso do rosto para entrar.' });
export type EnrollCredentialInput = z.infer<typeof EnrollCredentialSchema>;
/** Cartão lido por leitor USB na recepção (digita os números como um teclado). */
export const SetCardSchema = z.object({ cardNumber: z.string().trim().regex(/^\d{4,20}$/, 'Passe o cartão no leitor ou digite só os números dele.') });
export type SetCardInput = z.infer<typeof SetCardSchema>;

// --- Ponte ------------------------------------------------------------------------------------

export const BridgeHelloSchema = z.object({
  version: z.string().max(20),
  deviceOnline: z.boolean().nullable().default(null),
  deviceInfo: z.string().max(160).nullable().default(null),
});
export type BridgeHello = z.infer<typeof BridgeHelloSchema>;
export const BridgeDeviceInfoSchema = z.object({
  id: z.string(), name: z.string(), kind: AccessDeviceKindSchema, entrySide: EntrySideSchema, enabled: z.boolean(), academy: z.string(),
});
export type BridgeDeviceInfo = z.infer<typeof BridgeDeviceInfoSchema>;

export const BridgeEntrySchema = z.object({
  externalId: z.string().min(8).max(64).regex(/^[A-Za-z0-9_-]+$/),
  method: TurnstileMethodSchema,
  number: z.number().int().positive().optional(),
  card: z.string().max(32).regex(/^\d+$/).optional(),
  qr: z.string().max(200).optional(),
  /** Entradas decididas sem internet chegam depois, com a hora real e a decisão da ponte. */
  offline: z.object({ at: IsoDateTimeSchema, allowed: z.boolean(), passed: z.boolean().nullable().default(null) }).optional(),
}).refine((v) => v.number !== undefined || v.card !== undefined || v.qr !== undefined, { message: 'Informe número, cartão ou QR.' });
export type BridgeEntryInput = z.infer<typeof BridgeEntrySchema>;
export const BridgeDecisionSchema = z.object({
  allowed: z.boolean(),
  /** Número da pessoa na catraca, quando existe. */
  number: z.number().int().nullable(),
  name: z.string(),
  /** Frase curta para o visor. */
  message: z.string(),
  attention: z.boolean(),
});
export type BridgeDecision = z.infer<typeof BridgeDecisionSchema>;
export const BridgeTurnSchema = z.object({ externalId: z.string().min(8).max(64), passed: z.boolean() });

export const BridgeCommandSchema = z.object({
  id: z.string(), type: z.enum(['RELEASE', 'ENROLL_FACE', 'ENROLL_CARD', 'FORGET']),
  payload: z.object({ number: z.number().int().optional(), name: z.string().optional(), message: z.string().optional() }),
  expiresAt: IsoDateTimeSchema.nullable(),
});
export type BridgeCommand = z.infer<typeof BridgeCommandSchema>;
export const BridgeCommandResultSchema = z.object({
  ok: z.boolean(), error: z.string().max(300).optional(), cardNumber: z.string().max(32).regex(/^\d+$/).optional(),
});
export type BridgeCommandResult = z.infer<typeof BridgeCommandResultSchema>;

/** Lista que a ponte guarda para decidir sem internet. Só o necessário: número, nome, cartão e validade. */
export const BridgePersonSchema = z.object({
  number: z.number().int(), name: z.string(), card: z.string().nullable(), allowed: z.boolean(),
  /** Último dia em que entra sem precisar perguntar (YYYY-MM-DD). Nulo = sem prazo (equipe). */
  until: z.string().nullable(),
  message: z.string(),
});
export type BridgePerson = z.infer<typeof BridgePersonSchema>;
export const BridgePeopleSchema = z.object({ version: z.string(), people: z.array(BridgePersonSchema) });

/** Frase que cabe no visor da catraca. Nunca expõe dívida para quem está na fila. */
export function turnstileMessage(allowed: boolean, firstName: string, status: string | null, daysLeft: number | null): string {
  if (!allowed) return status === 'UNKNOWN' ? 'Cadastro não encontrado' : 'Fale com a recepção';
  if (status === 'GRACE') return `${firstName}, passe na recepção`;
  if (daysLeft !== null && daysLeft >= 0 && daysLeft <= 3) return `Olá, ${firstName}! Vence ${daysLeft === 0 ? 'hoje' : daysLeft === 1 ? 'amanhã' : `em ${daysLeft} dias`}`;
  return `Bom treino, ${firstName}!`;
}
