/**
 * Núcleo do manequim 3D: monta o corpo a partir das deformações do MakeHuman (CC0, ver
 * public/mannequin/LICENSE.txt) e ajusta a forma às medidas da avaliação física.
 * Funções puras, sem three.js: o componente só desenha o que sai daqui (e os testes rodam no Node).
 *
 * Unidades: a malha está em decímetros e as medidas em centímetros. O corpo é sempre reescalado
 * para a altura do aluno, então só as proporções da malha importam.
 */
import type { AssessmentSex, BodyRegion, MannequinEntry } from '@shapeiro/contracts';

type Vec3 = [number, number, number];
type Vec2 = [number, number];

export interface BodyMeta {
  nBody: number;
  joints: string[];
  parts: string[];
  quant: number;
  positions: number;
  indices: number;
  nTris: number;
  partOf: number;
  targets: Array<{ name: string; count: number; idx: number; delta: number }>;
}

export interface Body {
  nBody: number;
  nAll: number;
  quant: number;
  rest: Float32Array;
  index: Uint16Array;
  partOf: Uint8Array;
  partNames: string[];
  joint: Record<string, number>;
  targets: Map<string, { idx: Uint16Array; delta: Int16Array }>;
  siteTris: Record<FitSite, Uint16Array>;
}

/** Pontos de medida que o manequim ajusta (o braço usa a medida relaxada). */
export const FIT_SITES = [
  'NECK', 'SHOULDERS', 'CHEST', 'WAIST', 'ABDOMEN', 'HIPS', 'ARM_RELAXED_RIGHT', 'ARM_RELAXED_LEFT',
  'FOREARM_RIGHT', 'FOREARM_LEFT', 'THIGH_RIGHT', 'THIGH_LEFT', 'CALF_RIGHT', 'CALF_LEFT',
] as const;
export type FitSite = (typeof FIT_SITES)[number];

/** Região do corpo (do contrato) → ponto que a fita mostra nela. */
export const REGION_FIT_SITE: Record<BodyRegion, FitSite> = {
  NECK: 'NECK', SHOULDERS: 'SHOULDERS', CHEST: 'CHEST', WAIST: 'WAIST', ABDOMEN: 'ABDOMEN', HIPS: 'HIPS',
  UPPER_ARM_RIGHT: 'ARM_RELAXED_RIGHT', UPPER_ARM_LEFT: 'ARM_RELAXED_LEFT', FOREARM_RIGHT: 'FOREARM_RIGHT', FOREARM_LEFT: 'FOREARM_LEFT',
  THIGH_RIGHT: 'THIGH_RIGHT', THIGH_LEFT: 'THIGH_LEFT', CALF_RIGHT: 'CALF_RIGHT', CALF_LEFT: 'CALF_LEFT',
};

export interface Shape {
  sex: AssessmentSex;
  heightCm: number;
  /** 0..1, 0,5 = médio. */
  muscle: number;
  weight: number;
  /** Quanto da diferença de uma região é gordura (1) ou músculo (0). */
  fatShare: number;
  controls: Partial<Record<FitSite, number>>;
  /** Posição da fita nas faixas (cintura, quadril, panturrilha...), decidida uma vez. */
  levels: Partial<Record<FitSite, number>>;
}

export interface FitResult {
  shape: Shape;
  positions: Float32Array;
  /** Medida da avaliação × medida do manequim, em cm. */
  report: Partial<Record<FitSite, { target: number; got: number }>>;
}

// --- leitura do pacote -------------------------------------------------------------------------

