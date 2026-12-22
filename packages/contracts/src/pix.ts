/**
 * Pix da academia: chave, "copia e cola" e QR com valor (BR Code estático do Banco Central).
 * Não passa por intermediário: o dinheiro cai na conta da chave e a recepção confere e dá baixa.
 */
import { z } from 'zod';
import { isValidCnpj, isValidCpf } from './documents-br';

export const PIX_KEY_TYPES = ['CNPJ', 'CPF', 'PHONE', 'EMAIL', 'RANDOM'] as const;
export const PixKeyTypeSchema = z.enum(PIX_KEY_TYPES);
export type PixKeyType = z.infer<typeof PixKeyTypeSchema>;

const KEY_ERRORS: Record<PixKeyType, string> = {
  CNPJ: 'CNPJ inválido. Confira os 14 caracteres.',
  CPF: 'CPF inválido. Confira os 11 números.',
  PHONE: 'Celular inválido. Digite com DDD, ex.: (11) 91234-5678.',
  EMAIL: 'E-mail inválido.',
  RANDOM: 'Chave aleatória inválida. Copie do app do banco, com os traços.',
};

/** Chave no formato que o banco espera, ou nulo quando não é uma chave válida daquele tipo. */
export function normalizePixKey(type: PixKeyType, raw: string): string | null {
  const text = raw.trim();
  if (type === 'CPF') {
    const cpf = text.replace(/\D/g, '');
    return isValidCpf(cpf) ? cpf : null;
  }
  if (type === 'CNPJ') {
    const cnpj = text.replace(/[^0-9a-z]/gi, '').toUpperCase();
    return isValidCnpj(cnpj) ? cnpj : null;
  }
  if (type === 'PHONE') {
    let digits = text.replace(/\D/g, '').replace(/^0+/, '');
    if (digits.startsWith('55') && digits.length >= 12) digits = digits.slice(2);
    return /^[1-9]{2}(9\d{8}|[2-5]\d{7})$/.test(digits) ? `+55${digits}` : null;
  }
  if (type === 'EMAIL') {
    const email = text.toLowerCase();
    return email.length <= 77 && z.string().email().safeParse(email).success ? email : null;
  }
  const uuid = text.toLowerCase();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(uuid) ? uuid : null;
}

export const PixSettingsSchema = z.object({
  keyType: PixKeyTypeSchema,
  key: z.string().min(1).max(77),
  /** Nome que o aluno confere no app do banco antes de confirmar. */
  receiverName: z.string().min(1),
  city: z.string().min(1),
});
export type PixSettings = z.infer<typeof PixSettingsSchema>;
/** Nulo = academia ainda não cadastrou a chave; o app do aluno segue só com "pague na recepção". */
export const PixSettingsResponseSchema = z.object({ pix: PixSettingsSchema.nullable() });
export type PixSettingsResponse = z.infer<typeof PixSettingsResponseSchema>;

export const SavePixSettingsSchema = z.object({
  keyType: PixKeyTypeSchema,
  key: z.string().trim().min(1, 'Digite a chave Pix.').max(120),
  receiverName: z.string().trim().min(2, 'Digite o nome de quem recebe.').max(60),
  city: z.string().trim().min(2, 'Digite a cidade.').max(60),
}).strict().transform((value, ctx) => {
  const key = normalizePixKey(value.keyType, value.key);
  if (!key) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['key'], message: KEY_ERRORS[value.keyType] });
    return z.NEVER;
  }
  return { ...value, key };
});
export type SavePixSettingsInput = z.input<typeof SavePixSettingsSchema>;

/** O padrão só aceita letra sem acento e corta no tamanho do campo. */
const plain = (text: string, max: number) =>
  text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 .\-&/]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
const field = (id: string, value: string) => `${id}${String(value.length).padStart(2, '0')}${value}`;

/** CRC-16/CCITT-FALSE, exigido no fim do código. */
export function crc16(text: string): string {
  let crc = 0xffff;
  for (let i = 0; i < text.length; i += 1) {
    crc ^= text.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/** "Copia e cola" com o valor da cobrança. O mesmo texto vira o QR Code. */
export function buildPixCode(input: { key: string; receiverName: string; city: string; amountCents?: number; reference?: string }): string {
  // O identificador só aceita letras e números, até 25; sem um válido, o padrão manda "***"
  const reference = input.reference && /^[A-Za-z0-9]{1,25}$/.test(input.reference) ? input.reference : '***';
  const body = [
    field('00', '01'),
    field('26', field('00', 'br.gov.bcb.pix') + field('01', input.key)),
    field('52', '0000'),
    field('53', '986'),
    input.amountCents === undefined ? '' : field('54', (input.amountCents / 100).toFixed(2)),
    field('58', 'BR'),
    field('59', plain(input.receiverName, 25) || 'ACADEMIA'),
    field('60', plain(input.city, 15) || 'BRASIL'),
    field('62', field('05', reference)),
  ].join('');
  return `${body}6304${crc16(`${body}6304`)}`;
}

/** Chave para mostrar sem expor inteira (histórico e avisos). */
export function maskPixKey(key: string): string {
  return key.length <= 6 ? '•••' : `${key.slice(0, 3)}•••${key.slice(-3)}`;
}
