import { describe, expect, it } from 'vitest';
import { defaultMannequinLook, MannequinLookSchema, mannequinEntry } from './mannequin';

describe('manequim', () => {
  it('aparência padrão conforme o sexo e só com as opções conhecidas', () => {
    expect(defaultMannequinLook('FEMALE')).toEqual({ skin: 'MANNEQUIN', outfit: 'TOP_LEGGINGS', top: 'BLUE', bottom: 'BLACK' });
    expect(defaultMannequinLook('MALE').outfit).toBe('TEE_SHORTS');
    expect(defaultMannequinLook(null).outfit).toBe('TEE_SHORTS');
    expect(MannequinLookSchema.safeParse({ ...defaultMannequinLook('MALE'), skin: 'GREEN' }).success).toBe(false);
    expect(MannequinLookSchema.safeParse({ ...defaultMannequinLook('MALE'), extra: 1 }).success).toBe(false);
  });

  it('a avaliação vira entrada do manequim com o % de gordura calculado', () => {
    const entry = mannequinEntry({
      assessedOn: '2026-12-07', sex: 'MALE', heightCm: 174, weightKg: 88.9, measurements: { WAIST: 82.6 },
      composition: { bodyFatPercent: 12.8 },
    } as unknown as Parameters<typeof mannequinEntry>[0]);
    expect(entry).toEqual({ assessedOn: '2026-12-07', sex: 'MALE', heightCm: 174, weightKg: 88.9, bodyFatPercent: 12.8, measurements: { WAIST: 82.6 } });
  });
});
