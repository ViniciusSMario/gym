import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { AppProviders } from '../components/app-providers';
import { ptBR } from '../i18n';
import { brandColorVars, loadBrand } from '../lib/brand';
import './globals.css';

/** Nome, ícone e cor são da academia e mudam sem gerar o site de novo. */
export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const { name, iconUrl } = await loadBrand();
  const icon = iconUrl ?? '/icon.svg';
  return {
    title: { default: name, template: `%s — ${name}` },
    description: ptBR.home.description,
    manifest: '/manifest.webmanifest',
    icons: { icon, apple: icon },
    appleWebApp: { capable: true, statusBarStyle: 'default', title: name },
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
      <head><script dangerouslySetInnerHTML={{ __html: initialThemeScript }} /></head>
      <body className="min-h-screen bg-paper text-ink antialiased">
        <AppProviders brand={brand}>{children}</AppProviders>
      </body>
    </html>
  );
}
