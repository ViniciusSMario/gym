import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { AppProviders } from '../components/app-providers';
import { ptBR } from '../i18n';
import { appIconUrl } from '../lib/app-icon';
import { brandColorVars, loadBrand } from '../lib/brand';
import { captureInstallPromptScript } from '../lib/install-app';
import { appShortName } from '../lib/web-manifest';
import './globals.css';

/** Nome, ícone e cor são da academia e mudam sem gerar o site de novo. */
export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const brand = await loadBrand();
  const { name } = brand;
  return {
    title: { default: name, template: `%s — ${name}` },
    description: ptBR.home.description,
    manifest: '/manifest.webmanifest',
    // O iPhone não aceita SVG no ícone da tela inicial
    icons: { icon: brand.iconUrl ?? '/icon.svg', apple: appIconUrl('painel', brand, 180) },
    appleWebApp: { capable: true, statusBarStyle: 'default', title: appShortName('painel', name) },
  };
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

// Executado no <head> antes da primeira pintura para evitar flash do tema claro.
const initialThemeScript = `(() => {
  try {
    const stored = localStorage.getItem('shapeiro.theme');
    const dark = stored === 'dark' || (stored !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.documentElement.classList.toggle('tema-escuro', dark);
    document.documentElement.classList.toggle('dark', dark);
  } catch {
    document.documentElement.dataset.theme = 'light';
  }
})();`;

export default async function RootLayout({ children }: { children: ReactNode }) {
  const brand = await loadBrand();
  return (
    <html lang="pt-BR" style={brandColorVars(brand.primaryColor)} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: `${initialThemeScript}\n${captureInstallPromptScript}` }} /></head>
      <body className="min-h-screen bg-paper text-ink antialiased">
        <AppProviders brand={brand}>{children}</AppProviders>
      </body>
    </html>
  );
}
