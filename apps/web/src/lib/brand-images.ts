import { BRAND_IMAGE_MAX_BYTES } from '@shapeiro/contracts';

const LOGO_MAX_SIDE = 800;
const ICON_SIDE = 512;
/** Respiro do ícone: o celular corta as bordas em círculo ou gota. Logo larga tem os cantos vazios e pode ocupar mais. */
const ICON_PADDING = { square: 0.14, wide: 0.1 };

export class BrandImageError extends Error {
  constructor(readonly reason: 'unreadable' | 'tooBig') { super(reason); }
}

async function openImage(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) throw new Error('sem tamanho');
    return image;
  } catch {
    throw new BrandImageError('unreadable');
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function draw(width: number, height: number, type: string, paint: (ctx: CanvasRenderingContext2D) => void): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width)); canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new BrandImageError('unreadable');
  ctx.imageSmoothingQuality = 'high';
  paint(ctx);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.92));
  if (!blob) throw new BrandImageError('unreadable');
  if (blob.size > BRAND_IMAGE_MAX_BYTES) throw new BrandImageError('tooBig');
  return blob;
}

/**
 * Prepara a logo no navegador: reduz foto grande, transforma SVG em imagem comum e monta o ícone
 * quadrado com fundo branco. Assim a academia manda um arquivo só, do jeito que tiver. Quem tem logo
 * larga pode depois mandar só o símbolo para o ícone.
 */
export async function prepareBrandImages(file: File): Promise<{ logo: Blob; icon: Blob }> {
  const image = await openImage(file);
  const { naturalWidth: w, naturalHeight: h } = image;
  const longest = Math.max(w, h);
  const scale = file.type === 'image/svg+xml' ? LOGO_MAX_SIDE / longest : Math.min(1, LOGO_MAX_SIDE / longest);
  // WebP guarda transparência e pesa pouco; navegador que não gera WebP devolve PNG, que também serve.
  const logo = await draw(w * scale, h * scale, 'image/webp', (ctx) => ctx.drawImage(image, 0, 0, ctx.canvas.width, ctx.canvas.height));
  const icon = await draw(ICON_SIDE, ICON_SIDE, 'image/png', (ctx) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, ICON_SIDE, ICON_SIDE);
    const padding = longest / Math.min(w, h) > 1.6 ? ICON_PADDING.wide : ICON_PADDING.square;
    const fit = (ICON_SIDE * (1 - 2 * padding)) / longest;
    ctx.drawImage(image, (ICON_SIDE - w * fit) / 2, (ICON_SIDE - h * fit) / 2, w * fit, h * fit);
  });
  return { logo, icon };
}