export function parseBody(meta: BodyMeta, buf: ArrayBuffer): Body {
  const nAll = meta.nBody + meta.joints.length;
  const targets = new Map<string, { idx: Uint16Array; delta: Int16Array }>();
  for (const t of meta.targets) {
    targets.set(t.name, { idx: new Uint16Array(buf, t.idx, t.count), delta: new Int16Array(buf, t.delta, t.count * 3) });
  }
  const index = new Uint16Array(buf, meta.indices, meta.nTris * 3);
  const partOf = new Uint8Array(buf, meta.partOf, meta.nBody);
  const partId = Object.fromEntries(meta.parts.map((p, i) => [p, i]));
  const siteTris = {} as Record<FitSite, Uint16Array>;
  for (const site of FIT_SITES) {
    const allowed = new Set(SITES[site].parts.map((p) => partId[p]));
    const list: number[] = [];
    for (let i = 0; i < index.length; i += 3) {
      const a = index[i]!, b = index[i + 1]!, c = index[i + 2]!;
      if (allowed.has(partOf[a]) && allowed.has(partOf[b]) && allowed.has(partOf[c])) list.push(a, b, c);
    }
    siteTris[site] = Uint16Array.from(list);
  }
  return {
    nBody: meta.nBody, nAll, quant: meta.quant, targets, index, partOf, partNames: meta.parts,
    rest: new Float32Array(buf, meta.positions, nAll * 3),
    joint: Object.fromEntries(meta.joints.map((j, k) => [j, meta.nBody + k])),
    siteTris,
  };
}

// --- forma -------------------------------------------------------------------------------------

/**
 * Deformações movidas por cada ponto de medida. "M" e "F" são as versões músculo e gordura da
 * mesma região, misturadas pelo % de gordura. No MakeHuman "r-" é o lado direito do corpo (x < 0).
 */
const CONTROLS: Record<FitSite, Array<[string, number | 'M' | 'F']>> = {
  NECK: [['neck', 1]],
  SHOULDERS: [['shoulders', 1], ['vshape', 0.7]],
  CHEST: [['chest', 1], ['pectoral', 'M']],
  WAIST: [['waist', 1]],
  ABDOMEN: [['belly', 1]],
  HIPS: [['hips', 1], ['buttocks', 0.6]],
  ARM_RELAXED_RIGHT: [['r-upperarm-muscle', 'M'], ['r-upperarm-fat', 'F']],
  ARM_RELAXED_LEFT: [['l-upperarm-muscle', 'M'], ['l-upperarm-fat', 'F']],
  FOREARM_RIGHT: [['r-lowerarm-muscle', 'M'], ['r-lowerarm-fat', 'F']],
  FOREARM_LEFT: [['l-lowerarm-muscle', 'M'], ['l-lowerarm-fat', 'F']],
  THIGH_RIGHT: [['r-upperleg-muscle', 'M'], ['r-upperleg-fat', 'F']],
  THIGH_LEFT: [['l-upperleg-muscle', 'M'], ['l-upperleg-fat', 'F']],
  CALF_RIGHT: [['r-lowerleg-muscle', 'M'], ['r-lowerleg-fat', 'F']],
  CALF_LEFT: [['l-lowerleg-muscle', 'M'], ['l-lowerleg-fat', 'F']],
};

const LEVELS = ['min', 'average', 'max'] as const;
function tri(v: number): Record<(typeof LEVELS)[number], number> {
  return v < 0.5 ? { min: (0.5 - v) * 2, average: 1 - (0.5 - v) * 2, max: 0 } : { min: 0, average: 1 - (v - 0.5) * 2, max: (v - 0.5) * 2 };
}

function controlPieces(site: FitSite, value: number, fatShare: number): Array<[string, number]> {
  if (Math.abs(value) < 1e-5) return [];
  const sign = value > 0 ? '+' : '-';
  const out: Array<[string, number]> = [];
  for (const [name, k] of CONTROLS[site]) {
    const factor = k === 'M' ? 1 - fatShare : k === 'F' ? fatShare : k;
    const w = Math.abs(value) * factor;
    if (w > 1e-6) out.push([name + sign, w]);
  }
  return out;
}

/** Peso de cada deformação para uma forma. */
export function targetWeights(shape: Shape): Record<string, number> {
  const g = shape.sex === 'FEMALE' ? 'female' : 'male';
  const out: Record<string, number> = { [`base-${g}`]: 1 };
  const M = tri(shape.muscle), W = tri(shape.weight);
  for (const m of LEVELS) for (const w of LEVELS) if (M[m] * W[w] > 1e-6) out[`macro-${g}-${m}muscle-${w}weight`] = M[m] * W[w];
  for (const site of FIT_SITES) {
    for (const [name, k] of controlPieces(site, shape.controls[site] ?? 0, shape.fatShare)) out[name] = (out[name] ?? 0) + k;
  }
  return out;
}

