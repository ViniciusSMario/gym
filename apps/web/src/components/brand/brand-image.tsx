'use client';

import { useBrand } from './brand-provider';
import { ShapeiroMark } from './shapeiro-mark';

/** Ícone quadrado da academia para qualquer fundo; sem logo enviada, o símbolo do produto. */
export function BrandIcon({ className, markClassName = className }: { className: string; markClassName?: string }) {
  const { iconUrl } = useBrand();
  if (!iconUrl) return <ShapeiroMark className={`${markClassName} text-[var(--shapeiro-brand-primary)]`} />;
  // eslint-disable-next-line @next/next/no-img-element -- arquivo da própria academia, servido pela API
  return <img src={iconUrl} alt="" className={`${className} rounded-[22%] bg-white object-contain`} data-testid="brand-icon" />;
}

/** Logo inteira, para papel e fundo branco. */
export function BrandLogo() {
  const { logoUrl } = useBrand();
  if (!logoUrl) return <ShapeiroMark className="h-10 w-10 shrink-0 text-[var(--shapeiro-brand-primary)]" />;
  // eslint-disable-next-line @next/next/no-img-element -- arquivo da própria academia, servido pela API
  return <img src={logoUrl} alt="" className="h-12 w-auto max-w-[160px] shrink-0 rounded-[10px] bg-white object-contain p-1 print:rounded-none print:p-0" data-testid="brand-logo" />;
}
