import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { appIconColors, appIconUrl, renderAppIcon } from './app-icon';
import { brandAssetSrc } from './brand';

const logoUrl = brandAssetSrc('/branding/files/x.png')!;

async function pixel(png: Buffer, x: number, y: number): Promise<string> {
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return `#${data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3).toString('hex')}`;
}

describe('ícone da tela inicial', () => {
  it('o do painel nunca é igual ao do aluno', () => {
    for (const brand of [{ iconUrl: null, primaryColor: null }, { iconUrl: null, primaryColor: '#edd012' }, { iconUrl: logoUrl, primaryColor: '#123a8c' }]) {
      expect(appIconUrl('painel', brand, 180)).not.toBe(appIconUrl('aluno', brand, 180));
    }
    expect(appIconUrl('aluno', { iconUrl: logoUrl, primaryColor: null }, 192)).toBe(logoUrl);
  });

  it('muda de endereço quando a cor ou a logo mudam', () => {
    const before = appIconUrl('painel', { iconUrl: null, primaryColor: '#edd012' }, 192);
    expect(appIconUrl('painel', { iconUrl: null, primaryColor: '#123a8c' }, 192)).not.toBe(before);
  });

  it('não baixa logo de endereço de fora', () => {
    const iconUrl = 'https://cdn.example.com/logo.png';
    expect(appIconUrl('painel', { iconUrl, primaryColor: null }, 512)).toBe(iconUrl);
  });

  it('sem logo: painel com fundo na cor da academia, aluno com fundo escuro', async () => {
    const [panel, member] = await Promise.all([renderAppIcon('painel', '#edd012', null, 192), renderAppIcon('aluno', '#edd012', null, 192)]);
    expect((await sharp(panel).metadata()).width).toBe(192);
    expect(await pixel(panel, 2, 2)).toBe('#edd012');
    expect(await pixel(member, 2, 2)).toBe('#16181d');
    expect(await pixel(member, 96, 100)).toBe('#edd012');
  });

  it('com logo: quadro branco com a logo no meio, sobre a cor', async () => {
    const logo = await sharp({ create: { width: 512, height: 512, channels: 3, background: '#ff0000' } }).png().toBuffer();
    const panel = await renderAppIcon('painel', '#123a8c', logo, 512);
    expect(await pixel(panel, 5, 5)).toBe('#123a8c');
    expect(await pixel(panel, 256, 256)).toBe('#ff0000');
  });

  it('cor que sumiria no fundo vira branco ou escuro', async () => {
    expect(appIconColors('aluno', '#101020').mark).toBe('#ffffff');
    const logo = await sharp({ create: { width: 512, height: 512, channels: 3, background: '#ffffff' } }).png().toBuffer();
    expect(await pixel(await renderAppIcon('painel', '#ffffff', logo, 512), 5, 5)).toBe('#16181d');
  });
});