function addTarget(body: Body, name: string, w: number, out: Float32Array): void {
  const t = body.targets.get(name);
  if (!t) throw new Error(`Deformação desconhecida: ${name}`);
  const s = w * body.quant, { idx, delta } = t;
  for (let i = 0; i < idx.length; i += 1) {
    const o = idx[i]! * 3, d = i * 3;
    out[o] = out[o]! + delta[d]! * s;
    out[o + 1] = out[o + 1]! + delta[d + 1]! * s;
    out[o + 2] = out[o + 2]! + delta[d + 2]! * s;
  }
}

/** Posições (corpo e juntas) de uma forma. */
export function compose(body: Body, shape: Shape, out: Float32Array = new Float32Array(body.nAll * 3)): Float32Array {
  out.set(body.rest);
  for (const [name, w] of Object.entries(targetWeights(shape))) addTarget(body, name, w, out);
  return out;
}

function setControl(body: Body, P: Float32Array, shape: Shape, site: FitSite, value: number): void {
  for (const [name, w] of controlPieces(site, shape.controls[site] ?? 0, shape.fatShare)) addTarget(body, name, -w, P);
  for (const [name, w] of controlPieces(site, value, shape.fatShare)) addTarget(body, name, w, P);
  shape.controls[site] = value;
}

export function meshBounds(body: Body, P: Float32Array): { minY: number; height: number } {
  let lo = Infinity, hi = -Infinity;
  for (let i = 1; i < body.nBody * 3; i += 3) { const y = P[i]!; if (y < lo) lo = y; if (y > hi) hi = y; }
  return { minY: lo, height: hi - lo };
}

/** Forma no meio do caminho entre duas avaliações (t de 0 a 1). */
export function lerpShape(a: Shape, b: Shape, t: number): Shape {
  const mix = (x: number, y: number) => x + (y - x) * t;
  const controls: Shape['controls'] = {}, levels: Shape['levels'] = {};
  for (const site of FIT_SITES) {
    if (a.controls[site] !== undefined || b.controls[site] !== undefined) controls[site] = mix(a.controls[site] ?? 0, b.controls[site] ?? 0);
    const la = a.levels[site], lb = b.levels[site];
    if (la !== undefined || lb !== undefined) levels[site] = mix(la ?? lb ?? 0, lb ?? la ?? 0);
  }
  return { sex: b.sex, heightCm: mix(a.heightCm, b.heightCm), muscle: mix(a.muscle, b.muscle), weight: mix(a.weight, b.weight),
    fatShare: mix(a.fatShare, b.fatShare), controls, levels };
}

// --- fita métrica ------------------------------------------------------------------------------

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const jointY = (b: Body, P: Float32Array, j: string) => P[b.joint[j]! * 3 + 1]!;
const jointAt = (b: Body, P: Float32Array, j: string): Vec3 => { const o = b.joint[j]! * 3; return [P[o]!, P[o + 1]!, P[o + 2]!]; };

type SiteDef = { parts: string[] } & (
  | { kind: 'h'; y: (b: Body, P: Float32Array) => number; maxX?: (b: Body, P: Float32Array) => number }
  | { kind: 'hmax'; range: (b: Body, P: Float32Array) => [number, number] }
  | { kind: 'limb'; a: string; b: string; t: [number, number] }
);

/**
 * Onde a fita passa. "h": plano horizontal numa altura; "hmax": a maior volta numa faixa
 * (quadril); "limb": plano perpendicular ao osso, numa fração dele (ou a maior volta numa faixa).
 */
