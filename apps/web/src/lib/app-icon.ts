import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { PRODUCT_AVATAR } from '../components/brand/product-avatar';
import { isBrandFile, luminance, readableOn, type Brand } from './brand';

/**
 * Ícones da tela inicial, montados no servidor. O app do aluno e o painel têm a mesma marca e desenhos
 * diferentes, para quem instala os dois não se confundir:
 * - aluno: a logo da academia ou, sem ela, o símbolo na cor da academia sobre fundo escuro;
 * - painel: fundo na cor da academia, com a logo num quadro branco ou o símbolo por cima.
 * O desenho fica no círculo central (80%), que o Android nunca corta.
 */
export type AppIconKind = 'aluno' | 'painel';
export const APP_ICON_SIZES = [180, 192, 512] as const;
export type AppIconSize = (typeof APP_ICON_SIZES)[number];

const DARK = '#16181d';
const PRODUCT_COLOR = '#eb6d4e';
const SIDE = 512;
const TILE = 296;
/** Mude ao redesenhar: troca o endereço e o celular busca o ícone novo. */
const REVISION = '1';

type IconBrand = Pick<Brand, 'iconUrl' | 'primaryColor'>;

export function appIconVersion({ iconUrl, primaryColor }: IconBrand): string {
  return createHash('sha256').update([REVISION, iconUrl, primaryColor].join('|')).digest('hex').slice(0, 12);
}

export function appIconUrl(kind: AppIconKind, brand: IconBrand, size: AppIconSize): string {
  // Logo em endereço de fora não é baixada pelo servidor: vai como está
  if (brand.iconUrl && (kind === 'aluno' || !isBrandFile(brand.iconUrl))) return brand.iconUrl;
  return `/icone/${kind}?t=${size}&v=${appIconVersion(brand)}`;
}

export function appIconColors(kind: AppIconKind, primaryColor: string | null): { background: string; mark: string } {
  const color = primaryColor ?? PRODUCT_COLOR;
  if (kind === 'painel') return { background: color, mark: readableOn(color) };
  // Cor escura demais sumiria no fundo escuro
  return { background: DARK, mark: (luminance(color) + 0.05) / (luminance(DARK) + 0.05) >= 2.5 ? color : '#ffffff' };
}

function markSvg(background: string, mark: string): string {
  const { x, y, spacing, scale } = PRODUCT_AVATAR.eyes;
  const w = 5.2 * scale;
  const h = 13 * scale;
  const eyes = [x - spacing / 2, x + spacing / 2]
    .map((cx) => `<rect x="${cx - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" rx="${w / 2}" fill="${background}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIDE}" height="${SIDE}" viewBox="0 0 100 100"><rect width="100" height="100" fill="${background}"/>`
    + `<g transform="translate(12 12) scale(0.76)"><path d="${PRODUCT_AVATAR.body.path}" fill="${mark}"/>${eyes}</g></svg>`;
}

/** `logo` é o ícone que a academia enviou; só o painel usa. */
export async function renderAppIcon(kind: AppIconKind, primaryColor: string | null, logo: Buffer | null, size: AppIconSize): Promise<Buffer> {
  const { background, mark } = appIconColors(kind, primaryColor);
  if (kind === 'aluno' || !logo) return sharp(Buffer.from(markSvg(background, mark))).resize(size, size).png().toBuffer();
  const mask = Buffer.from(`<svg width="${TILE}" height="${TILE}"><rect width="${TILE}" height="${TILE}" rx="68" fill="#fff"/></svg>`);
  const tile = await sharp(logo).resize(TILE, TILE, { fit: 'contain', background: '#ffffff' }).flatten({ background: '#ffffff' })
    .ensureAlpha().composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
  const full = await sharp({ create: { width: SIDE, height: SIDE, channels: 3, background: luminance(background) > 0.85 ? DARK : background } })
    .composite([{ input: tile, gravity: 'centre' }]).png().toBuffer();
  return sharp(full).resize(size, size).png().toBuffer();
}
