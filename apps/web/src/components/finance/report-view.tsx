'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { PERMISSIONS } from '@shapeiro/contracts';
import type { ChargeKind, MonthlyReport, PaymentMethod } from '@shapeiro/contracts';
import {
  BarbellBar, BandCard, Button, CardHeading, ChartIcon, ChevronLeftIcon, ChevronRightIcon, InnerCard, LogOutIcon, ReceiptIcon, SkeletonBlock,
  StatTile, WalletIcon, type MachineName, type StatTint,
} from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { financeApi } from '../../lib/api-ops';
import { fillTemplate } from '../../lib/i18n-format';
import { brDate, formatCents, todayIn } from '../../lib/ops-format';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { AdminPageHeader } from '../admin/page-header';
import { AdminAccessDenied, AdminErrorState } from '../admin/page-states';
import { useSession } from '../session-provider';
import { METHOD_ORDER } from './finance-ui';
import { FinanceTabs } from './finance-tabs';

const copy = ptBR.ops.finance.report;
const KINDS: ChargeKind[] = ['MEMBERSHIP', 'ENROLLMENT_FEE', 'CANCELLATION_FEE', 'OTHER'];

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const total = y! * 12 + (m! - 1) + delta;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const text = new Date(Date.UTC(y!, m! - 1, 15)).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function ReportView() {
  const { user, activeUnitId } = useSession();
  const allowed = hasPermission(user, PERMISSIONS.FINANCE_READ);
  const tz = user?.accessibleUnits.find((u) => u.id === activeUnitId)?.timezone ?? user?.organization.timezone;
  const thisMonth = todayIn(tz).slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const loader = useCallback((signal?: AbortSignal) => financeApi.report(month, signal), [month]);
  const report = useApiResource(loader, [month], allowed);

  if (!allowed) return <AdminAccessDenied permission={PERMISSIONS.FINANCE_READ} />;
  const r = report.data;

  return (
    <>
      <AdminPageHeader title={ptBR.ops.finance.hub.title} actions={(
        <div className="flex items-center gap-1.5" role="group" aria-label={copy.month}>
          <Button variant="secondary" size="sm" aria-label={copy.prevMonth} onClick={() => setMonth(shiftMonth(month, -1))} data-testid="report-prev">
            <ChevronLeftIcon size={16} />
          </Button>
          <span className="min-w-[150px] text-center text-[15px] font-medium text-[var(--shapeiro-ink)]" aria-live="polite" data-testid="report-month">
            {monthLabel(month)}
          </span>
          <Button variant="secondary" size="sm" aria-label={copy.nextMonth} onClick={() => setMonth(shiftMonth(month, 1))} disabled={month >= thisMonth}>
            <ChevronRightIcon size={16} />
          </Button>
        </div>
      )} />
      <FinanceTabs />
      <BandCard>
        {report.error && !r ? <AdminErrorState error={report.error} onRetry={() => void report.reload()} />
          : !r ? <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <SkeletonBlock key={i} className="h-28" />)}</div>
            : <ReportBody r={r} />}
      </BandCard>
    </>
  );
}

function Tile({ label, value, hint, testId, tint, art }: { label: string; value: string; hint: string; testId?: string; tint: StatTint; art: MachineName }) {
  return <StatTile label={label} value={value} hint={hint} tint={tint} art={art} testId={testId} />;
}

