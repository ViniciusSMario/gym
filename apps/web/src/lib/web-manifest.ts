import { loadBrand } from './brand';

/** Manifesto do app instalado no celular, com o nome e o ícone da academia. */
export async function manifestResponse(app: { suffix?: string; description: string } & Record<string, unknown>): Promise<Response> {
  const { suffix, ...fields } = app;
  const { name, iconUrl } = await loadBrand();
  const icons = iconUrl
    ? [{ src: iconUrl, sizes: '512x512', type: 'image/png', purpose: 'any' }, { src: iconUrl, sizes: '512x512', type: 'image/png', purpose: 'maskable' }]
    : [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }];
  return new Response(JSON.stringify({ name: suffix ? `${name} — ${suffix}` : name, short_name: name, lang: 'pt-BR', display: 'standalone',
    background_color: '#f5f5f3', ...fields, icons }), {
    headers: { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'no-cache' },
  });
}
