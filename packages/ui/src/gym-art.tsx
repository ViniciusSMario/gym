import type { CSSProperties, ReactNode } from 'react';
import { cn } from './cn';

/**
 * Desenhos em linha de objetos de academia (traço contínuo, pontas arredondadas, cor do texto).
 * Servem de enfeite: no canto dos cartões, no fundo do login e nos estados vazios. Nunca carregam
 * informação, por isso ficam fora da leitura de tela (aria-hidden).
 */
export type GymArtName =
  | 'dumbbell' | 'kettlebell' | 'barbell' | 'plate' | 'rope' | 'stopwatch'
  | 'bench' | 'medball' | 'shaker' | 'rings' | 'box' | 'pulse';

export const GYM_ART_NAMES: readonly GymArtName[] = [
  'dumbbell', 'kettlebell', 'barbell', 'plate', 'rope', 'stopwatch', 'bench', 'medball', 'shaker', 'rings', 'box', 'pulse',
];

const ART: Record<GymArtName, ReactNode> = {
  dumbbell: (
    <>
      <path d="M8.5 35h13L28 48l-6.5 13h-13L2 48z" />
      <path d="M74.5 35h13L94 48l-6.5 13h-13L68 48z" />
      <path d="M28 42.5h4.5v11H28M68 42.5h-4.5v11H68" />
      <path d="M32.5 45.5h31M32.5 50.5h31" />
      <path d="M40 45.5v5M44 45.5v5M48 45.5v5M52 45.5v5M56 45.5v5" />
      <path d="M12 41l-3 7" opacity=".5" />
    </>
  ),
  kettlebell: (
    <>
      <path d="M31 44C26 22 35 11 48 11s22 11 17 33" />
      <path d="M38 40c-2.5-12 2-18 10-18s12.5 6 10 18" />
      <path d="M36.5 86.5a27 27 0 1 1 23 0z" />
      <path d="M31 63a17 17 0 0 0 7.5 13" opacity=".5" />
    </>
  ),
  barbell: (
    <>
      <path d="M2 48h92" />
      <rect x="15" y="18" width="7" height="60" rx="2.5" />
      <rect x="23.5" y="26" width="5" height="44" rx="2" />
      <rect x="74" y="18" width="7" height="60" rx="2.5" />
      <rect x="67.5" y="26" width="5" height="44" rx="2" />
      <path d="M31 43v10M65 43v10" />
      <path d="M40 46v4M44 46v4M52 46v4M56 46v4" opacity=".5" />
    </>
  ),
  plate: (
    <>
      <circle cx="48" cy="48" r="39" />
      <circle cx="48" cy="48" r="31" />
      <circle cx="48" cy="48" r="11" />
      <circle cx="48" cy="48" r="4.5" />
      <path d="M30 28a26 26 0 0 1 12-7M66 68a26 26 0 0 1-12 7" />
      <path d="M48 17v3M48 76v3M17 48h3M76 48h3" opacity=".5" />
    </>
  ),
  rope: (
    <>
      <rect x="9" y="8" width="11" height="27" rx="5.5" />
      <rect x="76" y="8" width="11" height="27" rx="5.5" />
      <path d="M14.5 35C10 92 86 96 81.5 35" />
      <path d="M12 14h6M78 14h6" opacity=".5" />
    </>
  ),
  stopwatch: (
    <>
      <circle cx="48" cy="55" r="30" />
      <rect x="42" y="10" width="12" height="8" rx="2.5" />
      <path d="M48 18v7M70 32l5-5M73 24l5 5" />
      <path d="M48 55V37M48 55l12 7" />
      <path d="M48 29v3M48 78v3M22 55h3M71 55h3" opacity=".5" />
      <circle cx="48" cy="55" r="2" />
    </>
  ),
  bench: (
    <>
      <rect x="6" y="38" width="84" height="11" rx="5.5" />
      <path d="M22 49l-6 30M22 49l7 30M74 49l-7 30M74 49l6 30" />
      <path d="M11 79h23M62 79h23" />
      <path d="M16 43.5h20" opacity=".5" />
    </>
  ),
  medball: (
    <>
      <circle cx="48" cy="50" r="35" />
      <path d="M13.5 46c14-10 55-10 69 0" />
      <path d="M48 15c-11 13-11 57 0 70" />
      <path d="M48 15c11 13 11 57 0 70" />
      <path d="M26 30c6 4 9 9 10 15" opacity=".5" />
    </>
  ),
  shaker: (
    <>
      <path d="M30 31h36l-4 54a3 3 0 0 1-3 3H37a3 3 0 0 1-3-3z" />
      <rect x="27" y="21" width="42" height="10" rx="3" />
      <rect x="41" y="11" width="13" height="10" rx="2" />
      <path d="M33 57c6-4 11 4 17 0s10-3 14 0" />
      <path d="M57 44h6M58 51h5M59 65h4" opacity=".5" />
    </>
  ),
  rings: (
    <>
      <circle cx="28" cy="68" r="16" />
      <circle cx="68" cy="68" r="16" />
      <path d="M28 52l6-44M68 52l-6-44" />
      <rect x="27.5" y="40" width="9" height="6" rx="1.5" transform="rotate(8 32 43)" />
      <rect x="59.5" y="40" width="9" height="6" rx="1.5" transform="rotate(-8 64 43)" />
      <path d="M19 62a10 10 0 0 1 6-6" opacity=".5" />
    </>
  ),
  box: (
    <>
      <path d="M12 40h58v46H12z" />
      <path d="M12 40l20-18h58L70 40" />
      <path d="M70 86l20-18V22" />
      <rect x="31" y="52" width="20" height="7" rx="3.5" />
      <path d="M22 76h6M78 36v10" opacity=".5" />
    </>
  ),
  pulse: (
    <>
      <path d="M2 54h22l6-12 8 26 9-44 9 38 6-8h32" />
      <path d="M78 26c-6-6-15-2-15 6 0 9 15 16 15 16s15-7 15-16c0-8-9-12-15-6z" opacity=".6" />
    </>
  ),
};

