'use client';

import type { ReactNode } from 'react';
import type { Brand } from '../lib/brand';
import { BrandProvider } from './brand/brand-provider';
import { ServiceWorkerRegister } from './install/install-app';
import { SessionProvider } from './session-provider';
import { ThemeProvider } from './theme-provider';

export function AppProviders({ brand, children }: { brand: Brand; children: ReactNode }) {
  return (
    <ThemeProvider>
      <ServiceWorkerRegister />
      <BrandProvider initial={brand}>
        <SessionProvider>{children}</SessionProvider>
      </BrandProvider>
    </ThemeProvider>
  );
}
