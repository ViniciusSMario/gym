'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { ArrowDownIcon, ArrowUpIcon, CardArt, ChevronRightIcon, GymArt, Pagination, PlateBars, PlateGauge, STAT_NUMBER, TINT_SOFT, TINT_SURFACE, gymArtFor, type MachineName, type StatTint } from '@shapeiro/ui';
import type { HomeMember } from '@shapeiro/contracts';
import { ptBR } from '../../i18n';
import { fillTemplate } from '../../lib/i18n-format';
import { Avatar } from '../member/parts';

const copy = ptBR.ops.home;
export type Tint = StatTint;
/** Texto de apoio legível em cima de cada tom. */
export const TINT_INK = TINT_SOFT;

export const cardTitle = 'font-display text-[17px] font-semibold tracking-[0em] text-current';
export const bigNumber = STAT_NUMBER;

/** Cartão do painel (tons em `StatTint`). `art` põe um aparelho em traço fino no canto, atrás do conteúdo. */
// `isolate` só com desenho de fundo: sem ele, gaveta e diálogo abertos dentro do cartão ficam por cima da página
export function Panel({ tint = 'plain', className = '', children, testId, art }: { tint?: Tint; className?: string; children: ReactNode; testId?: string; art?: MachineName }) {
  return (
    <section className={`relative ${art ? 'isolate ' : ''}flex min-w-0 flex-col gap-4 overflow-hidden rounded-[22px] p-5 ${TINT_SURFACE[tint]} ${className}`} data-testid={testId}>
      {art && <CardArt name={art} width={140} lineOpacity={tint === 'plain' ? 0.22 : tint === 'dark' ? 0.5 : 0.36} />}
      {children}
    </section>
  );
}

export function PanelHead({ title, hint, action, icon }: { title: ReactNode; hint?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-3">
        {icon && <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[12px] bg-[var(--shapeiro-field)] text-[var(--shapeiro-ink-soft)]">{icon}</span>}
        <div className="min-w-0">
          <h2 className={cardTitle}>{title}</h2>
          {hint && <p className="mt-0.5 text-[12.5px] text-[var(--shapeiro-ink-muted)]">{hint}</p>}
        </div>
      </div>
      {action}
    </div>
  );
}

export function SeeAll({ href, label = copy.seeAll }: { href: string; label?: string }) {
  return (
    <Link href={href} className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[var(--shapeiro-card)] px-3 py-1.5 text-[12px] font-medium text-[var(--shapeiro-ink-soft)] shadow-[0_1px_0_var(--shapeiro-border)] hover:text-[var(--shapeiro-ink)]">
      {label} <ChevronRightIcon size={13} />
    </Link>
  );
}

/** Selo de variação: verde quando a mudança é boa, laranja quando é ruim (para receita, subir é bom; para cancelamento, não). */
export function ChangePill({ value, suffix = '%', goodWhenUp = true, label }: { value: number | null; suffix?: string; goodWhenUp?: boolean; label?: string }) {
  if (value === null) return null;
  const good = value === 0 ? null : (value > 0) === goodWhenUp;
  const tone = good === null ? 'bg-[var(--shapeiro-field)] text-[var(--shapeiro-ink-soft)]'
    : good ? 'bg-[var(--shapeiro-positive-bg)] text-[var(--shapeiro-positive)]' : 'bg-[var(--shapeiro-accent-bg)] text-[var(--shapeiro-accent)]';
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px]">
      <span className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 font-semibold tabular-nums ${tone}`}>
        {value > 0 ? <ArrowUpIcon size={11} /> : value < 0 ? <ArrowDownIcon size={11} /> : null}
        {value > 0 ? '+' : value < 0 ? '−' : ''}{Math.abs(value).toLocaleString('pt-BR')}{suffix}
      </span>
      {label && <span className="opacity-70">{label}</span>}
    </span>
  );
}

/** Barras do início: torre de placas (ver `PlateBars`). */
export const PillBars = PlateBars;

/** Medidor de 0 a 100% numa anilha (ver `PlateGauge`). */
export const ArcGauge = PlateGauge;

export function MemberLine({ member, href, meta, right, testId }: { member: HomeMember; href: string; meta?: ReactNode; right?: ReactNode; testId?: string }) {
  return (
    <li className="flex items-center gap-3 border-b border-[var(--shapeiro-border)] py-2.5 last:border-0" data-testid={testId}>
      <Avatar name={member.name} size={34} />
      <div className="min-w-0 flex-1">
        <Link href={href} className="block truncate text-[14px] font-medium text-[var(--shapeiro-ink)] hover:underline">{member.name}</Link>
        {meta && <div className="truncate text-[12px] text-[var(--shapeiro-ink-muted)]">{meta}</div>}
      </div>
      {right}
    </li>
  );
}

/** Lista vazia: um objeto de academia desenhado (sempre o mesmo para o mesmo texto) e a frase. */
export function Empty({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-[16px] bg-[var(--shapeiro-field)] px-4 py-5 text-center">
      <GymArt name={gymArtFor(text)} size={52} strokeWidth={1.7} className="text-[var(--shapeiro-ink-muted)] opacity-70" />
      <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{text}</p>
    </div>
  );
}

/** Paginação simples para listas do início (8 por página). */
export function Pager({ page, total, onPage }: { page: number; total: number; onPage: (p: number) => void }) {
  if (total <= 1) return null;
  return <Pagination page={page} pages={total} onPage={onPage} summary={fillTemplate(copy.page, { n: page, total })} className="pt-1" />;
}

export function weekdayShort(date: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return copy.weekday[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]!;
}

export function timeIn(iso: string, tz?: string): string {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: tz, hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
}

/** Data (YYYY-MM-DD) do instante no fuso da academia. */
export function dayIn(iso: string, tz?: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
}