const SITES: Record<FitSite, SiteDef> = {
  NECK: { parts: ['neck'], kind: 'h', y: (b, P) => lerp(jointY(b, P, 'neck'), jointY(b, P, 'head'), 0.22) },
  // com os braços abertos, a fita dos ombros para na largura do deltoide
  SHOULDERS: { parts: ['torso', 'neck', 'upperarm_l', 'upperarm_r'], kind: 'h', y: (b, P) => lerp(jointY(b, P, 'l-shoulder'), jointY(b, P, 'l-elbow'), 0.12),
    maxX: (b, P) => P[b.joint['l-shoulder']! * 3]! + 0.4 },
  CHEST: { parts: ['torso'], kind: 'h', y: (b, P) => lerp(jointY(b, P, 'spine-2'), jointY(b, P, 'spine-1'), 0.65) },
  // OMS: no meio entre a última costela e a crista do quadril (acima do umbigo)
  WAIST: { parts: ['torso'], kind: 'h', y: (b, P) => lerp(jointY(b, P, 'pelvis'), jointY(b, P, 'spine-2'), 0.8) },
  ABDOMEN: { parts: ['torso'], kind: 'h', y: (b, P) => lerp(jointY(b, P, 'pelvis'), jointY(b, P, 'spine-2'), 0.55) },
  HIPS: { parts: ['torso'], kind: 'hmax', range: (b, P) => [jointY(b, P, 'l-upper-leg') - 0.3, jointY(b, P, 'pelvis') + 0.45] },
  ARM_RELAXED_RIGHT: { parts: ['upperarm_r'], kind: 'limb', a: 'r-shoulder', b: 'r-elbow', t: [0.5, 0.5] },
  ARM_RELAXED_LEFT: { parts: ['upperarm_l'], kind: 'limb', a: 'l-shoulder', b: 'l-elbow', t: [0.5, 0.5] },
  FOREARM_RIGHT: { parts: ['forearm_r'], kind: 'limb', a: 'r-elbow', b: 'r-hand', t: [0.15, 0.45] },
  FOREARM_LEFT: { parts: ['forearm_l'], kind: 'limb', a: 'l-elbow', b: 'l-hand', t: [0.15, 0.45] },
  THIGH_RIGHT: { parts: ['thigh_r'], kind: 'limb', a: 'r-upper-leg', b: 'r-knee', t: [0.4, 0.4] },
  THIGH_LEFT: { parts: ['thigh_l'], kind: 'limb', a: 'l-upper-leg', b: 'l-knee', t: [0.4, 0.4] },
  CALF_RIGHT: { parts: ['calf_r'], kind: 'limb', a: 'r-knee', b: 'r-ankle', t: [0.2, 0.45] },
  CALF_LEFT: { parts: ['calf_l'], kind: 'limb', a: 'l-knee', b: 'l-ankle', t: [0.2, 0.45] },
};

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: Vec3): Vec3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

export interface Tape { perimeter: number; ring: Vec3[]; level?: number }

