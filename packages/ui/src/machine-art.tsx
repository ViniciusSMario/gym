import type { CSSProperties } from 'react';
import { cn } from './cn';

/**
 * Aparelhos de academia em traço fino, com um único detalhe na cor da marca. Desenhados para o
 * canto dos cartões de número: o traço segue a cor do texto do cartão (funciona no claro, no escuro
 * e no cartão grafite) e o detalhe usa `--shapeiro-brand-primary`. São enfeite: ficam fora da leitura de tela.
 */
export type MachineName =
  | 'kettlebell' | 'plate' | 'stopwatch' | 'jumpRope' | 'treadmill' | 'dumbbell'
  | 'box' | 'rings' | 'wallBall' | 'bike' | 'rower' | 'benchPress' | 'cableTower';

/** [traço, detalhe] num quadro de 160 × 112. */
const MACHINES: Record<MachineName, readonly [string, string]> = {
  kettlebell: [
    'M52 52Q21 5 80 5Q139 5 108 52M62 45Q41 17 80 17Q119 17 98 45M56 104Q17 65 58 45H102Q143 65 104 104Z',
    'M64 74a16 16 0 1 0 32 0a16 16 0 1 0 -32 0',
  ],
  plate: [
    'M34 56a46 46 0 1 0 92 0a46 46 0 1 0 -92 0M44 56a36 36 0 1 0 72 0a36 36 0 1 0 -72 0M68 56a12 12 0 1 0 24 0a12 12 0 1 0 -24 0M75 56a5 5 0 1 0 10 0a5 5 0 1 0 -10 0M62 30Q80 22 98 30',
    'M41.5 42A41 41 0 0 1 118.5 42',
  ],
  stopwatch: [
    'M42 62a38 38 0 1 0 76 0a38 38 0 1 0 -76 0M72 12H88V20H72ZM80 20V24M106 30L113 23M110 20L116 26M80 30V35M80 89V94M48 62H53M107 62H112',
    'M80 62L95 43M77 62a3 3 0 1 0 6 0a3 3 0 1 0 -6 0',
  ],
  jumpRope: [
    'M27 40C0 129 160 129 133 40M17 10L29 6L39 38L27 42ZM121 38L131 6L143 10L133 42Z',
    'M23 30L35 26M125 26L137 30',
  ],
  treadmill: [
    'M10 104H150M22 84H134a6 6 0 0 1 0 12H22a6 6 0 0 1 0-12ZM34 96V104M124 96V104M122 84L111 36M130 84L119 36M104 20L138 15L136 31L106 36ZM92 52H120M92 52L88 59',
    'M30 90H126M113 23L130 21',
  ],
  dumbbell: [
    'M8 56H152M17 33H29V79H17ZM29 22H43V90H29ZM117 22H131V90H117ZM131 33H143V79H131ZM43 50H117V62H43',
    'M54 56H106',
  ],
  box: [
    'M25 33L93 12L137 28L132 93L64 108L20 89ZM25 33L68 50L137 28M68 50L64 108M35 53L54 60V67L35 60ZM84 60L113 51V59L84 68Z',
    'M25 33L68 50L137 28',
  ],
  rings: [
    'M39 5V57H50V5M105 5V57H116V5M39 32L50 46M50 32L39 46M105 32L116 46M116 32L105 46M19 79a25 25 0 1 0 50 0a25 25 0 1 0 -50 0M26 79a18 18 0 1 0 36 0a18 18 0 1 0 -36 0M85 79a25 25 0 1 0 50 0a25 25 0 1 0 -50 0M92 79a18 18 0 1 0 36 0a18 18 0 1 0 -36 0',
    'M39 30H50M105 30H116',
  ],
  wallBall: [
    'M32 56a48 48 0 1 0 96 0a48 48 0 1 0 -96 0M32 56Q80 40 128 56M32 60Q80 80 128 60M80 8V48M80 70V104M42 27Q80 52 118 27M42 85Q80 58 118 85',
    'M56 54l6 9m0 -9l-6 9M65 54l6 9m0 -9l-6 9M74 54l6 9m0 -9l-6 9M83 54l6 9m0 -9l-6 9M92 54l6 9m0 -9l-6 9',
  ],
  bike: [
    'M17 103H145M32 103L54 47L77 84L119 39L54 47L47 26M30 21H64V27H30ZM118 39L124 22H106M124 22L138 10M121 41L137 103M88 76a25 25 0 1 0 50 0a25 25 0 1 0 -50 0M64 82a10 10 0 1 0 20 0a10 10 0 1 0 -20 0M74 82L64 95H53',
    'M94 76A19 19 0 0 1 132 76M35 21H54',
  ],
  rower: [
    'M9 81H119V89H9ZM21 89L14 104M112 89L124 104M34 68H61V76H34ZM47 76V81M86 80L74 58H82L94 80M118 33L102 16H87M105 56H72M102 56a24 24 0 1 0 48 0a24 24 0 1 0 -48 0M118 56a8 8 0 1 0 16 0a8 8 0 1 0 -16 0',
    'M111 56A15 15 0 0 1 141 56M70 51V61',
  ],
  benchPress: [
    'M10 104H149M104 104V11M136 104V11M77 28H152M85 12H93V44H85ZM138 12H146V44H138ZM14 78H60L95 40L101 46L63 86H14ZM29 86V104M53 86L81 104M70 78L95 104',
    'M19 82H59L95 44',
  ],
  cableTower: [
    'M18 104H147M30 104V12H112L124 22M43 12V104M65 13V104M43 54H65M43 64H65M43 74H65M43 84H65M43 94H65M54 54V21H114V32M89 41L100 32H132L144 41M86 104V79H124V87H86M86 68H106M105 68a5 5 0 1 0 10 0a5 5 0 1 0 -10 0',
    'M48 69H58M89 41L100 32M132 32L144 41',
  ],
};

