/**
 * Chat da equipe (ADR-021): uma conversa só da academia, para dono, gestor, professores e recepção
 * trocarem recados do dia a dia. Qualquer pessoa da equipe lê e escreve; só quem escreveu apaga.
 */
import { z } from 'zod';
import { EntityIdSchema, IsoDateTimeSchema } from './common';

export const TEAM_MESSAGE_MAX = 2000;

export const TeamMessageSchema = z.object({
  id: EntityIdSchema,
  body: z.string().min(1).max(TEAM_MESSAGE_MAX),
  createdAt: IsoDateTimeSchema,
  author: z.object({ id: EntityIdSchema, name: z.string(), roleName: z.string(), avatarUrl: z.string().nullable() }),
  /** Mensagem de quem está pedindo: aparece à direita e pode ser apagada. */
  mine: z.boolean(),
});
export type TeamMessage = z.infer<typeof TeamMessageSchema>;

export const TeamChatPageSchema = z.object({
  /** Da mais antiga para a mais nova. */
  items: z.array(TeamMessageSchema),
  /** Existem mensagens mais antigas que a primeira da lista. */
  hasMore: z.boolean(),
});
export type TeamChatPage = z.infer<typeof TeamChatPageSchema>;

export const TeamChatListQuerySchema = z.object({
  /** Mensagens anteriores a esta (rolar para cima). */
  before: EntityIdSchema.optional(),
  /** Só as posteriores a esta (atualização enquanto a conversa está aberta). */
  after: EntityIdSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
}).refine((q) => !(q.before && q.after), { message: 'Use before ou after, não os dois.' });
export type TeamChatListQuery = z.infer<typeof TeamChatListQuerySchema>;

export const SendTeamMessageSchema = z.object({
  body: z.string().trim().min(1, 'Escreva a mensagem.').max(TEAM_MESSAGE_MAX, `Até ${TEAM_MESSAGE_MAX} caracteres.`),
});
export type SendTeamMessageInput = z.infer<typeof SendTeamMessageSchema>;

export const TeamChatUnreadSchema = z.object({ unread: z.number().int().min(0) });
export type TeamChatUnread = z.infer<typeof TeamChatUnreadSchema>;
