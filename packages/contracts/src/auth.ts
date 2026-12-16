import { z } from 'zod';
import { IsoDateTimeSchema, SlugSchema } from './common';
import { SessionUserSchema } from './session';

export const LoginRequestSchema = z.object({
  email: z.string().trim().toLowerCase().email('E-mail inválido'),
  password: z.string().min(8, 'Senha deve ter pelo menos 8 caracteres').max(128),
  /**
   * Opcional quando o mesmo e-mail existir em mais de uma organização.
   */
  organizationSlug: SlugSchema.optional(),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const AuthTokensSchema = z.object({
  tokenType: z.literal('Bearer'),
  accessToken: z.string().min(1),
  accessTokenExpiresAt: IsoDateTimeSchema,
  /** No navegador, o token é entregue somente em cookie HttpOnly, sem este campo no JSON. */
  refreshToken: z.string().min(1).optional(),
  refreshTokenExpiresAt: IsoDateTimeSchema,
});
export type AuthTokens = z.infer<typeof AuthTokensSchema>;

export const LoginResponseSchema = z.object({
  tokens: AuthTokensSchema,
  user: SessionUserSchema,
});
export type LoginResponse = z.infer<typeof LoginResponseSchema>;

export const RefreshTokenRequestSchema = z.object({
  refreshToken: z.string().min(1, 'Refresh token é obrigatório'),
});
export type RefreshTokenRequest = z.infer<typeof RefreshTokenRequestSchema>;

export const RefreshTokenResponseSchema = z.object({
  tokens: AuthTokensSchema,
  user: SessionUserSchema,
});
export type RefreshTokenResponse = z.infer<typeof RefreshTokenResponseSchema>;

export const LogoutRequestSchema = z.object({
  refreshToken: z.string().min(1).optional(),
  revokeAllSessions: z.boolean().default(false),
});
export type LogoutRequest = z.infer<typeof LogoutRequestSchema>;

export const LogoutResponseSchema = z.object({
  success: z.literal(true),
});
export type LogoutResponse = z.infer<typeof LogoutResponseSchema>;

/** Qualquer pessoa da equipe troca a própria senha (confirma a atual). O dono continua podendo redefinir a de alguém. */
export const ChangeOwnPasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Informe a senha atual').max(128),
  newPassword: z.string().min(8, 'A nova senha precisa de pelo menos 8 caracteres').max(128),
}).strict().refine((v) => v.newPassword !== v.currentPassword, { message: 'A nova senha precisa ser diferente da atual.', path: ['newPassword'] });
export type ChangeOwnPasswordInput = z.infer<typeof ChangeOwnPasswordSchema>;
