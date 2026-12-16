/**
 * Aparência do manequim: cores da pele e da roupa e onde cada peça cobre o corpo.
 * A roupa é um campo por vértice (positivo = coberto); a borda é desenhada onde ele passa por zero,
 * por pixel, então fica reta mesmo com a malha simples. A roupa acompanha o corpo em qualquer forma.
 */
import type { MannequinLook } from '@shapeiro/contracts';
import type { Body } from './core';

export const SKIN_HEX: Record<MannequinLook['skin'], string> = {
  MANNEQUIN: '#e6e0d6', LIGHT: '#f1d3bc', MEDIUM_LIGHT: '#ddb08b', MEDIUM: '#c2895f', TAN: '#95603f', DARK: '#5f3b2a',
};
export const CLOTH_HEX: Record<MannequinLook['top'], string> = {
  BLACK: '#1d1f24', CORAL: '#d95838', BLUE: '#2f6f9f', GREEN: '#4f7a2a', LILAC: '#7a6cc9', SAND: '#e3dccf', MUSTARD: '#c9a227',
};

type Vec3 = [number, number, number];
type Piece = { hem: number; neck: number; collar: number; sleeve: number; armhole: boolean };

/** Campo da roupa: [parte de cima, parte de baixo] por vértice, na pose de descanso. */
export function garmentField(body: Body, outfit: MannequinLook['outfit']): Float32Array {
  const R = body.rest;
  const J = (n: string): Vec3 => { const o = body.joint[n]! * 3; return [R[o]!, R[o + 1]!, R[o + 2]!]; };
  const y = (n: string) => J(n)[1];
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const len = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const along = (p: Vec3, a: Vec3, b: Vec3) => {
    const ab: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
    return Math.min(1, Math.max(0, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1] + (p[2] - a[2]) * ab[2]) / l2));
  };
  const Lu = len(J('l-shoulder'), J('l-elbow')), Lf = len(J('l-elbow'), J('l-hand'));
  const Lt = len(J('l-upper-leg'), J('l-knee')), Lc = len(J('l-knee'), J('l-ankle'));
  const shorts = { waist: lerp(y('pelvis'), y('spine-2'), 0.6), hem: 0.45 * Lt };
  const tee: Piece = { hem: y('pelvis') + 0.3, neck: lerp(y('spine-1'), y('l-shoulder'), 0.7), collar: 0.78, sleeve: 0.4 * Lu, armhole: false };
  const tank: Piece = { hem: y('pelvis') + 0.3, neck: lerp(y('spine-1'), y('l-shoulder'), 0.6), collar: 0.85, sleeve: -1, armhole: true };
  const bra: Piece = { hem: lerp(y('spine-2'), y('spine-1'), 0.42), neck: lerp(y('spine-1'), y('l-shoulder'), 0.55), collar: 0.95, sleeve: -1, armhole: true };
  const S: { top: Piece | null; bottom: { waist: number; hem: number } } = {
    TEE_SHORTS: { top: tee, bottom: shorts },
    TANK_SHORTS: { top: tank, bottom: shorts },
    TOP_LEGGINGS: { top: bra, bottom: { waist: lerp(y('pelvis'), y('spine-2'), 0.75), hem: Lt + 0.88 * Lc } },
    SHORTS: { top: null, bottom: shorts },
  }[outfit];
  const neckY = y('neck'), neckZ = J('neck')[2];
  const armX = J('l-shoulder')[0] * 0.62, armY = lerp(y('spine-1'), y('l-shoulder'), 0.3);
  const out = new Float32Array(body.nBody * 2);
  for (let i = 0; i < body.nBody; i += 1) {
    const p: Vec3 = [R[i * 3]!, R[i * 3 + 1]!, R[i * 3 + 2]!];
    const name = body.partNames[body.partOf[i]!]!, side = name.endsWith('_l') ? 'l' : 'r';
    let top = -9, bottom = -9;
    if (name === 'neck') {
      if (S.top && p[1] < neckY) top = S.top.neck - p[1];
    } else if (name === 'torso') {
      if (S.top) {
        const collar = Math.hypot(p[0], p[2] - neckZ) - S.top.collar - Math.max(0, p[2] - neckZ) * 0.25;
        top = Math.min(p[1] - S.top.hem, Math.max(S.top.neck - p[1], collar), neckY - 0.2 - p[1]);
        if (S.top.armhole) top = Math.min(top, armX - Math.abs(p[0]) + Math.max(0, armY - p[1]) * 2);
      }
      bottom = S.bottom.waist - p[1];
    } else if (name.startsWith('upperarm') || name.startsWith('forearm')) {
      const d = name.startsWith('upperarm') ? along(p, J(`${side}-shoulder`), J(`${side}-elbow`)) * Lu
        : Lu + along(p, J(`${side}-elbow`), J(`${side}-hand`)) * Lf;
      if (S.top) top = S.top.sleeve - d;
    } else if (name.startsWith('thigh') || name.startsWith('calf')) {
      const d = name.startsWith('thigh') ? along(p, J(`${side}-upper-leg`), J(`${side}-knee`)) * Lt
        : Lt + along(p, J(`${side}-knee`), J(`${side}-ankle`)) * Lc;
      bottom = S.bottom.hem - d;
    }
    out[i * 2] = top;
    out[i * 2 + 1] = bottom;
  }
  return out;
}
