import { formatClock, type WodListItem } from '@shapeiro/contracts';
import { ptBR } from '../../i18n';
import { fillTemplate } from '../../lib/i18n-format';

const copy = ptBR.ops.crossfit;

/** "For Time · cap 10:00", "AMRAP 20:00", "EMOM 12 × 1:00", "Tabata 8 × 20/10". */
export function wodSummary(w: Pick<WodListItem, 'type' | 'timeCapSeconds' | 'durationSeconds' | 'intervalSeconds' | 'rounds' | 'workSeconds' | 'restSeconds'>): string {
  switch (w.type) {
    case 'AMRAP': return fillTemplate(copy.summary.amrap, { time: formatClock(w.durationSeconds ?? 0) });
    case 'EMOM': return fillTemplate(copy.summary.emom, { rounds: w.rounds ?? 0, time: formatClock(w.intervalSeconds ?? 0) });
    case 'TABATA': return fillTemplate(copy.summary.tabata, { rounds: w.rounds ?? 0, work: w.workSeconds ?? 0, rest: w.restSeconds ?? 0 });
    default: {
      const label = copy.type[w.type];
      return w.timeCapSeconds ? `${label}${fillTemplate(copy.summary.cap, { time: formatClock(w.timeCapSeconds) })}` : label;
    }
  }
}

/**
 * Tempo digitado → segundos. "12:30" = 12 min 30 s. Sem ":" o número vale na unidade do campo
 * (minutos no tempo limite e na duração; segundos no intervalo, trabalho e descanso).
 * Vazio → null; inválido → NaN (a API devolve a mensagem).
 */
export function parseClock(text: string, unit: 'min' | 's'): number | null {
  const clean = text.trim().replace(',', '.');
  if (!clean) return null;
  if (clean.includes(':')) {
    const [m, s] = clean.split(':');
    if (!/^\d+$/.test(m ?? '') || !/^\d{1,2}$/.test(s ?? '') || Number(s) > 59) return Number.NaN;
    return Number(m) * 60 + Number(s);
  }
  const n = Number(clean);
  return Number.isFinite(n) ? Math.round(unit === 'min' ? n * 60 : n) : Number.NaN;
}

/** Segundos → texto para o campo ("10:00"; segundos puros nos campos em segundos). */
export function clockText(seconds: number | null, unit: 'min' | 's'): string {
  if (seconds === null) return '';
  return unit === 's' ? String(seconds) : formatClock(seconds);
}

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
export const weekdayOf = (iso: string) => WEEKDAYS[new Date(`${iso}T12:00:00Z`).getUTCDay()]!;
export function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export const mondayOfIso = (iso: string) => addDaysIso(iso, -((new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7));
