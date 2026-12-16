import type { ModalityCategory } from '@shapeiro/contracts';

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
/** Segunda-feira da semana da data. */
export function mondayOf(date: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return addDays(date, -((wd + 6) % 7));
}
export function todayInTz(tz?: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
export function nowMinutesInTz(tz?: string): number {
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).split(':').map(Number) as [number, number];
  return h * 60 + m;
}

/** Cor padrão por categoria, quando a modalidade não tem cor própria. */
const CATEGORY_COLOR: Record<ModalityCategory, string> = {
  STRENGTH: '#257de0', POWERLIFTING: '#5b4fd1', CROSSFIT: '#d95838', PILATES: '#c2508f', FUNCTIONAL: '#2f9a6a', MARTIAL_ARTS: '#8a5a2b',
  STUDIO: '#d08a1d', PERSONAL: '#4a6074', AQUATICS: '#1b9bb5', WELLNESS: '#7a9a3a', DANCE: '#e0457b', CUSTOM: '#6b7280',
};
export const COLOR_SWATCHES = ['#257de0', '#d95838', '#2f9a6a', '#5b4fd1', '#c2508f', '#d08a1d', '#1b9bb5', '#e0457b', '#7a9a3a', '#4a6074'];
export function modalityColor(m: { colorHex: string | null; category: ModalityCategory }): string {
  return m.colorHex ?? CATEGORY_COLOR[m.category];
}