function ReportBody({ r }: { r: MonthlyReport }) {
  const cancelCount = r.cancellations.reduce((s, c) => s + c.count, 0);
  const methods = METHOD_ORDER.filter((m) => (r.received.byMethod[m] ?? 0) !== 0);
  const kinds = KINDS.filter((k) => (r.received.byKind[k] ?? 0) !== 0);
  return (
    <div className="flex flex-col gap-4" data-testid="report">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile tint="dark" art="plate" label={copy.net} value={formatCents(r.received.netCents)} testId="report-net"
          hint={fillTemplate(copy.netHint, { count: r.received.count, refunds: r.received.refundedCents > 0 ? fillTemplate(copy.refundsPart, { amount: formatCents(r.received.refundedCents) }) : '' })} />
        <Tile tint="brand" art="rings" label={copy.dueTitle} value={formatCents(r.due.totalCents)} hint={fillTemplate(copy.dueHint, { paid: r.due.paidCount, count: r.due.count })} />
        <Tile tint="rose" art="wallBall" label={copy.overdueNow} value={formatCents(r.overdueNow.cents)} hint={fillTemplate(copy.overdueHint, { members: r.overdueNow.members })} testId="report-overdue" />
        <Tile tint="sand" art="bike" label={copy.sales} value={String(r.sales)} hint={fillTemplate(copy.salesHint, { count: cancelCount })} />
      </div>

      <InnerCard className="flex flex-col gap-3">
        <DailyChart days={r.received.daily} />
      </InnerCard>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <InnerCard className="flex flex-col gap-3">
          <CardHeading icon={<WalletIcon size={16} />} title={copy.byMethod} />
          <BarList rows={methods.map((m) => ({ label: ptBR.ops.payment[m as PaymentMethod], cents: r.received.byMethod[m] ?? 0 }))} testId="report-methods" />
          {kinds.length > 0 && (
            <>
              <h3 className="mt-2 text-[13px] font-medium text-[var(--shapeiro-ink)]">{copy.byKind}</h3>
              <BarList rows={kinds.map((k) => ({ label: ptBR.ops.finance.kind[k], cents: r.received.byKind[k] ?? 0 }))} />
            </>
          )}
        </InnerCard>
        <InnerCard className="flex flex-col gap-3">
          <CardHeading icon={<ReceiptIcon size={16} />} title={copy.dueBreakdown} />
          <DueMeter due={r.due} />
        </InnerCard>
        <InnerCard className="flex flex-col gap-3">
          <CardHeading icon={<LogOutIcon size={16} />} title={copy.cancellations} />
          {r.cancellations.length === 0 ? <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.noCancellations}</p> : (
            <ul className="flex flex-col divide-y divide-[var(--shapeiro-border)] text-[14px]">
              {r.cancellations.map((c) => (
                <li key={c.reason} className="flex justify-between py-2"><span>{c.reason}</span><span className="tabular-nums">{c.count}</span></li>
              ))}
            </ul>
          )}
        </InnerCard>
        <InnerCard className="flex flex-col gap-3">
          <CardHeading icon={<WalletIcon size={16} />} title={copy.cash} />
          {r.cash.length === 0 ? <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.noCash}</p> : (
            <ul className="flex flex-col divide-y divide-[var(--shapeiro-border)] text-[14px]" data-testid="report-cash">
              {r.cash.map((c) => (
                <li key={c.userName} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                  <span>
                    <span className="font-medium text-[var(--shapeiro-ink)]">{c.userName}</span>
                    <span className="ml-2 text-[12px] text-[var(--shapeiro-ink-muted)]">
                      {fillTemplate(copy.cashSessions, { count: c.sessions })}{c.alerts > 0 ? ` · ${fillTemplate(copy.cashAlerts, { count: c.alerts })}` : ''}
                    </span>
                  </span>
                  <span className="tabular-nums" style={{ color: c.differenceCents === 0 ? 'var(--shapeiro-ink-soft)' : 'var(--shapeiro-warning)' }}>
                    {ptBR.ops.finance.cash.difference} {formatCents(c.differenceCents)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </InnerCard>
      </div>
    </div>
  );
}

/** Lista com barra proporcional (uma cor só, valor escrito ao lado). */
function BarList({ rows, testId }: { rows: Array<{ label: string; cents: number }>; testId?: string }) {
  if (rows.length === 0) return <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{ptBR.ops.finance.cash.noEntries}</p>;
  const max = Math.max(1, ...rows.map((row) => Math.abs(row.cents)));
  return (
    <ul className="flex flex-col gap-2.5" data-testid={testId}>
      {rows.map((row) => (
        <li key={row.label} className="grid grid-cols-[110px_1fr_auto] items-center gap-3 text-[13px]">
          <span className="truncate text-[var(--shapeiro-ink-soft)]">{row.label}</span>
          <BarbellBar percent={Math.max(2, (Math.abs(row.cents) / max) * 100)} size="sm" />
          <span className="tabular-nums font-medium text-[var(--shapeiro-ink)]">{formatCents(row.cents)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Vencimentos do mês: pago, em aberto e vencido numa barra só, com rótulo e valor de cada parte. */
function DueMeter({ due }: { due: MonthlyReport['due'] }) {
  const parts = [
    { label: copy.paid, cents: due.paidCents, color: 'var(--shapeiro-positive)' },
    { label: copy.open, cents: due.openCents - due.overdueCents, color: 'var(--shapeiro-ink-muted)' },
    { label: copy.overdue, cents: due.overdueCents, color: 'var(--shapeiro-warning)' },
  ];
  const total = Math.max(1, due.totalCents);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex h-3 gap-[2px] overflow-hidden rounded-full bg-[var(--shapeiro-track)]" role="img"
        aria-label={parts.map((p) => `${p.label}: ${formatCents(p.cents)}`).join(', ')}>
        {parts.filter((p) => p.cents > 0).map((p) => (
          <span key={p.label} style={{ width: `${(p.cents / total) * 100}%`, background: p.color }} />
        ))}
      </div>
      <ul className="flex flex-col gap-1.5 text-[13px]">
        {parts.map((p) => (
          <li key={p.label} className="flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2 text-[var(--shapeiro-ink-soft)]">
              <span aria-hidden className="h-2.5 w-2.5 rounded-[3px]" style={{ background: p.color }} />{p.label}
            </span>
            <span className="tabular-nums text-[var(--shapeiro-ink)]">{formatCents(p.cents)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const H = 168;
const PAD = { top: 12, right: 8, bottom: 22, left: 8 };
function barPath(x: number, y: number, w: number, h: number): string {
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/** Recebido por dia do mês: uma série, sem legenda; passar o mouse mostra o valor; tabela ao lado. */
function DailyChart({ days }: { days: MonthlyReport['received']['daily'] }) {
  const [hover, setHover] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(600);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => { if (entry) setW(Math.max(280, Math.round(entry.contentRect.width))); });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const max = Math.max(1, ...days.map((d) => d.cents));
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const slot = innerW / days.length;
  const barW = Math.max(2, Math.min(16, slot - 3));
  const y = (v: number) => PAD.top + innerH - (Math.max(0, v) / max) * innerH;
  const hovered = hover === null ? null : days[hover]!;
  const withMoney = days.filter((d) => d.cents !== 0);

  return (
    <figure className="flex flex-col gap-2" data-testid="report-daily">
      <figcaption><CardHeading icon={<ChartIcon size={16} />} title={copy.daily} /></figcaption>
      <div className="relative" ref={box}>
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block overflow-visible" role="img"
          aria-label={`${copy.daily}. ${withMoney.map((d) => `${brDate(d.date)}: ${formatCents(d.cents)}`).join('; ')}`}
          onMouseLeave={() => setHover(null)}>
          <line x1={PAD.left} x2={W - PAD.right} y1={y(0)} y2={y(0)} stroke="var(--shapeiro-border)" strokeWidth={1} />
          {hover !== null && <rect x={PAD.left + slot * hover} y={PAD.top} width={slot} height={innerH} rx={3} fill="var(--shapeiro-hover)" />}
          {days.map((d, i) => {
            const x = PAD.left + slot * i + (slot - barW) / 2;
            return (
              <g key={d.date}>
                {d.cents > 0 && <path d={barPath(x, y(d.cents), barW, y(0) - y(d.cents))} fill="var(--shapeiro-brand-primary)" />}
                {(i === 0 || (i + 1) % 5 === 0) && (
                  <text x={PAD.left + slot * i + slot / 2} y={H - 6} textAnchor="middle" className="fill-[var(--shapeiro-ink-muted)] text-[10px] tabular-nums">{i + 1}</text>
                )}
                <rect x={PAD.left + slot * i} y={PAD.top} width={slot} height={innerH + PAD.bottom} fill="transparent"
                  onMouseEnter={() => setHover(i)} />
              </g>
            );
          })}
        </svg>
        {hovered && (
          <div className="pointer-events-none absolute top-0 rounded-[10px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] px-2.5 py-1.5 text-[12px] shadow-[var(--shapeiro-shadow-menu)]"
            style={{ left: Math.min(W - 130, Math.max(0, PAD.left + slot * hover! + slot / 2 - 60)) }}>
            <p className="text-[var(--shapeiro-ink-muted)]">{brDate(hovered.date)}</p>
            <p className="font-medium tabular-nums text-[var(--shapeiro-ink)]">{formatCents(hovered.cents)}</p>
          </div>
        )}
      </div>
      {withMoney.length > 0 && (
        <details className="text-[13px]">
          <summary className="cursor-pointer text-[var(--shapeiro-ink-soft)]">{copy.dailyTable}</summary>
          <table className="mt-2 w-full max-w-sm text-left tabular-nums">
            <thead><tr className="text-[var(--shapeiro-ink-muted)]"><th className="py-1 font-normal">{copy.day}</th><th className="py-1 text-right font-normal">{copy.amount}</th></tr></thead>
            <tbody>
              {withMoney.map((d) => (
                <tr key={d.date} className="border-t border-[var(--shapeiro-border)]"><td className="py-1">{brDate(d.date)}</td><td className="py-1 text-right">{formatCents(d.cents)}</td></tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </figure>
  );
}