export interface GymArtProps {
  name: GymArtName;
  size?: number;
  strokeWidth?: number;
  className?: string;
  style?: CSSProperties;
}

/** Um desenho em linha, na cor do texto à volta. */
export function GymArt({ name, size = 96, strokeWidth = 2, className, style }: GymArtProps) {
  return (
    <svg viewBox="0 0 96 96" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={strokeWidth}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className={className} style={style}>
      {ART[name]}
    </svg>
  );
}

/** Escolhe sempre o mesmo desenho para o mesmo texto (o mesmo cartão não troca de desenho a cada visita). */
export function gymArtFor(seed: string): GymArtName {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return GYM_ART_NAMES[h % GYM_ART_NAMES.length]!;
}

/** Papel de parede com os objetos espalhados (login, telas vazias grandes). */
export function GymPattern({ className, opacity = 0.09 }: { className?: string; opacity?: number }) {
  const spots: Array<[GymArtName, number, number, number, number]> = [
    ['kettlebell', 6, 8, 92, -12], ['barbell', 62, 4, 120, 18], ['plate', 84, 30, 84, 0], ['rope', 30, 30, 88, -8],
    ['dumbbell', 4, 52, 104, 28], ['stopwatch', 52, 46, 78, 10], ['medball', 80, 66, 90, -6], ['box', 26, 72, 92, 0],
    ['shaker', 58, 80, 76, 14], ['rings', 2, 84, 88, -10], ['pulse', 36, 6, 90, 0], ['bench', 70, 52, 96, -4],
  ];
  return (
    <div className={cn('pointer-events-none absolute inset-0 -z-10 overflow-hidden', className)} style={{ opacity }} aria-hidden="true">
      {spots.map(([name, x, y, size, rotate]) => (
        <span key={name} className="absolute" style={{ left: `${x}%`, top: `${y}%` }}>
          <GymArt name={name} size={size} strokeWidth={1.5} style={{ transform: `rotate(${rotate}deg)` }} />
        </span>
      ))}
    </div>
  );
}
