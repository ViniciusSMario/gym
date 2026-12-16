import { z } from 'zod';
import { IsoDateTimeSchema } from './common';

export const API_ERROR_CODES = [
  'VALIDATION_ERROR',
  'UNAUTHORIZED',
  'INVALID_CREDENTIALS',
  'TOKEN_EXPIRED',
  'TOKEN_INVALID',
  'TOKEN_REVOKED',
  'FORBIDDEN',
  'PERMISSION_DENIED',
  'TENANT_ACCESS_DENIED',
  'UNIT_ACCESS_DENIED',
  'MODULE_DISABLED',
  'NOT_FOUND',
  'CONFLICT',
  'IDEMPOTENCY_CONFLICT',
  'RATE_LIMITED',
  'INTERNAL_ERROR',
  'SERVICE_UNAVAILABLE',
] as const;

export const ApiErrorCodeSchema = z.enum(API_ERROR_CODES);
export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

export const FieldErrorSchema = z.object({
  field: z.string().min(1),
  code: z.string().min(1),
  message: z.string().min(1),
});
export type FieldError = z.infer<typeof FieldErrorSchema>;

export const ApiErrorBodySchema = z.object({
  code: ApiErrorCodeSchema,
  message: z.string().min(1),
  statusCode: z.number().int().min(400).max(599),
  requestId: z.string().min(1),
  timestamp: IsoDateTimeSchema,
  path: z.string().min(1),
  details: z.array(FieldErrorSchema).optional(),
});
export type ApiErrorBody = z.infer<typeof ApiErrorBodySchema>;

/**
 * Envelope padrão de erro para todas as respostas >= 400 da API Shapeiro.
 */
export const ApiErrorEnvelopeSchema = z.object({
  error: ApiErrorBodySchema,
});
export type ApiErrorEnvelope = z.infer<typeof ApiErrorEnvelopeSchema>;

export function createApiErrorEnvelope(input: Omit<ApiErrorBody, 'timestamp'> & { timestamp?: string }): ApiErrorEnvelope {
  return ApiErrorEnvelopeSchema.parse({
    error: {
      ...input,
      timestamp: input.timestamp ?? new Date().toISOString(),
    },
  });
}
