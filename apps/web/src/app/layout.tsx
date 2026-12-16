import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { AppProviders } from '../components/app-providers';
import { ptBR } from '../i18n';
import './globals.css';

export const metadata: Metadata = {
  title: `${ptBR.brand.name} — ${ptBR.brand.tagline}`,
  description: ptBR.home.description,
  manifest: '/manifest.webmanifest',
  icons: {
    icon: '/icon.svg',
    apple: '/icon.svg',
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: ptBR.brand.name,
  },
};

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

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: initialThemeScript }} /></head>
      <body className="min-h-screen bg-paper text-ink antialiased">
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