/** Corta os triângulos com o plano e devolve o contorno convexo (a fita esticada por fora). */
function slice(P: Float32Array, tris: Uint16Array, origin: Vec3, normal: Vec3, radial: number, maxX: number): Tape {
  const u = norm(cross(Math.abs(normal[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], normal)), v = cross(normal, u);
  const pts: Vec2[] = [];
  const d = (i: number) => (P[i * 3]! - origin[0]) * normal[0] + (P[i * 3 + 1]! - origin[1]) * normal[1] + (P[i * 3 + 2]! - origin[2]) * normal[2];
  const push = (i: number, j: number, di: number, dj: number) => {
    const t = di / (di - dj);
    const x = P[i * 3]! + (P[j * 3]! - P[i * 3]!) * t - origin[0];
    const y = P[i * 3 + 1]! + (P[j * 3 + 1]! - P[i * 3 + 1]!) * t - origin[1];
    const z = P[i * 3 + 2]! + (P[j * 3 + 2]! - P[i * 3 + 2]!) * t - origin[2];
    pts.push([x * u[0] + y * u[1] + z * u[2], x * v[0] + y * v[1] + z * v[2]]);
  };
  for (let k = 0; k < tris.length; k += 3) {
    const a = tris[k]!, b = tris[k + 1]!, c = tris[k + 2]!;
    const da = d(a), db = d(b), dc = d(c);
    if ((da > 0) !== (db > 0)) push(a, b, da, db);
    if ((db > 0) !== (dc > 0)) push(b, c, db, dc);
    if ((dc > 0) !== (da > 0)) push(c, a, dc, da);
  }
  let kept = pts;
  if (radial && pts.length > 8) {
    // o plano do braço/perna também corta pedaços vizinhos: fica só o que está perto do osso
    const r = pts.map(([x, y]) => Math.hypot(x, y)).sort((a, b) => a - b);
    const cutoff = r[Math.floor(r.length / 2)]! * radial;
    kept = pts.filter(([x, y]) => Math.hypot(x, y) <= cutoff);
  }
  if (maxX) kept = kept.map(([x, y]): Vec2 => [Math.max(-maxX, Math.min(maxX, x)), y]);
  const hull = convexHull(kept);
  let perimeter = 0;
  hull.forEach((p, i) => { const q = hull[(i + 1) % hull.length]!; perimeter += Math.hypot(q[0] - p[0], q[1] - p[1]); });
  const ring = hull.map(([x, y]): Vec3 => [origin[0] + u[0] * x + v[0] * y, origin[1] + u[1] * x + v[1] * y, origin[2] + u[2] * x + v[2] * y]);
  return { perimeter, ring };
}

function convexHull(points: Vec2[]): Vec2[] {
  if (points.length < 3) return points;
  const p = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o: Vec2, a: Vec2, b: Vec2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Vec2[] = [], upper: Vec2[] = [];
  for (const q of p) { while (lower.length >= 2 && turn(lower.at(-2)!, lower.at(-1)!, q) <= 0) lower.pop(); lower.push(q); }
  for (let i = p.length - 1; i >= 0; i -= 1) { const q = p[i]!; while (upper.length >= 2 && turn(upper.at(-2)!, upper.at(-1)!, q) <= 0) upper.pop(); upper.push(q); }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** Maior volta numa faixa: 7 amostras e um refinamento em volta da melhor. */
function widest(f: (s: number) => Tape): Tape {
  let best = f(0), bestS = 0;
  for (let i = 1; i <= 6; i += 1) { const r = f(i / 6); if (r.perimeter > best.perimeter) { best = r; bestS = i / 6; } }
  for (const ds of [-1 / 18, 1 / 18, -1 / 36, 1 / 36]) {
    const s = Math.min(1, Math.max(0, bestS + ds)), r = f(s);
    if (r.perimeter > best.perimeter) { best = r; bestS = s; }
  }
  return { ...best, level: bestS };
}

/** Mede um ponto (unidades da malha). Com `level`, mede sempre na mesma posição (a fita não "pula"). */
export function measureSite(body: Body, P: Float32Array, site: FitSite, level?: number): Tape {
  const def = SITES[site], tris = body.siteTris[site];
  const radial = def.kind === 'limb' || site === 'NECK' ? 1.6 : 0;
  if (def.kind === 'h') {
    const z = site === 'NECK' ? P[body.joint.neck! * 3 + 2]! : 0;
    return slice(P, tris, [0, def.y(body, P), z], [0, 1, 0], radial, def.maxX ? def.maxX(body, P) : 0);
  }
  if (def.kind === 'hmax') {
    const [lo, hi] = def.range(body, P);
    const f = (t: number) => slice(P, tris, [0, lerp(lo, hi, t), 0], [0, 1, 0], 0, 0);
    return level === undefined ? widest(f) : { ...f(level), level };
  }
  const a = jointAt(body, P, def.a), b = jointAt(body, P, def.b), axis = norm(sub(b, a)), len = Math.hypot(...sub(b, a));
  const atT = (t: number) => slice(P, tris, [a[0] + axis[0] * len * t, a[1] + axis[1] * len * t, a[2] + axis[2] * len * t], axis, radial, 0);
  const [t0, t1] = def.t;
  if (t0 === t1) return atT(t0);
  const f = (s: number) => atT(lerp(t0, t1, s));
  return level === undefined ? widest(f) : { ...f(level), level };
}

export function girthCm(body: Body, P: Float32Array, site: FitSite, heightCm: number, height: number, level?: number): number {
  return measureSite(body, P, site, level).perimeter * heightCm / height;
}

// --- ajuste às medidas -------------------------------------------------------------------------

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const LIMIT = 2;
const MACRO_SITES: FitSite[] = ['CHEST', 'WAIST', 'ABDOMEN', 'HIPS', 'ARM_RELAXED_RIGHT', 'THIGH_RIGHT', 'CALF_RIGHT', 'NECK'];
/** Regiões grandes primeiro: as de depois mexem pouco nas de antes. */
const FIT_ORDER: FitSite[] = ['SHOULDERS', 'CHEST', 'HIPS', 'ABDOMEN', 'WAIST', 'NECK', 'ARM_RELAXED_RIGHT', 'ARM_RELAXED_LEFT',
  'FOREARM_RIGHT', 'FOREARM_LEFT', 'THIGH_RIGHT', 'THIGH_LEFT', 'CALF_RIGHT', 'CALF_LEFT'];
const TORSO: FitSite[] = ['SHOULDERS', 'CHEST', 'HIPS', 'ABDOMEN', 'WAIST', 'NECK'];
const DEFAULT_HEIGHT: Record<AssessmentSex, number> = { MALE: 173, FEMALE: 161 };

/**
 * Ajusta o manequim a uma avaliação:
 * 1) musculatura pelo índice de massa magra (FFMI), se houver % de gordura;
 * 2) peso geral pela média das voltas (ou pelo IMC, se houver poucas medidas);
 * 3) cada ponto de medida ajustado à fita, em passadas;
 * 4) o tronco termina num ajuste conjunto (cintura, abdômen e quadril se influenciam).
 */
export function fitEntry(body: Body, e: Pick<MannequinEntry, 'sex' | 'heightCm' | 'weightKg' | 'bodyFatPercent' | 'measurements'>): FitResult {
  const male = e.sex !== 'FEMALE';
  const heightCm = e.heightCm ?? DEFAULT_HEIGHT[e.sex];
  const h = heightCm / 100;
  const bf = e.bodyFatPercent;
  const fatShare = bf === null ? 0.5 : clamp(male ? (bf - 8) / 22 : (bf - 16) / 24, 0, 1);
  const ffmi = bf === null || e.weightKg === null ? null : (e.weightKg * (1 - bf / 100)) / (h * h);
  const muscle = ffmi === null ? 0.5 : clamp(male ? 0.5 + (ffmi - 20) / 10 : 0.5 + (ffmi - 16) / 9, 0, 1);
  const shape: Shape = { sex: male ? 'MALE' : 'FEMALE', heightCm, muscle, weight: 0.5, fatShare, controls: {}, levels: {} };
  const measures: Partial<Record<FitSite, number>> = {};
  for (const site of FIT_SITES) { const v = e.measurements[site]; if (v !== undefined && v > 0) measures[site] = v; }
  const P = new Float32Array(body.nAll * 3);

  const macroSites = MACRO_SITES.filter((s) => measures[s]);
  if (macroSites.length >= 3) {
    const err = (w: number) => {
      shape.weight = w;
      compose(body, shape, P);
      const H = meshBounds(body, P).height;
      return macroSites.reduce((t, s) => t + Math.log(girthCm(body, P, s, heightCm, H) / measures[s]!) ** 2, 0);
    };
    const g = (Math.sqrt(5) - 1) / 2;
    let lo = 0, hi = 1, x1 = hi - g * (hi - lo), x2 = lo + g * (hi - lo), f1 = err(x1), f2 = err(x2);
    for (let i = 0; i < 14; i += 1) {
      if (f1 < f2) { hi = x2; x2 = x1; f2 = f1; x1 = hi - g * (hi - lo); f1 = err(x1); }
      else { lo = x1; x1 = x2; f1 = f2; x2 = lo + g * (hi - lo); f2 = err(x2); }
    }
    shape.weight = (lo + hi) / 2;
  } else if (e.weightKg !== null) {
    shape.weight = clamp(0.5 + (e.weightKg / (h * h) - 22) / 16, 0, 1);
  }
  compose(body, shape, P);

  const H = meshBounds(body, P).height;
  // a posição da fita (quadril, antebraço, panturrilha) é decidida uma vez, como na avaliação real
  for (const site of FIT_SITES) { const l = measureSite(body, P, site).level; if (l !== undefined) shape.levels[site] = l; }
  const girth = (site: FitSite) => girthCm(body, P, site, heightCm, H, shape.levels[site]);

  for (let pass = 0; pass < 5; pass += 1) {
    for (const site of FIT_ORDER) {
      const target = measures[site];
      if (!target) continue;
      const at = (v: number) => { setControl(body, P, shape, site, v); return girth(site); };
      let v0 = shape.controls[site] ?? 0, g0 = at(v0);
      if (Math.abs(g0 - target) < 0.05) continue;
      let v1 = clamp(v0 + (target > g0 ? 0.25 : -0.25), -LIMIT, LIMIT), g1 = at(v1);
      for (let i = 0; i < 6 && Math.abs(g1 - target) > 0.05; i += 1) {
        const slope = (g1 - g0) / (v1 - v0 || 1e-6);
        if (Math.abs(slope) < 1e-3) break;
        const v2 = clamp(v1 + (target - g1) / slope, -LIMIT, LIMIT);
        if (Math.abs(v2 - v1) < 1e-4) break;
        v0 = v1; g0 = g1; v1 = v2; g1 = at(v1);
      }
    }
  }

  // tronco: Newton nas medidas juntas (jacobiano numérico)
  const torso = TORSO.filter((s) => measures[s]);
  for (let it = 0; it < 4 && torso.length; it += 1) {
    const now = torso.map(girth);
    const r = torso.map((s, i) => measures[s]! - now[i]!);
    if (Math.max(...r.map(Math.abs)) < 0.1) break;
    const J = torso.map(() => new Array<number>(torso.length).fill(0));
    torso.forEach((site, j) => {
      const v = shape.controls[site] ?? 0, step = v > LIMIT - 0.1 ? -0.05 : 0.05;
      setControl(body, P, shape, site, v + step);
      torso.forEach((other, i) => { J[i]![j] = (girth(other) - now[i]!) / step; });
      setControl(body, P, shape, site, v);
    });
    const dv = solve(J, r);
    if (!dv) break;
    torso.forEach((site, j) => setControl(body, P, shape, site, clamp((shape.controls[site] ?? 0) + dv[j]!, -LIMIT, LIMIT)));
  }

  const report: FitResult['report'] = {};
  for (const site of FIT_SITES) { const target = measures[site]; if (target) report[site] = { target, got: girth(site) }; }
  return { shape, positions: P, report };
}

/** Resolve A x = b (eliminação de Gauss com pivô parcial); null se for singular. */
function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length, M = A.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < n; c += 1) {
    let p = c;
    for (let r = c + 1; r < n; r += 1) if (Math.abs(M[r]![c]!) > Math.abs(M[p]![c]!)) p = r;
    if (Math.abs(M[p]![c]!) < 1e-9) return null;
    [M[c], M[p]] = [M[p]!, M[c]!];
    for (let r = c + 1; r < n; r += 1) {
      const f = M[r]![c]! / M[c]![c]!;
      for (let k = c; k <= n; k += 1) M[r]![k] = M[r]![k]! - f * M[c]![k]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r -= 1) {
    let s = M[r]![n]!;
    for (let k = r + 1; k < n; k += 1) s -= M[r]![k]! * x[k]!;
    x[r] = s / M[r]![r]!;
  }
  return x;
}

// --- região tocada -----------------------------------------------------------------------------

const PART_REGION: Record<string, BodyRegion | null> = {
  neck: 'NECK', upperarm_r: 'UPPER_ARM_RIGHT', upperarm_l: 'UPPER_ARM_LEFT', forearm_r: 'FOREARM_RIGHT', forearm_l: 'FOREARM_LEFT',
  thigh_r: 'THIGH_RIGHT', thigh_l: 'THIGH_LEFT', calf_r: 'CALF_RIGHT', calf_l: 'CALF_LEFT',
};
const TORSO_REGIONS: Array<[BodyRegion, FitSite]> = [['SHOULDERS', 'SHOULDERS'], ['CHEST', 'CHEST'], ['WAIST', 'WAIST'], ['ABDOMEN', 'ABDOMEN'], ['HIPS', 'HIPS']];

/** Altura de cada fita do tronco, para saber que região do tronco foi tocada. */
export function torsoHeights(body: Body, P: Float32Array, shape: Shape): Array<[BodyRegion, number]> {
  return TORSO_REGIONS.map(([region, site]) => {
    const ring = measureSite(body, P, site, shape.levels[site]).ring;
    return [region, ring.reduce((s, p) => s + p[1], 0) / Math.max(1, ring.length)];
  });
}

/** Região do corpo de um vértice (cabeça, mãos e pés não têm medida: null). */
export function regionOfVertex(body: Body, P: Float32Array, vertex: number, heights: Array<[BodyRegion, number]>): BodyRegion | null {
  const part = body.partNames[body.partOf[vertex]!]!;
  if (part !== 'torso') return PART_REGION[part] ?? null;
  const y = P[vertex * 3 + 1]!;
  let best: BodyRegion | null = null, dist = Infinity;
  for (const [region, h] of heights) if (Math.abs(h - y) < dist) { dist = Math.abs(h - y); best = region; }
  return best;
}
