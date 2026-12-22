import type { PixKeyType } from '@shapeiro/contracts';
import type { StatusTone } from '@shapeiro/ui';

/** Centavos inteiros → "R$ 1.250,00". */
export function formatCents(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/** Lê "1.250,00", "1250,5" ou "1250.50" como centavos inteiros; vazio = 0; inválido = null. */
export function parseMoneyToCents(input: string): number | null {
  const raw = input.trim().replace(/^R\$\s*/, '');
  if (raw === '') return 0;
  let normalized = raw;
  if (raw.includes(',')) normalized = raw.replace(/\./g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const [int, dec = ''] = normalized.split('.');
  return Number(int) * 100 + Number(dec.padEnd(2, '0'));
}

export function centsToInput(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** "2026-03-09" → "09/03/2026". */
export function brDate(date: string | null | undefined): string {
  if (!date) return '—';
  const [y, m, d] = date.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

/** Instante ISO → data no fuso informado (dd/mm/aaaa). */
export function isoToBrDate(iso: string | null | undefined, timeZone?: string): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('pt-BR', { timeZone });
}

/** Data de hoje (YYYY-MM-DD) no fuso informado. */
export function todayIn(timeZone?: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  return parts;
}

export function addDaysTo(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10);
}

/** Soma meses; dia que não existe no mês de chegada vira o último dia (31/01 + 1 mês = 28 ou 29/02). */
export function addMonthsTo(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const last = new Date(Date.UTC(y!, m! + months, 0)).getUTCDate();
  return new Date(Date.UTC(y!, m! - 1 + months, Math.min(d!, last))).toISOString().slice(0, 10);
}

export function daysBetweenInclusive(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000) + 1;
}

export type AccessStatusKey = 'NO_PLAN' | 'ACTIVE' | 'GRACE' | 'PAST_DUE' | 'FROZEN' | 'CANCELED' | 'BLOCKED';

export function accessTone(status: AccessStatusKey): StatusTone {
  switch (status) {
    case 'ACTIVE': return 'positive';
    case 'GRACE':
    case 'FROZEN': return 'warning';
    case 'PAST_DUE':
    case 'BLOCKED': return 'urgent';
    default: return 'neutral';
  }
}

export function onlyDigits(value: string): string {
  return value.replace(/\D/g, '');
}

/** Máscara de exibição para CPF com 11 dígitos. */
export function formatCpf(value: string | null | undefined): string {
  const d = onlyDigits(value ?? '');
  if (d.length !== 11) return value ?? '';
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

/** Chave Pix como a pessoa reconhece; e-mail e aleatória saem como estão. */
export function formatPixKey(type: PixKeyType, key: string): string {
  if (type === 'CPF') return formatCpf(key);
  if (type === 'PHONE') return formatPhone(key);
  return type === 'CNPJ' ? key.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5') : key;
}

/** Telefone brasileiro para exibição: (38) 99100-0000 ou (38) 3221-0000. Outros formatos saem como vieram. */
export function formatPhone(value: string | null | undefined): string {
  const d = onlyDigits(value ?? '').replace(/^55(?=\d{10,11}$)/, '');
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return value ?? '';
}
