import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { MemberSessionProvider } from '../../components/member-app/member-session';
import { ptBR } from '../../i18n';
import { appIconUrl } from '../../lib/app-icon';
import { loadBrand } from '../../lib/brand';

export async function generateMetadata(): Promise<Metadata> {
  const brand = await loadBrand();
  return {
    title: ptBR.memberApp.title,
    manifest: '/app.webmanifest',
    appleWebApp: { capable: true, statusBarStyle: 'default', title: brand.name },
    icons: { icon: brand.iconUrl ?? '/icon.svg', apple: appIconUrl('aluno', brand, 180) },
    robots: { index: false, follow: false },
  };
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f5f5f3' },
    { media: '(prefers-color-scheme: dark)', color: '#0b0d12' },
  ],
};

export default function MemberAppLayout({ children }: { children: ReactNode }) {
  return <MemberSessionProvider>{children}</MemberSessionProvider>;
}
