/**
 * Datas de negócio no fuso da unidade (BUSINESS-RULES §4), sem dependências externas.
 * Uma "data de negócio" é uma string YYYY-MM-DD no calendário do fuso informado.
 */

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const formatterCache = new Map<string, Intl.DateTimeFormat>();
function partsFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    formatterCache.set(timeZone, formatter);
  }
  return formatter;
}

function zonedParts(instant: Date, timeZone: string) {
  const parts = Object.fromEntries(
    partsFormatter(timeZone).formatToParts(instant).map((p) => [p.type, p.value]),
  ) as Record<string, string>;
  return {
    year: Number(parts.year), month: Number(parts.month), day: Number(parts.day),
    hour: Number(parts.hour), minute: Number(parts.minute), second: Number(parts.second),
  };
}

/** Diferença (ms) entre o relógio local do fuso e UTC no instante dado. */
function offsetMs(instant: Date, timeZone: string): number {
  const p = zonedParts(instant, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

export function assertValidTimeZone(timeZone: string): void {
  partsFormatter(timeZone);
}

/** Data de negócio (YYYY-MM-DD) de um instante no fuso. */
export function businessDateOf(instant: Date, timeZone: string): string {
  const p = zonedParts(instant, timeZone);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

function parseDate(date: string): { y: number; m: number; d: number } {
  const match = DATE_RE.exec(date);
  if (!match) throw new Error(`Data de negócio inválida: ${date}`);
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
}

function formatDate(y: number, m: number, d: number): string {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toISOString().slice(0, 10);
}

/** Converte data + segundo do dia no fuso em instante UTC (trata horário de verão). */
export function zonedInstant(date: string, secondOfDay: number, timeZone: string): Date {
  const { y, m, d } = parseDate(date);
  const guess = Date.UTC(y, m - 1, d, 0, 0, 0) + secondOfDay * 1000;
  let result = guess - offsetMs(new Date(guess), timeZone);
  const corrected = guess - offsetMs(new Date(result), timeZone);
  if (corrected !== result) result = corrected;
  return new Date(result);
}

/** Instante do fim de validade da data (padrão 23:59:59 no fuso). */
export function expiryInstant(date: string, timeZone: string, expirySecondOfDay = 86399): Date {
  return zonedInstant(date, expirySecondOfDay, timeZone);
}

export function startOfBusinessDay(date: string, timeZone: string): Date {
  return zonedInstant(date, 0, timeZone);
}

export function addDays(date: string, days: number): string {
  const { y, m, d } = parseDate(date);
  return formatDate(y, m, d + days);
}

/** Dias corridos de `from` até `to` (to - from). */
export function diffDays(from: string, to: string): number {
  const a = parseDate(from);
  const b = parseDate(to);
  return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86_400_000);
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Soma meses mantendo o dia de cobrança; dia 29/30/31 em mês curto vira o último dia (§4).
 * Com `clamp` falso, o excedente transborda para o mês seguinte (comportamento do calendário).
 */
export function addMonths(date: string, months: number, billingDay?: number, clamp = true): string {
  const { y, m, d } = parseDate(date);
  const targetDay = billingDay ?? d;
  const totalMonths = (y * 12 + (m - 1)) + months;
  const ty = Math.floor(totalMonths / 12);
  const tm = (totalMonths % 12) + 1;
  const last = daysInMonth(ty, tm);
  if (clamp) return formatDate(ty, tm, Math.min(targetDay, last));
  return formatDate(ty, tm, targetDay);
}

/** Idade completa em anos numa data de negócio. */
export function ageOn(birthDate: string, onDate: string): number {
  const b = parseDate(birthDate);
  const o = parseDate(onDate);
  let age = o.y - b.y;
  if (o.m < b.m || (o.m === b.m && o.d < b.d)) age -= 1;
  return age;
}

/** Converte uma coluna @db.Date (meia-noite UTC) em data de negócio. */
export function dateColumnToBusinessDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

/** Converte data de negócio em valor para coluna @db.Date. */
export function businessDateToDateColumn(date: string): Date {
  const { y, m, d } = parseDate(date);
  return new Date(Date.UTC(y, m - 1, d));
}

/** Hora (0–23) do instante no fuso informado. */
export function businessHourOf(instant: Date, timeZone: string): number {
  return zonedParts(instant, timeZone).hour;
}

/** Minutos desde 00:00 (0–1439) do instante no fuso informado. */
export function businessMinutesOf(instant: Date, timeZone: string): number {
  const p = zonedParts(instant, timeZone);
  return p.hour * 60 + p.minute;
}
