'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { OrganizationSummary } from '@shapeiro/contracts';
import { toBrand, type Brand } from '../../lib/brand';
import { useTheme } from '../theme-provider';

interface BrandContextValue {
  brand: Brand;
  /** Quem entrou no painel tem a versão mais nova: vale na hora, sem recarregar a página. */
  syncFromOrganization: (organization: Pick<OrganizationSummary, 'name' | 'branding'>) => void;
}

const BrandContext = createContext<BrandContextValue | null>(null);

/** A marca já vem do servidor com a página, então a tela de entrada não pisca a marca errada. */
export function BrandProvider({ initial, children }: { initial: Brand; children: ReactNode }) {
  const [brand, setBrand] = useState(initial);
  const { applyBrandPrimary } = useTheme();

  useEffect(() => { applyBrandPrimary(brand.primaryColor); }, [applyBrandPrimary, brand.primaryColor]);

  const syncFromOrganization = useCallback<BrandContextValue['syncFromOrganization']>(({ name, branding }) => {
    setBrand(toBrand({
      name: branding.brandName || name, tagline: branding.portalTagline ?? null, logoUrl: branding.logoUrl,
      iconUrl: branding.faviconUrl, primaryColor: branding.primaryColor,
    }));
  }, []);

  const value = useMemo(() => ({ brand, syncFromOrganization }), [brand, syncFromOrganization]);
  return <BrandContext.Provider value={value}>{children}</BrandContext.Provider>;
}

export function useBrandContext(): BrandContextValue {
  const ctx = useContext(BrandContext);
  if (!ctx) throw new Error('useBrand deve ser usado dentro de BrandProvider');
  return ctx;
}

export const useBrand = (): Brand => useBrandContext().brand;
