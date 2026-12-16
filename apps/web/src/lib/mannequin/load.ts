/** Carrega o pacote do corpo uma vez por página e guarda os ajustes já feitos. */
import type { MannequinEntry } from '@shapeiro/contracts';
import { fitEntry, parseBody, type Body, type BodyMeta, type FitResult } from './core';

let pending: Promise<Body> | null = null;

export function loadBody(): Promise<Body> {
  pending ??= (async () => {
    const [metaRes, binRes] = await Promise.all([fetch('/mannequin/body.json'), fetch('/mannequin/body.bin')]);
    if (!metaRes.ok || !binRes.ok) throw new Error('mannequin-load');
    return parseBody((await metaRes.json()) as BodyMeta, await binRes.arrayBuffer());
  })();
  pending.catch(() => { pending = null; });
  return pending;
}

type FitInput = Pick<MannequinEntry, 'sex' | 'heightCm' | 'weightKg' | 'bodyFatPercent' | 'measurements'>;
const cache = new Map<string, FitResult>();

/** Ajuste de uma avaliação (cerca de 0,1 s); a mesma avaliação não é ajustada duas vezes. */
export function fitCached(body: Body, e: FitInput): FitResult {
  const key = JSON.stringify([e.sex, e.heightCm, e.weightKg, e.bodyFatPercent, Object.entries(e.measurements).sort()]);
  let hit = cache.get(key);
  if (!hit) {
    hit = fitEntry(body, e);
    if (cache.size > 64) cache.delete(cache.keys().next().value!);
    cache.set(key, hit);
  }
  return hit;
}
