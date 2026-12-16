'use client';

import { useMemo } from 'react';
import { renderSVG } from 'uqr';

/**
 * QR em SVG gerado no próprio navegador (nada vai para serviço de fora). Fundo branco fixo
 * mesmo no tema escuro: leitor de QR precisa de contraste claro/escuro de verdade.
 */
export function QrCode({ value, label, size = 240, testId }: { value: string; label: string; size?: number; testId?: string }) {
  const svg = useMemo(() => renderSVG(value, { border: 2, ecc: 'M' }), [value]);
  return (
    <div
      role="img"
      aria-label={label}
      data-testid={testId}
      data-qr-value={value}
      className="overflow-hidden rounded-[12px] bg-white p-1 [&_svg]:h-full [&_svg]:w-full"
      style={{ width: size, height: size }}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
