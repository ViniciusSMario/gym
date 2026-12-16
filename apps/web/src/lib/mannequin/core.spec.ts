import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compose, fitEntry, lerpShape, meshBounds, parseBody, regionOfVertex, torsoHeights, type BodyMeta } from './core';
import { garmentField } from './look';

const dir = join(__dirname, '../../../public/mannequin');
const raw = readFileSync(join(dir, 'body.bin'));
const body = parseBody(JSON.parse(readFileSync(join(dir, 'body.json'), 'utf8')) as BodyMeta, raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));

// Avaliações da base de demonstração (Henrique, 1ª e última; Larissa, 1ª)
const henrique = (weightKg: number, bodyFatPercent: number, m: Record<string, number>) => ({ sex: 'MALE' as const, heightCm: 174, weightKg, bodyFatPercent, measurements: m });
const H1 = henrique(94, 17, { HIPS: 98, NECK: 39, CHEST: 102, WAIST: 89, ABDOMEN: 93, CALF_LEFT: 37.6, SHOULDERS: 118, CALF_RIGHT: 38, THIGH_LEFT: 55.5, THIGH_RIGHT: 56,
  FOREARM_LEFT: 28.7, FOREARM_RIGHT: 29, ARM_FLEXED_LEFT: 34.2, ARM_FLEXED_RIGHT: 34.7, ARM_RELAXED_LEFT: 31.8, ARM_RELAXED_RIGHT: 32.2 });
const H4 = henrique(88.9, 12.8, { HIPS: 98, NECK: 39, CHEST: 104.5, WAIST: 82.6, ABDOMEN: 86.6, CALF_LEFT: 37.6, SHOULDERS: 121.1, CALF_RIGHT: 38, THIGH_LEFT: 54.3,
  THIGH_RIGHT: 54.8, FOREARM_LEFT: 28.7, FOREARM_RIGHT: 29, ARM_RELAXED_LEFT: 32.1, ARM_RELAXED_RIGHT: 32.5 });
const L1 = { sex: 'FEMALE' as const, heightCm: 158, weightKg: 65, bodyFatPercent: 27.4, measurements: { HIPS: 100, NECK: 33, CHEST: 92, WAIST: 86, ABDOMEN: 90, CALF_LEFT: 34.8,
  SHOULDERS: 104, CALF_RIGHT: 35, THIGH_LEFT: 56.3, THIGH_RIGHT: 56.8, FOREARM_LEFT: 23.8, FOREARM_RIGHT: 24, ARM_RELAXED_LEFT: 27.8, ARM_RELAXED_RIGHT: 28.2 } };

const worst = (r: ReturnType<typeof fitEntry>['report']) => Math.max(...Object.values(r).map((x) => Math.abs(x.got - x.target)));

describe('manequim — ajuste às medidas', () => {
  it('cada medida do manequim fica a menos de 1 cm da fita (homem e mulher)', () => {
    for (const e of [H1, H4, L1]) {
      const fit = fitEntry(body, e);
      expect(Object.keys(fit.report)).toHaveLength(14);
      expect(worst(fit.report)).toBeLessThan(1);
    }
  });

  it('a forma recomposta do zero é a mesma do ajuste e tem a altura do aluno', () => {
    const fit = fitEntry(body, H4);
    const again = compose(body, fit.shape);
    let diff = 0;
    for (let i = 0; i < again.length; i += 1) diff = Math.max(diff, Math.abs(again[i]! - fit.positions[i]!));
    expect(diff).toBeLessThan(1e-4);
    expect(meshBounds(body, again).height).toBeGreaterThan(15);
  });

  it('sem medidas usa o IMC; sem altura usa uma altura padrão', () => {
    const fit = fitEntry(body, { sex: 'FEMALE', heightCm: null, weightKg: 80, bodyFatPercent: null, measurements: {} });
    expect(fit.shape.heightCm).toBe(161);
    expect(fit.shape.weight).toBeGreaterThan(0.6);
    expect(fit.report).toEqual({});
  });

  it('o meio do caminho entre duas avaliações fica entre as duas', () => {
    const a = fitEntry(body, H1).shape, b = fitEntry(body, H4).shape;
    const mid = lerpShape(a, b, 0.5);
    expect(mid.controls.WAIST).toBeCloseTo(((a.controls.WAIST ?? 0) + (b.controls.WAIST ?? 0)) / 2, 6);
    expect(lerpShape(a, b, 1).weight).toBeCloseTo(b.weight, 6);
  });

  it('tocar no corpo acha a região: tronco pela altura da fita, braço e perna pela parte', () => {
    const fit = fitEntry(body, H4), heights = torsoHeights(body, fit.positions, fit.shape);
    const find = (part: string) => body.partNames.indexOf(part);
    const firstOf = (part: string) => body.partOf.findIndex((p) => p === find(part));
    expect(regionOfVertex(body, fit.positions, firstOf('upperarm_r'), heights)).toBe('UPPER_ARM_RIGHT');
    expect(regionOfVertex(body, fit.positions, firstOf('calf_l'), heights)).toBe('CALF_LEFT');
    expect(regionOfVertex(body, fit.positions, firstOf('head'), heights)).toBeNull();
    const torso = Array.from(body.partOf.keys()).filter((i) => body.partOf[i] === find('torso'));
    const regions = new Set(torso.map((i) => regionOfVertex(body, fit.positions, i, heights)));
    expect([...regions].sort()).toEqual(['ABDOMEN', 'CHEST', 'HIPS', 'SHOULDERS', 'WAIST']);
  });

  it('a roupa cobre o tronco e deixa cabeça, mãos e pés de fora', () => {
    const field = garmentField(body, 'TEE_SHORTS');
    const covered = (part: string) => {
      const id = body.partNames.indexOf(part);
      const vs = Array.from(body.partOf.keys()).filter((i) => body.partOf[i] === id);
      return vs.filter((i) => field[i * 2]! > 0 || field[i * 2 + 1]! > 0).length / vs.length;
    };
    expect(covered('torso')).toBeGreaterThan(0.85);
    expect(covered('head')).toBe(0);
    expect(covered('hand_r')).toBe(0);
    expect(covered('foot_l')).toBe(0);
    expect(covered('calf_r')).toBe(0);
    expect(garmentField(body, 'TOP_LEGGINGS').length).toBe(body.nBody * 2);
  });
});