export const MACHINE_NAMES = Object.keys(MACHINES) as MachineName[];

/** Sempre o mesmo aparelho para o mesmo texto (o cartão não troca de desenho a cada visita). */
export function machineFor(seed: string): MachineName {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return MACHINE_NAMES[h % MACHINE_NAMES.length]!;
}

export interface MachineArtProps {
  name: MachineName;
  /** Largura em px (a altura segue a proporção 160 × 112). */
  width?: number;
  /** Força do traço principal (o detalhe na cor da marca fica sempre cheio). */
  lineOpacity?: number;
  strokeWidth?: number;
  className?: string;
  style?: CSSProperties;
}

export function MachineArt({ name, width = 160, lineOpacity = 1, strokeWidth = 2.4, className, style }: MachineArtProps) {
  const [line, accent] = MACHINES[name];
  return (
    <svg viewBox="0 0 160 112" width={width} height={(width * 112) / 160} fill="none" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true" focusable="false" className={className} style={style}>
      <path d={line} stroke="currentColor" strokeOpacity={lineOpacity} />
      <path d={accent} stroke="var(--shapeiro-brand-primary)" />
    </svg>
  );
}

export interface CardArtProps {
  name: MachineName;
  /** Largura do desenho; ele encosta no canto de baixo e o cartão corta a sobra. */
  width?: number;
  lineOpacity?: number;
  className?: string;
}

/**
 * Aparelho no canto de baixo do cartão, atrás do conteúdo. O cartão precisa de
 * `relative isolate overflow-hidden`.
 */
export function CardArt({ name, width = 150, lineOpacity = 0.42, className }: CardArtProps) {
  return (
    <span className={cn('pointer-events-none absolute -z-10 select-none', className ?? '-bottom-3 -right-3')} aria-hidden="true">
      <MachineArt name={name} width={width} lineOpacity={lineOpacity} strokeWidth={2.2} />
    </span>
  );
}

/** A assinatura "//" do Shapeiro: um traço na cor da marca e outro na cor do texto. */
export function SlashMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 18 18" width={18} height={18} aria-hidden="true" focusable="false" className={cn('shrink-0', className)}>
      <path d="M6.5 2.5L2.5 15.5" stroke="var(--shapeiro-brand-primary)" strokeWidth="3" strokeLinecap="round" />
      <path d="M14.5 2.5L10.5 15.5" stroke="currentColor" strokeOpacity="0.5" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
