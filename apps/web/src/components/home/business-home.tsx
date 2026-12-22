'use client';

import { useCallback } from 'react';
import Link from 'next/link';
import { PERMISSIONS } from '@shapeiro/contracts';
import { ActivityIcon, BarbellBar, CalendarIcon, ChartIcon, ReceiptIcon, StatTile, type MachineName } from '@shapeiro/ui';
import { percentChange, type HomeBusiness, type HomeCheckIns, type HomeCoach, type HomeDesk } from '@shapeiro/contracts';
import { ptBR } from '../../i18n';
import { fillTemplate } from '../../lib/i18n-format';
import { brDate, formatCents } from '../../lib/ops-format';
import { subscriptionsApi } from '../../lib/api-ops';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { ADMIN_ROUTES } from '../admin-shell';
import { useSession } from '../session-provider';
import { CheckInHero, WeekPanel } from './desk-home';
import { ArcGauge, ChangePill, Empty, MemberLine, Panel, PanelHead, PillBars, SeeAll, type Tint } from './home-parts';
import { AttentionList } from './coach-home';

const copy = ptBR.ops.home;
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const compactMoney = (cents: number) => (Math.abs(cents) >= 100_000_00
  ? `R$ ${(cents / 100_000_00).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`
  : Math.abs(cents) >= 1_000_00 ? `R$ ${(cents / 1_000_00).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil` : formatCents(cents));

function Kpi({ tint, label, value, extra, testId, art, href }: { tint: Tint; label: string; value: string; extra?: React.ReactNode; testId?: string; art: MachineName; href: string }) {
  return (
    <Link href={href} className="block rounded-[22px] transition-transform duration-200 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--shapeiro-ink)]" aria-label={`${label}: ${value}`}>
      <StatTile tint={tint} art={art} label={label} value={value} hint={extra} className="h-full" testId={testId} />
    </Link>
  );
}

/** Calendário do mês (referência "Month activity"): cada dia pintado pela quantidade de entradas. */
function MonthCalendar({ checkIns, today }: { checkIns: HomeCheckIns; today: string }) {
  const [y, m] = today.split('-').map(Number) as [number, number];
  const first = new Date(Date.UTC(y, m - 1, 1));
  const lead = (first.getUTCDay() + 6) % 7; // segunda primeiro
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const counts = new Map(checkIns.month.map((d) => [d.date, d.count]));
  const max = Math.max(1, ...checkIns.month.map((d) => d.count));
  const total = checkIns.month.reduce((t, d) => t + d.count, 0);
  const cells: Array<string | null> = [...Array.from({ length: lead }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => `${today.slice(0, 8)}${String(i + 1).padStart(2, '0')}`)];
  return (
    <Panel className="lg:col-span-5" testId="home-calendar">
      <PanelHead icon={<CalendarIcon size={16} />} title={copy.calendarTitle} hint={fillTemplate(copy.calendarTotal, { count: total })} action={<SeeAll href={ADMIN_ROUTES.checkin} />} />
      <div className="grid grid-cols-7 gap-1.5 text-center">
        {['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'].map((d) => <span key={d} className="pb-1 text-[11px] text-[var(--shapeiro-ink-muted)]">{d}</span>)}
        {cells.map((date, i) => {
          if (!date) return <span key={`x${i}`} />;
          const n = counts.get(date);
          const future = date > today;
          const level = n === undefined || n === 0 ? 0 : Math.ceil((n / max) * 4);
          const label = fillTemplate(copy.calendarDay, { date: brDate(date), count: n ?? 0 });
          return (
            <span key={date} title={future ? undefined : label} aria-label={future ? undefined : label}
              className={`relative flex aspect-square flex-col items-center justify-center rounded-[12px] text-[12px] tabular-nums ${date === today
                ? 'bg-[var(--shapeiro-card)] font-semibold text-[var(--shapeiro-ink)] shadow-[0_0_0_1.5px_var(--shapeiro-ink)]'
                : future ? 'text-[var(--shapeiro-ink-muted)] opacity-50' : 'text-[var(--shapeiro-ink)]'}`}
              style={!future && date !== today && level > 0 ? { background: `color-mix(in srgb, var(--shapeiro-brand-primary) ${4 + level * 10}%, transparent)` } : undefined}>
              {Number(date.slice(8))}
              {!future && n !== undefined && n > 0 && <span className="text-[9px] leading-none text-[var(--shapeiro-ink-muted)]">{n}</span>}
            </span>
          );
        })}
      </div>
    </Panel>
  );
}

/** Início do dono e do gestor: o mês em números, a frequência, quem precisa de acompanhamento e quem deve. */
/** Desconto acima do limite da recepção esperando o dono: aparece só quando tem algum. */
function PendingDiscounts() {
  const { user } = useSession();
  const allowed = hasPermission(user, PERMISSIONS.SUBSCRIPTIONS_DISCOUNT_APPROVE);
  const loader = useCallback((signal?: AbortSignal) => subscriptionsApi.pendingDiscounts(signal), []);
  const pending = useApiResource(loader, [], allowed);
  const count = pending.data?.items.length ?? 0;
  if (!allowed || count === 0) return null;
  return (
    <Link href={ADMIN_ROUTES.approvals} data-testid="home-pending-discounts"
      className="flex items-center justify-between gap-3 rounded-[22px] bg-[var(--shapeiro-tint-sand)] px-5 py-4 text-[15px] font-medium text-[var(--shapeiro-ink)] transition-transform hover:-translate-y-0.5 lg:col-span-12">
      <span>{fillTemplate(count === 1 ? copy.pendingDiscountsOne : copy.pendingDiscounts, { count })}</span>
      <span className="text-[13px] text-[var(--shapeiro-ink-soft)]">{copy.pendingDiscountsAction} →</span>
    </Link>
  );
}

