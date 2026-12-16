/**
 * CrossFit (Fase 6): WOD do dia, resultados RX/Scale, ranking, benchmarks e cronômetro.
 * As contas (ranking, recorde e cronômetro) ficam aqui para a API e a tela usarem as mesmas.
 */
import { z } from 'zod';
import { EntityIdSchema, IsoDateSchema, IsoDateTimeSchema } from './common';

export const WOD_TYPES = ['FOR_TIME', 'AMRAP', 'EMOM', 'TABATA', 'FREE'] as const;
export const WodTypeSchema = z.enum(WOD_TYPES);
export type WodType = z.infer<typeof WodTypeSchema>;

export const WOD_SCORE_TYPES = ['TIME', 'ROUNDS_REPS', 'REPS', 'LOAD', 'NONE'] as const;
export const WodScoreTypeSchema = z.enum(WOD_SCORE_TYPES);
export type WodScoreType = z.infer<typeof WodScoreTypeSchema>;

export const WOD_DIVISIONS = ['RX', 'SCALED'] as const;
export const WodDivisionSchema = z.enum(WOD_DIVISIONS);
export type WodDivision = z.infer<typeof WodDivisionSchema>;

/** Pontuação padrão de cada formato (o professor pode trocar). */
export const DEFAULT_SCORE_TYPE: Record<WodType, WodScoreType> = {
  FOR_TIME: 'TIME', AMRAP: 'ROUNDS_REPS', EMOM: 'NONE', TABATA: 'REPS', FREE: 'NONE',
};
/** Pontuações que fazem sentido em cada formato. */
export const ALLOWED_SCORE_TYPES: Record<WodType, readonly WodScoreType[]> = {
  FOR_TIME: ['TIME', 'REPS', 'NONE'],
  AMRAP: ['ROUNDS_REPS', 'REPS', 'NONE'],
  EMOM: ['NONE', 'REPS', 'LOAD'],
  TABATA: ['REPS', 'NONE'],
  FREE: ['NONE', 'TIME', 'ROUNDS_REPS', 'REPS', 'LOAD'],
};

/** Nome do benchmark sem acento, caixa ou espaço sobrando: "Fran" e " fran " são o mesmo. */
export function benchmarkKey(name: string): string {
  return name.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');
}

// --- WOD --------------------------------------------------------------------------------------

const seconds = (min: number, max: number) => z.number().int().min(min).max(max).nullable().optional().transform((v) => v ?? null);
const optionalText = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v ? v : null));

