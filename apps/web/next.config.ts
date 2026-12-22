import type { NextConfig } from 'next';

/** Cabeçalhos de proteção das páginas (Fase 9). A câmera fica liberada só para o próprio site (leitor de QR). */
const SECURITY_HEADERS = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(), payment=()' },
];

const nextConfig: NextConfig = {
  // Permite validar `next build` em pasta separada sem interferir no `next dev` em execução.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  reactStrictMode: true,
  devIndicators: false,
  poweredByHeader: false,
  // Título, manifesto e ícones sempre no <head>. Por padrão o Next os manda depois, no <body>, e aí o
  // navegador não oferece instalar o app nem usa o ícone da tela inicial.
  htmlLimitedBots: /.*/,
  transpilePackages: ['@shapeiro/contracts', '@shapeiro/ui'],
  async headers() {
    return [{ source: '/:path*', headers: SECURITY_HEADERS }];
  },
};

export default nextConfig;
