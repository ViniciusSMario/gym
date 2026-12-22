import { BRAND_FILES_PATH, HexColorSchema, PRODUCT_NAME, PublicBrandingSchema, type PublicBranding } from '@shapeiro/contracts';

/** Marca que as telas mostram: a da academia e, na falta dela, a do produto. */
export interface Brand {
  name: string;
  tagline: string | null;
  /** Como a academia mandou; vai em fundo branco (impressos). */
  logoUrl: string | null;
  /** Quadrada, com fundo próprio; vai em qualquer fundo (menu, login, celular). */
  iconUrl: string | null;
  primaryColor: string | null;
}

export const PRODUCT_BRAND: Brand = { name: PRODUCT_NAME, tagline: null, logoUrl: null, iconUrl: null, primaryColor: null };

const PUBLIC_API_URL = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api/v1').replace(/\/+$/, '');

/** Imagem enviada pela academia mora na API; endereço externo ou do próprio site passa direto. */
export function brandAssetSrc(url: string | null): string | null {
  return url?.startsWith(BRAND_FILES_PATH) ? `${PUBLIC_API_URL}${url}` : url;
}

const BRAND_FILES_URL = `${PUBLIC_API_URL}${BRAND_FILES_PATH}`;

export const isBrandFile = (src: string): boolean => src.startsWith(BRAND_FILES_URL);

/** Só no servidor do site: baixa da API, pela rede interna, uma imagem enviada pela academia. */
export async function loadBrandFile(src: string): Promise<Buffer | null> {
  if (!isBrandFile(src)) return null;
  const base = (process.env.API_INTERNAL_URL || PUBLIC_API_URL).replace(/\/+$/, '');
  try {
    const response = await fetch(`${base}${BRAND_FILES_PATH}${src.slice(BRAND_FILES_URL.length)}`, { cache: 'no-store', signal: AbortSignal.timeout(3000) });
    return response.ok ? Buffer.from(await response.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

export function toBrand(branding: PublicBranding): Brand {
  return {
    name: branding.name || PRODUCT_NAME, tagline: branding.tagline, logoUrl: brandAssetSrc(branding.logoUrl),
    iconUrl: brandAssetSrc(branding.iconUrl), primaryColor: branding.primaryColor,
  };
}

/** Luminância relativa (WCAG): 0 é preto, 1 é branco. */
export function luminance(hex: string): number {
  const long = hex.length === 4 ? [...hex.slice(1)].map((c) => c + c).join('') : hex.slice(1, 7);
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(long.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Texto preto ou branco sobre a cor da academia: o que tiver mais contraste (WCAG). */
export function readableOn(hex: string): string {
  const light = luminance(hex);
  // #16181d tem luminância perto de 0,009. O laranja padrão continua com texto branco, como sempre foi.
  return 1.05 / (light + 0.05) >= Math.min(3, (light + 0.05) / 0.059) ? '#ffffff' : '#16181d';
}

/** Variáveis de cor da marca; vazio quando a academia não escolheu cor. */
export function brandColorVars(color: string | null): Record<string, string> {
  if (!color || !HexColorSchema.safeParse(color).success) return {};
  return { '--shapeiro-brand-primary': color, '--shapeiro-on-brand': readableOn(color) };
}

const TTL_MS = 10_000;
let cached: { brand: Brand; until: number } | null = null;

/** Só no servidor do site: lê a marca na API pela rede interna. API fora do ar não derruba a página. */
export async function loadBrand(): Promise<Brand> {
  if (cached && cached.until > Date.now()) return cached.brand;
  const base = (process.env.API_INTERNAL_URL || PUBLIC_API_URL).replace(/\/+$/, '');
  if (!/^https?:/.test(base)) return PRODUCT_BRAND;
  try {
    const response = await fetch(`${base}/branding`, { cache: 'no-store', signal: AbortSignal.timeout(1500) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const brand = toBrand(PublicBrandingSchema.parse(await response.json()));
    cached = { brand, until: Date.now() + TTL_MS };
    return brand;
  } catch {
    // Mantém a última marca conhecida e tenta de novo daqui a pouco.
    const brand = cached?.brand ?? PRODUCT_BRAND;
    cached = { brand, until: Date.now() + 2000 };
    return brand;
  }
}
