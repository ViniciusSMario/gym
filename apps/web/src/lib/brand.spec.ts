import { afterEach, describe, expect, it, vi } from 'vitest';
import { brandAssetSrc, brandColorVars, readableOn, toBrand } from './brand';

const NONE = { name: null, tagline: null, logoUrl: null, iconUrl: null, primaryColor: null };

describe('marca da academia', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetModules(); });

  it('usa o nome do produto enquanto a academia não existe', () => {
    expect(toBrand(NONE).name.length).toBeGreaterThan(0);
    expect(toBrand({ ...NONE, name: 'Academia Força' }).name).toBe('Academia Força');
  });

  it('aponta para a API só o que foi enviado por ela', () => {
    expect(brandAssetSrc('/branding/files/a.png')).toMatch(/\/api\/v1\/branding\/files\/a\.png$/);
    expect(brandAssetSrc('https://cdn.example.com/logo.png')).toBe('https://cdn.example.com/logo.png');
    expect(brandAssetSrc('/icon.svg')).toBe('/icon.svg');
    expect(brandAssetSrc(null)).toBeNull();
  });

  it('escolhe texto legível sobre a cor', () => {
    expect(readableOn('#d95838')).toBe('#ffffff');
    expect(readableOn('#123a8c')).toBe('#ffffff');
    expect(readableOn('#ffd400')).toBe('#16181d');
    expect(readableOn('#fff')).toBe('#16181d');
  });

  it('ignora cor inválida', () => {
    expect(brandColorVars(null)).toEqual({});
    expect(brandColorVars('red;}')).toEqual({});
    expect(brandColorVars('#ffd400')).toEqual({ '--shapeiro-brand-primary': '#ffd400', '--shapeiro-on-brand': '#16181d' });
  });

  it('com a API fora do ar a página abre com a marca do produto', async () => {
    vi.stubEnv('API_INTERNAL_URL', 'http://api.test/api/v1');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('fora do ar')));
    const { loadBrand, PRODUCT_BRAND } = await import('./brand');
    expect(await loadBrand()).toEqual(PRODUCT_BRAND);
  });
});