export function BusinessHome({ business, coach, desk, checkIns, today, tz }: {
  business: HomeBusiness; coach: HomeCoach | null; desk: HomeDesk | null; checkIns: HomeCheckIns | null; today: string; tz: string;
}) {
  const revenueChange = percentChange(business.revenueToDateCents, business.revenuePrevToDateCents);
  const activeDelta = business.activeMembers - business.activeMembers30dAgo;
  const maxPlan = Math.max(1, ...business.planMix.map((p) => p.count));
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12" data-testid="home-business">
      <PendingDiscounts />
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:col-span-12 lg:grid-cols-4">
        <Kpi tint="dark" art="kettlebell" href="/admin/alunos?situacao=ACTIVE" label={copy.activeMembers} value={String(business.activeMembers)} testId="home-kpi-active"
          extra={<ChangePill value={activeDelta} suffix="" label={copy.vs30d} />} />
        <Kpi tint="brand" art="plate" href={ADMIN_ROUTES.report} label={copy.receivedMonth} value={compactMoney(business.revenueToDateCents)} testId="home-kpi-revenue"
          extra={<ChangePill value={revenueChange} label={copy.vsPrevMonth} />} />
        <Kpi tint="rose" art="stopwatch" href="/admin/alunos?situacao=PAST_DUE" label={copy.overdueTotal} value={compactMoney(business.overdueCents)} testId="home-kpi-overdue"
          extra={fillTemplate(copy.overdueMembers, { count: business.overdueMembers })} />
        <Kpi tint="sand" art="jumpRope" href={ADMIN_ROUTES.members} label={copy.newVsCanceled} value={`+${business.newThisMonth} / −${business.cancellationsThisMonth}`} testId="home-kpi-flow"
          extra={`${fillTemplate(copy.newCount, { count: business.newThisMonth })} · ${fillTemplate(copy.canceledCount, { count: business.cancellationsThisMonth })}`} />
      </div>

      <Panel className="lg:col-span-8" testId="home-revenue">
        <PanelHead icon={<ChartIcon size={16} />} title={copy.revenueTitle} hint={copy.revenueHint} action={<SeeAll href={ADMIN_ROUTES.report} label={copy.seeReport} />} />
        <PillBars ariaLabel={copy.revenueTitle} height={230} values={business.revenueMonths.map((r) => r.cents)}
          labels={business.revenueMonths.map((r) => MONTHS[Number(r.month.slice(5)) - 1]!)} highlight={5} format={formatCents} />
      </Panel>

      <Panel className="items-stretch lg:col-span-4" testId="home-engaged">
        <PanelHead icon={<ActivityIcon size={16} />} title={copy.engagedTitle} hint={copy.engagedHint} />
        <ArcGauge percent={business.engagedPercent} label={`${business.engagedPercent}% ${copy.engagedHint}`} />
        <div className="flex flex-col gap-2 border-t border-[var(--shapeiro-border)] pt-3">
          <span className="text-[12px] font-medium text-[var(--shapeiro-ink-muted)]">{copy.planMix}</span>
          {business.planMix.map((p) => (
            <div key={p.planName} className="flex items-center gap-2 text-[13px]">
              <span className="w-28 shrink-0 truncate text-[var(--shapeiro-ink)]">{p.planName}</span>
              <BarbellBar percent={(p.count / maxPlan) * 100} size="sm" />
              <span className="w-6 text-right tabular-nums text-[var(--shapeiro-ink-soft)]">{p.count}</span>
            </div>
          ))}
        </div>
      </Panel>

      {checkIns && <MonthCalendar checkIns={checkIns} today={today} />}
      {checkIns && (
        <div className="flex flex-col gap-4 lg:col-span-7">
          <CheckInHero checkIns={checkIns} tz={tz} tint="sand" compact />
          <WeekPanel checkIns={checkIns} />
        </div>
      )}

      {coach && <AttentionList coach={coach} className="lg:col-span-7" compact />}

      {desk && (
        <Panel className="lg:col-span-5" testId="home-desk-summary">
          <PanelHead icon={<ReceiptIcon size={16} />} title={copy.overdue} hint={desk.overdue.count ? fillTemplate(copy.studentsMoney, { count: desk.overdue.members, value: formatCents(desk.overdue.cents) }) : undefined}
            action={<SeeAll href={`${ADMIN_ROUTES.charges}?aba=overdue`} />} />
          {desk.overdue.items.length === 0 ? <Empty text={copy.overdueEmpty} /> : (
            <ul>{desk.overdue.items.slice(0, 6).map((o) => (
              <MemberLine key={o.member.id} member={o.member} href={`/admin/alunos/${o.member.id}?aba=financeiro`}
                meta={`${fillTemplate(copy.overdueCount, { count: o.count })} · ${formatCents(o.cents)}`}
                right={<span className="rounded-full bg-[var(--shapeiro-accent-bg)] px-2.5 py-1 text-[12px] font-semibold tabular-nums text-[var(--shapeiro-accent)]">{fillTemplate(copy.overdueDays, { days: o.days })}</span>} />
            ))}</ul>
          )}
          {desk.expiring.length > 0 && (
            <p className="rounded-[14px] bg-[var(--shapeiro-warning-bg)] px-3 py-2 text-[12px] font-medium text-[var(--shapeiro-warning)]">
              {copy.expiring}: {desk.expiring.map((e) => e.member.name).join(', ')}
            </p>
          )}
        </Panel>
      )}
    </div>
  );
}

