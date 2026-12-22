import { ptBR } from '../i18n';
import { appIconUrl, type AppIconKind } from './app-icon';
import { loadBrand } from './brand';

/** Nome embaixo do ícone: o celular corta depois de umas 12 letras, então "Painel" vem na frente. */
export const appShortName = (kind: AppIconKind, academy: string) => (kind === 'painel' ? `${ptBR.install.panel} ${academy}` : academy);

/** Manifesto do app instalado no celular, com o nome e o ícone da academia. */
export async function manifestResponse(kind: AppIconKind, fields: { description: string } & Record<string, unknown>): Promise<Response> {
  const brand = await loadBrand();
  const name = appShortName(kind, brand.name);
  const icons = [
    { src: appIconUrl(kind, brand, 192), sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: appIconUrl(kind, brand, 512), sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: appIconUrl(kind, brand, 512), sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ].filter((icon) => icon.sizes !== '192x192' || icon.src !== brand.iconUrl); // a logo enviada só existe em 512
  return new Response(JSON.stringify({ name, short_name: name, lang: 'pt-BR', display: 'standalone', background_color: '#f5f5f3', ...fields, icons }), {
    headers: { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'no-cache' },
  });
}
