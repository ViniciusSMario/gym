import { z } from 'zod';

/**
 * Cabeçalhos HTTP padronizados da plataforma Shapeiro.
 * O contexto de organização vem sempre da sessão/JWT autenticada no servidor.
 * A unidade ativa opcional é enviada via `x-unit-id` e validada contra a organização do usuário.
 */
export const TENANT_HEADERS = {
  UNIT_ID: 'x-unit-id',
  REQUEST_ID: 'x-request-id',
  IDEMPOTENCY_KEY: 'idempotency-key',
} as const;

export const EntityIdSchema = z.string().min(1).max(64);
export type EntityId = z.infer<typeof EntityIdSchema>;

export const SlugSchema = z
  .string()
  .min(2)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug deve conter apenas letras minúsculas, números e hifens');
export type Slug = z.infer<typeof SlugSchema>;

export const IsoDateTimeSchema = z.string().datetime({ offset: true });
export type IsoDateTime = z.infer<typeof IsoDateTimeSchema>;

export const IsoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data deve estar no formato YYYY-MM-DD');
export type IsoDate = z.infer<typeof IsoDateSchema>;

export const HexColorSchema = z
  .string()
  .regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, 'Cor hexadecimal inválida (ex.: #d95838)');
export type HexColor = z.infer<typeof HexColorSchema>;

/** Assets externos usam HTTPS; arquivos locais usam caminhos a partir da raiz. */
export function isSafeAssetUrl(value: string): boolean {
  if (!value || /[\s\\\u0000-\u001f\u007f]/.test(value)) return false;

  if (value.startsWith('/')) {
    // Rejeita autoridades externas, traversal e separadores/controles codificados.
    // Uma única decodificação deve ser suficiente (não aceita escape duplo).
    try {
      const decoded = decodeURIComponent(value);
      if (decoded.startsWith('//') || /[%\\\s\u0000-\u001f\u007f]/.test(decoded)) return false;
      const pathname = decoded.split(/[?#]/, 1)[0]!;
      return !pathname.split('/').some((segment) => segment === '.' || segment === '..');
    } catch {
      return false;
    }
  }

  if (!/^https:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
}

export const SafeAssetUrlSchema = z.string().max(2048).refine(
  isSafeAssetUrl,
  'URL inválida: utilize https:// ou caminho relativo seguro a partir da raiz (/...).',
);
export type SafeAssetUrl = z.infer<typeof SafeAssetUrlSchema>;

export const StorageDriverSchema = z.enum(['LOCAL', 'S3']);
export type StorageDriver = z.infer<typeof StorageDriverSchema>;

/**
 * Valores monetários sempre em centavos inteiros (ADR-002).
 */
export const MoneyCentsSchema = z.number().int();
export type MoneyCents = z.infer<typeof MoneyCentsSchema>;

export const NonNegativeMoneyCentsSchema = z.number().int().min(0);
export type NonNegativeMoneyCents = z.infer<typeof NonNegativeMoneyCentsSchema>;

export const PaginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;

export const PaginatedMetaSchema = z.object({
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  totalItems: z.number().int().min(0),
  totalPages: z.number().int().min(0),
});
export type PaginatedMeta = z.infer<typeof PaginatedMetaSchema>;

export const HealthStatusSchema = z.enum(['ok', 'degraded', 'down']);
export type HealthStatus = z.infer<typeof HealthStatusSchema>;

export const HealthCheckResponseSchema = z.object({
  status: HealthStatusSchema,
  service: z.string().min(1),
  version: z.string().min(1),
  timestamp: IsoDateTimeSchema,
  checks: z.object({
    database: z.enum(['up', 'down', 'skipped']),
    redis: z.enum(['up', 'down', 'skipped']),
  }),
});
export type HealthCheckResponse = z.infer<typeof HealthCheckResponseSchema>;