export const SaveWodSchema = z.object({
  date: IsoDateSchema,
  title: z.string().trim().min(1, 'Dê um nome ao WOD.').max(80),
  type: WodTypeSchema,
  scoreType: WodScoreTypeSchema,
  /** For Time e livre: tempo limite (opcional). */
  timeCapSeconds: seconds(60, 7200),
  /** AMRAP: duração. */
  durationSeconds: seconds(60, 7200),
  /** EMOM: duração de cada intervalo. */
  intervalSeconds: seconds(10, 600),
  /** EMOM e Tabata: número de rodadas. */
  rounds: seconds(1, 100),
  /** Tabata: trabalho e descanso. */
  workSeconds: seconds(5, 600),
  restSeconds: seconds(0, 600),
  description: z.string().trim().min(1, 'Escreva os movimentos do WOD.').max(4000),
  scaledDescription: optionalText(4000),
  benchmarkName: optionalText(60),
  notes: optionalText(1000),
}).strict().superRefine((wod, ctx) => {
  const issue = (path: string, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
  if (!ALLOWED_SCORE_TYPES[wod.type].includes(wod.scoreType)) issue('scoreType', 'Essa pontuação não combina com o formato do WOD.');
  if (wod.type === 'AMRAP' && wod.durationSeconds === null) issue('durationSeconds', 'Informe a duração do AMRAP.');
  if (wod.type === 'EMOM') {
    if (wod.intervalSeconds === null) issue('intervalSeconds', 'Informe o intervalo do EMOM.');
    if (wod.rounds === null) issue('rounds', 'Informe quantas rodadas.');
  }
  if (wod.type === 'TABATA') {
    if (wod.workSeconds === null) issue('workSeconds', 'Informe o tempo de trabalho.');
    if (wod.restSeconds === null) issue('restSeconds', 'Informe o descanso.');
    if (wod.rounds === null) issue('rounds', 'Informe quantas rodadas.');
  }
}).transform((wod) => ({
  // Só fica o tempo que o formato usa
  ...wod,
  timeCapSeconds: wod.type === 'FOR_TIME' || wod.type === 'FREE' ? wod.timeCapSeconds : null,
  durationSeconds: wod.type === 'AMRAP' ? wod.durationSeconds : null,
  intervalSeconds: wod.type === 'EMOM' ? wod.intervalSeconds : null,
  rounds: wod.type === 'EMOM' || wod.type === 'TABATA' ? wod.rounds : null,
  workSeconds: wod.type === 'TABATA' ? wod.workSeconds : null,
  restSeconds: wod.type === 'TABATA' ? wod.restSeconds : null,
}));
export type SaveWodInput = z.input<typeof SaveWodSchema>;

export const WodListQuerySchema = z.object({ from: IsoDateSchema, to: IsoDateSchema }).refine(
  (q) => q.from <= q.to && (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000 <= 62,
  { message: 'Período de até 62 dias.' },
);

export type WodTimerConfig = Pick<z.output<typeof SaveWodSchema>,
  'type' | 'timeCapSeconds' | 'durationSeconds' | 'intervalSeconds' | 'rounds' | 'workSeconds' | 'restSeconds'>;

// --- Resultados -------------------------------------------------------------------------------

export const SaveWodResultSchema = z.object({
  memberId: EntityIdSchema,
  division: WodDivisionSchema,
  timeSeconds: z.number().int().min(1).max(7200).nullable().optional().transform((v) => v ?? null),
  /** For Time não terminado dentro do tempo limite: vale as repetições feitas. */
  capped: z.boolean().optional().default(false),
  rounds: z.number().int().min(0).max(999).nullable().optional().transform((v) => v ?? null),
  reps: z.number().int().min(0).max(9999).nullable().optional().transform((v) => v ?? null),
  loadKg: z.number().positive().max(1000).refine((v) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6, 'Use no máximo 2 casas decimais.')
    .nullable().optional().transform((v) => v ?? null),
  notes: optionalText(500),
}).strict();
export type SaveWodResultInput = z.input<typeof SaveWodResultSchema>;
type ResultInput = z.output<typeof SaveWodResultSchema>;

/** Placar mínimo usado no ranking e no recorde. */
export interface WodScore {
  division: WodDivision;
  timeSeconds: number | null;
  capped: boolean;
  rounds: number | null;
  reps: number | null;
  loadKg: number | null;
}

/** Confere o resultado contra a pontuação do WOD. Devolve os problemas (vazio = ok). */
export function resultIssues(scoreType: WodScoreType, timeCapSeconds: number | null, r: ResultInput): Array<{ field: string; message: string }> {
  const issues: Array<{ field: string; message: string }> = [];
  const need = (field: keyof ResultInput, message: string) => { if (r[field] === null) issues.push({ field, message }); };
  switch (scoreType) {
    case 'TIME':
      if (r.capped) {
        if (timeCapSeconds === null) issues.push({ field: 'capped', message: 'Este WOD não tem tempo limite.' });
        need('reps', 'Informe as repetições feitas até o tempo limite.');
      } else {
        need('timeSeconds', 'Informe o tempo.');
        if (r.timeSeconds !== null && timeCapSeconds !== null && r.timeSeconds > timeCapSeconds) {
          issues.push({ field: 'timeSeconds', message: 'Tempo acima do limite: marque "não terminou" e informe as repetições.' });
        }
      }
      break;
    case 'ROUNDS_REPS': need('rounds', 'Informe as rodadas completas.'); break;
    case 'REPS': need('reps', 'Informe as repetições.'); break;
    case 'LOAD': need('loadKg', 'Informe a carga.'); break;
    default: break;
  }
  return issues;
}

/** Guarda só o que a pontuação usa (o resto vira null). */
export function normalizeResult(scoreType: WodScoreType, r: ResultInput): Omit<WodScore, 'division'> {
  const base = { timeSeconds: null, capped: false, rounds: null, reps: null, loadKg: null };
  switch (scoreType) {
    case 'TIME': return r.capped ? { ...base, capped: true, reps: r.reps } : { ...base, timeSeconds: r.timeSeconds };
    case 'ROUNDS_REPS': return { ...base, rounds: r.rounds, reps: r.reps ?? 0 };
    case 'REPS': return { ...base, reps: r.reps };
    case 'LOAD': return { ...base, loadKg: r.loadKg };
    default: return base;
  }
}

/** Negativo = `a` é melhor. Só o placar, sem olhar a categoria. */
export function compareScore(scoreType: WodScoreType, a: WodScore, b: WodScore): number {
  switch (scoreType) {
    case 'TIME':
      if (a.capped !== b.capped) return a.capped ? 1 : -1;
      return a.capped ? (b.reps ?? 0) - (a.reps ?? 0) : (a.timeSeconds ?? Infinity) - (b.timeSeconds ?? Infinity);
    case 'ROUNDS_REPS': return (b.rounds ?? 0) - (a.rounds ?? 0) || (b.reps ?? 0) - (a.reps ?? 0);
    case 'REPS': return (b.reps ?? 0) - (a.reps ?? 0);
    case 'LOAD': return (b.loadKg ?? 0) - (a.loadKg ?? 0);
    default: return 0;
  }
}

/** RX na frente de Scale; dentro da categoria, pelo placar. */
export function compareResult(scoreType: WodScoreType, a: WodScore, b: WodScore): number {
  if (a.division !== b.division) return a.division === 'RX' ? -1 : 1;
  return compareScore(scoreType, a, b);
}

/** Ordena e numera (empate divide a posição: 1, 1, 3). Sem pontuação, todos ficam sem posição. */
export function rankResults<T extends WodScore>(scoreType: WodScoreType, items: T[]): Array<T & { rank: number | null }> {
  const sorted = [...items].sort((a, b) => compareResult(scoreType, a, b));
  if (scoreType === 'NONE') return sorted.map((item) => ({ ...item, rank: null }));
  return sorted.map((item, i) => {
    let first = i;
    while (first > 0 && compareResult(scoreType, sorted[first - 1]!, item) === 0) first -= 1;
    return { ...item, rank: first + 1 };
  });
}

export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** Placar em texto: "4:32", "CAP + 45 reps", "12 + 8", "150 reps", "100 kg", "Feito". */
export function formatScore(scoreType: WodScoreType, s: Omit<WodScore, 'division'>): string {
  switch (scoreType) {
    case 'TIME': return s.capped ? `CAP + ${s.reps ?? 0} reps` : s.timeSeconds === null ? '—' : formatClock(s.timeSeconds);
    case 'ROUNDS_REPS': return `${s.rounds ?? 0} + ${s.reps ?? 0}`;
    case 'REPS': return `${s.reps ?? 0} reps`;
    case 'LOAD': return s.loadKg === null ? '—' : `${s.loadKg.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} kg`;
    default: return 'Feito';
  }
}

export const WodResultSchema = z.object({
  id: EntityIdSchema,
  wodId: EntityIdSchema,
  memberId: EntityIdSchema,
  memberName: z.string(),
  division: WodDivisionSchema,
  timeSeconds: z.number().int().nullable(),
  capped: z.boolean(),
  rounds: z.number().int().nullable(),
  reps: z.number().int().nullable(),
  loadKg: z.number().nullable(),
  score: z.string(),
  rank: z.number().int().nullable(),
  /** Benchmark: melhor marca do aluno até aquele dia, na mesma categoria, batendo uma anterior. */
  isPr: z.boolean(),
  /** Benchmark: primeira vez que o aluno faz. */
  firstTime: z.boolean(),
  notes: z.string().nullable(),
  createdAt: IsoDateTimeSchema,
});
export type WodResult = z.infer<typeof WodResultSchema>;

const WodBaseSchema = z.object({
  id: EntityIdSchema,
  date: IsoDateSchema,
  title: z.string(),
  type: WodTypeSchema,
  scoreType: WodScoreTypeSchema,
  timeCapSeconds: z.number().int().nullable(),
  durationSeconds: z.number().int().nullable(),
  intervalSeconds: z.number().int().nullable(),
  rounds: z.number().int().nullable(),
  workSeconds: z.number().int().nullable(),
  restSeconds: z.number().int().nullable(),
  description: z.string(),
  scaledDescription: z.string().nullable(),
  benchmarkName: z.string().nullable(),
  notes: z.string().nullable(),
  resultCount: z.number().int(),
  createdByName: z.string().nullable(),
  updatedAt: IsoDateTimeSchema,
});
export const WodListItemSchema = WodBaseSchema;
export type WodListItem = z.infer<typeof WodListItemSchema>;
export const WodListResponseSchema = z.object({ items: z.array(WodListItemSchema), timezone: z.string(), today: IsoDateSchema });
export type WodListResponse = z.infer<typeof WodListResponseSchema>;

export const BenchmarkBestSchema = z.object({
  memberId: EntityIdSchema,
  memberName: z.string(),
  division: WodDivisionSchema,
  score: z.string(),
  date: IsoDateSchema,
  rank: z.number().int().nullable(),
});
export const WodDetailSchema = WodBaseSchema.extend({
  results: z.array(WodResultSchema),
  /** Benchmark: melhor marca de cada aluno em todas as vezes que a academia fez (até 20). */
  benchmarkBoard: z.array(BenchmarkBestSchema),
  /** Vezes que a academia já fez este benchmark. */
  benchmarkTimes: z.number().int(),
});
export type WodDetail = z.infer<typeof WodDetailSchema>;

export const MemberWodHistorySchema = z.object({
  benchmarks: z.array(z.object({
    name: z.string(),
    scoreType: WodScoreTypeSchema,
    best: z.string(),
    bestDivision: WodDivisionSchema,
    bestDate: IsoDateSchema,
    times: z.number().int(),
  })),
  recent: z.array(z.object({
    wodId: EntityIdSchema,
    date: IsoDateSchema,
    title: z.string(),
    benchmarkName: z.string().nullable(),
    division: WodDivisionSchema,
    score: z.string(),
    rank: z.number().int().nullable(),
    participants: z.number().int(),
    isPr: z.boolean(),
  })),
});
export type MemberWodHistory = z.infer<typeof MemberWodHistorySchema>;

// --- Cronômetro -------------------------------------------------------------------------------

export const WOD_TIMER_LEAD_MS = 10_000;

export interface WodTimerState {
  phase: 'countdown' | 'work' | 'rest' | 'done';
  /** O que o relógio grande mostra (ms): contagem regressiva ou progressiva conforme o formato. */
  displayMs: number;
  /** true quando o relógio grande conta para baixo. */
  countsDown: boolean;
  round: number | null;
  totalRounds: number | null;
  /** Tempo de WOD decorrido (sem a contagem inicial). */
  elapsedMs: number;
  /** Duração total do WOD (null = sem fim definido). */
  totalMs: number | null;
}

/** Duração total do WOD em ms (null = sem fim definido, ex.: For Time sem tempo limite). */
export function wodTotalMs(c: WodTimerConfig): number | null {
  switch (c.type) {
    case 'AMRAP': return (c.durationSeconds ?? 0) * 1000;
    case 'EMOM': return (c.intervalSeconds ?? 0) * (c.rounds ?? 0) * 1000;
    case 'TABATA': return ((c.workSeconds ?? 0) + (c.restSeconds ?? 0)) * (c.rounds ?? 0) * 1000 - (c.restSeconds ?? 0) * 1000;
    default: return c.timeCapSeconds ? c.timeCapSeconds * 1000 : null;
  }
}

/**
 * Estado do cronômetro em um instante. `sinceStartMs` conta desde o "iniciar", incluindo os 10 s
 * de contagem inicial. Tabata termina no fim do último trabalho (sem o último descanso).
 */
export function wodTimer(c: WodTimerConfig, sinceStartMs: number): WodTimerState {
  const totalMs = wodTotalMs(c);
  if (sinceStartMs < WOD_TIMER_LEAD_MS) {
    return { phase: 'countdown', displayMs: WOD_TIMER_LEAD_MS - sinceStartMs, countsDown: true, round: null, totalRounds: c.rounds, elapsedMs: 0, totalMs };
  }
  const t = sinceStartMs - WOD_TIMER_LEAD_MS;
  const done = totalMs !== null && t >= totalMs;
  const elapsedMs = done ? totalMs! : t;
  switch (c.type) {
    case 'AMRAP':
      return { phase: done ? 'done' : 'work', displayMs: totalMs! - elapsedMs, countsDown: true, round: null, totalRounds: null, elapsedMs, totalMs };
    case 'EMOM': {
      const interval = (c.intervalSeconds ?? 60) * 1000;
      const rounds = c.rounds ?? 1;
      if (done) return { phase: 'done', displayMs: 0, countsDown: true, round: rounds, totalRounds: rounds, elapsedMs, totalMs };
      return { phase: 'work', displayMs: interval - (t % interval), countsDown: true, round: Math.floor(t / interval) + 1, totalRounds: rounds, elapsedMs, totalMs };
    }
    case 'TABATA': {
      const work = (c.workSeconds ?? 20) * 1000;
      const cycle = work + (c.restSeconds ?? 10) * 1000;
      const rounds = c.rounds ?? 8;
      if (done) return { phase: 'done', displayMs: 0, countsDown: true, round: rounds, totalRounds: rounds, elapsedMs, totalMs };
      const pos = t % cycle;
      const round = Math.floor(t / cycle) + 1;
      return pos < work
        ? { phase: 'work', displayMs: work - pos, countsDown: true, round, totalRounds: rounds, elapsedMs, totalMs }
        : { phase: 'rest', displayMs: cycle - pos, countsDown: true, round, totalRounds: rounds, elapsedMs, totalMs };
    }
    default:
      return { phase: done ? 'done' : 'work', displayMs: elapsedMs, countsDown: false, round: null, totalRounds: null, elapsedMs, totalMs };
  }
}

// --- Benchmarks prontos -----------------------------------------------------------------------

export interface BenchmarkPreset {
  name: string;
  type: WodType;
  scoreType: WodScoreType;
  timeCapSeconds?: number;
  durationSeconds?: number;
  description: string;
  scaledDescription: string;
}

/** Benchmarks clássicos para preencher o formulário. Cargas masculino/feminino. */
export const BENCHMARK_PRESETS: readonly BenchmarkPreset[] = [
  { name: 'Fran', type: 'FOR_TIME', scoreType: 'TIME', timeCapSeconds: 600,
    description: '21-15-9 repetições de:\nThruster (43/30 kg)\nPull-up',
    scaledDescription: '21-15-9 repetições de:\nThruster (30/20 kg)\nPull-up com elástico ou ring row' },
  { name: 'Grace', type: 'FOR_TIME', scoreType: 'TIME', timeCapSeconds: 600,
    description: '30 clean and jerks (61/43 kg)', scaledDescription: '30 clean and jerks (43/30 kg)' },
  { name: 'Isabel', type: 'FOR_TIME', scoreType: 'TIME', timeCapSeconds: 600,
    description: '30 snatches (61/43 kg)', scaledDescription: '30 power snatches (43/30 kg)' },
  { name: 'Diane', type: 'FOR_TIME', scoreType: 'TIME', timeCapSeconds: 600,
    description: '21-15-9 repetições de:\nDeadlift (102/70 kg)\nHandstand push-up',
    scaledDescription: '21-15-9 repetições de:\nDeadlift (70/48 kg)\nPike push-up ou HSPU com abmat' },
  { name: 'Elizabeth', type: 'FOR_TIME', scoreType: 'TIME', timeCapSeconds: 900,
    description: '21-15-9 repetições de:\nSquat clean (61/43 kg)\nRing dip',
    scaledDescription: '21-15-9 repetições de:\nPower clean (43/30 kg)\nDip no banco' },
  { name: 'Helen', type: 'FOR_TIME', scoreType: 'TIME', timeCapSeconds: 1200,
    description: '3 rounds:\n400 m de corrida\n21 kettlebell swings (24/16 kg)\n12 pull-ups',
    scaledDescription: '3 rounds:\n400 m de corrida\n21 kettlebell swings (16/12 kg)\n12 ring rows' },
  { name: 'Annie', type: 'FOR_TIME', scoreType: 'TIME', timeCapSeconds: 900,
    description: '50-40-30-20-10 repetições de:\nDouble-under\nSit-up',
    scaledDescription: '50-40-30-20-10 repetições de:\nSingle-under (o dobro)\nSit-up' },
  { name: 'Karen', type: 'FOR_TIME', scoreType: 'TIME', timeCapSeconds: 1200,
    description: '150 wall balls (9/6 kg)', scaledDescription: '100 wall balls (6/4 kg)' },
  { name: 'Jackie', type: 'FOR_TIME', scoreType: 'TIME', timeCapSeconds: 1200,
    description: '1.000 m de remo\n50 thrusters (20/15 kg)\n30 pull-ups',
    scaledDescription: '1.000 m de remo\n50 thrusters (15/10 kg)\n30 ring rows' },
  { name: 'Murph', type: 'FOR_TIME', scoreType: 'TIME', timeCapSeconds: 4200,
    description: '1,6 km de corrida\n100 pull-ups\n200 push-ups\n300 air squats\n1,6 km de corrida\n(colete de 9/6 kg; pode particionar)',
    scaledDescription: 'Metade: 800 m de corrida, 50 ring rows, 100 push-ups, 150 air squats, 800 m de corrida, sem colete' },
  { name: 'Cindy', type: 'AMRAP', scoreType: 'ROUNDS_REPS', durationSeconds: 1200,
    description: 'AMRAP 20 min:\n5 pull-ups\n10 push-ups\n15 air squats',
    scaledDescription: 'AMRAP 20 min:\n5 ring rows\n10 push-ups no joelho ou na caixa\n15 air squats' },
] as const;
