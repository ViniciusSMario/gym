import { APP_ICON_SIZES, appIconVersion, renderAppIcon, type AppIconSize } from '../../../lib/app-icon';
import { loadBrand, loadBrandFile } from '../../../lib/brand';

export const dynamic = 'force-dynamic';

/** Um punhado de imagens prontas: a marca quase nunca muda e desenhar a cada pedido seria desperdício. */
const ready = new Map<string, Buffer>();

export async function GET(request: Request, { params }: { params: Promise<{ qual: string }> }): Promise<Response> {
  const { qual } = await params;
  if (qual !== 'aluno' && qual !== 'painel') return new Response(null, { status: 404 });
  const query = new URL(request.url).searchParams;
  const size: AppIconSize = APP_ICON_SIZES.find((s) => String(s) === query.get('t')) ?? 512;
  const brand = await loadBrand();
  const version = appIconVersion(brand);
  const key = `${qual}|${size}|${version}`;

  let png = ready.get(key);
  let complete = true;
  if (!png) {
    const logo = qual === 'painel' && brand.iconUrl ? await loadBrandFile(brand.iconUrl) : null;
    complete = logo !== null || !brand.iconUrl;
    png = await renderAppIcon(qual, brand.primaryColor, logo, size);
    if (complete) {
      if (ready.size >= 12) ready.clear();
      ready.set(key, png);
    }
  }
  // Sem a logo (API fora do ar) ou com endereço antigo, o navegador não guarda
  const fresh = complete && query.get('v') === version;
  return new Response(new Uint8Array(png), {
    headers: { 'Content-Type': 'image/png', 'Cache-Control': fresh ? 'public, max-age=86400' : 'no-store' },
  });
}
