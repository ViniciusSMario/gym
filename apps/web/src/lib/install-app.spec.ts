import { describe, expect, it, vi } from 'vitest';
import nextConfig from '../../next.config';
import type { Brand } from './brand';
import { installPlatform } from './install-app';
import { manifestResponse } from './web-manifest';

const brand = vi.hoisted(() => ({ current: {} as Brand }));
vi.mock('./brand', async (original) => ({ ...(await original<object>()), loadBrand: async () => brand.current }));

const base: Brand = { name: 'Academia Força', tagline: null, logoUrl: null, iconUrl: null, primaryColor: null };
interface Manifest { name: string; short_name: string; display: string; icons: { src: string; sizes: string; type: string; purpose: string }[] }

describe('installPlatform', () => {
  it('separa iPhone, Android e computador', () => {
    expect(installPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1', 5)).toBe('ios');
    expect(installPlatform('Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36', 5)).toBe('android');
    expect(installPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0 Safari/537.36', 10)).toBe('desktop');
  });
  it('reconhece o iPad, que se apresenta como Mac', () => {
    const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15';
    expect(installPlatform(mac, 5)).toBe('ios');
    expect(installPlatform(mac, 0)).toBe('desktop');
  });
});

describe('manifesto', () => {
  it('vai no <head> para qualquer navegador: no <body> o app não instala', () => {
    expect(nextConfig.htmlLimitedBots?.test('Mozilla/5.0 (Linux; Android 15) Chrome/140.0 Mobile Safari/537.36')).toBe(true);
  });

  const read = async (kind: 'aluno' | 'painel') => (await (await manifestResponse(kind, { description: 'x' })).json()) as Manifest;

  it('sem logo, traz os PNG que o Android exige (192, 512 e o recortável)', async () => {
    brand.current = base;
    const manifest = await read('aluno');
    expect(manifest).toMatchObject({ short_name: 'Academia Força', display: 'standalone' });
    expect(manifest.icons.map((i) => `${i.sizes} ${i.purpose}`)).toEqual(['192x192 any', '512x512 any', '512x512 maskable']);
  });
  it('painel e app do aluno têm nome e ícone diferentes', async () => {
    const [panel, member] = [await read('painel'), await read('aluno')];
    expect(panel.short_name).toBe('Painel Academia Força');
    expect(panel.icons.some((i) => member.icons.some((m) => m.src === i.src))).toBe(false);
  });
  it('com logo da academia, o app do aluno usa a dela', async () => {
    brand.current = { ...base, iconUrl: '/api/v1/branding/files/x.png' };
    expect((await read('aluno')).icons.every((i) => i.src === '/api/v1/branding/files/x.png')).toBe(true);
  });
});
