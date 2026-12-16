'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { PERMISSIONS, percentChange, type HomeCheckIns, type HomeDesk, type MyCashResponse } from '@shapeiro/contracts';
import { AlertCircleIcon, ChartIcon, DoorIcon, IdCardIcon, PlusIcon, ReceiptIcon, TINT_SURFACE, TicketIcon, WalletIcon } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { fillTemplate } from '../../lib/i18n-format';
import { brDate, formatCents } from '../../lib/ops-format';
import { hasPermission } from '../../lib/permissions';
import { ADMIN_ROUTES } from '../admin-shell';
import { useSession } from '../session-provider';
import {
  ChangePill, Empty, MemberLine, Panel, PanelHead, PillBars, SeeAll, TINT_INK, bigNumber, dayIn, timeIn, weekdayShort, type Tint,
} from './home-parts';


const copy = ptBR.ops.home;
const OPEN_HOURS = { from: 6, to: 22 };

/** Entradas de hoje com a comparação justa (mesmo horário da semana passada) e as barras por hora. */
export function CheckInHero({ checkIns, tz, tint = 'dark', compact = false, hideAction = false }: { checkIns: HomeCheckIns; tz: string; tint?: Tint; compact?: boolean; hideAction?: boolean }) {
  const { user } = useSession();
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
  const hours = Array.from({ length: OPEN_HOURS.to - OPEN_HOURS.from + 1 }, (_, i) => OPEN_HOURS.from + i);
  return (
    <Panel tint={tint} className="justify-between" testId="home-checkins">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className={`text-[13px] font-medium ${TINT_INK[tint]}`}>{copy.checkInsToday}</p>
          <p className={`${bigNumber} mt-2 ${compact ? 'text-[48px]' : 'text-[64px]'}`} data-testid="home-checkins-today">{checkIns.today}</p>
          <div className="mt-2"><ChangePill value={percentChange(checkIns.today, checkIns.sameTimeLastWeek)} label={copy.vsLastWeek} /></div>
        </div>
        {!hideAction && hasPermission(user, PERMISSIONS.ACCESS_CHECKIN) && (
          <Link href={ADMIN_ROUTES.checkin} className={`inline-flex h-11 items-center gap-2 rounded-full px-5 text-[14px] font-medium hover:opacity-90 ${tint === 'dark' ? 'bg-[var(--shapeiro-accent)] text-white' : 'bg-[var(--shapeiro-ink)] text-[var(--shapeiro-card)]'}`}>
            <DoorIcon size={16} /> {copy.doCheckIn}
          </Link>
        )}
      </div>
      <PillBars ariaLabel={copy.hourBars} height={compact ? 64 : 92}
        values={hours.map((h) => checkIns.byHour[h] ?? 0)} labels={hours.map((h) => (h % 3 === 0 ? `${h}h` : ''))}
        highlight={hour >= OPEN_HOURS.from && hour <= OPEN_HOURS.to ? hour - OPEN_HOURS.from : undefined} format={(v) => `${v}`} />
    </Panel>
  );
}

function CashCard({ cash }: { cash: MyCashResponse | null }) {
  const { user } = useSession();
  const s = cash?.current;
  const tint: Tint = s ? 'brand' : 'sand';
  return (
    <Panel tint={tint} testId="home-cash" art="plate">
      <div className="flex items-center gap-3">
        <span className={`grid h-10 w-10 place-items-center rounded-full bg-[var(--shapeiro-card)] ${TINT_INK[tint]}`}><WalletIcon size={18} /></span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold text-[var(--shapeiro-ink)]">
            {s ? fillTemplate(s.userId === user?.id ? copy.dayReceived : copy.dayReceivedOther, { value: formatCents(s.totals.receivedCents - s.totals.refundedCents), name: s.userName }) : copy.dayEmpty}
          </p>
          <p className={`text-[13px] ${TINT_INK[tint]}`}>{s ? fillTemplate(copy.cashInDrawer, { value: formatCents(s.totals.expectedCashCents) }) : copy.dayEmptyHint}</p>
        </div>
        {s && <SeeAll href={ADMIN_ROUTES.charges} label={copy.goToDay} />}
      </div>
    </Panel>
  );
}

function QuickTile({ href, label, icon, tint }: { href: string; label: string; icon: ReactNode; tint: Tint }) {
  return (
    <Link href={href} className={`flex flex-col justify-between gap-6 rounded-[22px] p-4 transition-transform hover:-translate-y-0.5 ${TINT_SURFACE[tint]}`}>
      <span className={`grid h-9 w-9 place-items-center rounded-full bg-[var(--shapeiro-card)] ${TINT_INK[tint]}`}>{icon}</span>
      <span className="text-[14px] font-semibold text-[var(--shapeiro-ink)]">{label}</span>
    </Link>
  );
}

const memberHref = (id: string, tab = 'financeiro') => `/admin/alunos/${id}?aba=${tab}`;
const daysLeftText = (n: number) => (n === 0 ? copy.expiringIn[0] : n === 1 ? copy.expiringIn[1] : fillTemplate(copy.expiringIn.other, { days: n }));

/** Início da recepção: entradas, caixa, quem paga hoje, quem está devendo, plano acabando e aniversários. */
export function DeskHome({ checkIns, desk, cash, tz }: { checkIns: HomeCheckIns | null; desk: HomeDesk; cash: MyCashResponse | null; tz: string }) {
  const { user } = useSession();
  const tiles = ([
    { href: ADMIN_ROUTES.sell, label: copy.quick.sell, icon: <PlusIcon size={16} />, tint: 'brand', perm: PERMISSIONS.SUBSCRIPTIONS_WRITE },
    { href: ADMIN_ROUTES.checkin, label: copy.quick.checkin, icon: <TicketIcon size={16} />, tint: 'sand', perm: PERMISSIONS.ACCESS_CHECKIN },
    { href: ADMIN_ROUTES.charges, label: copy.quick.charges, icon: <ReceiptIcon size={16} />, tint: 'sand', perm: PERMISSIONS.FINANCE_WRITE },
    { href: ADMIN_ROUTES.members, label: copy.quick.members, icon: <IdCardIcon size={16} />, tint: 'brand', perm: PERMISSIONS.MEMBERS_READ },
  ] as const).filter((t) => hasPermission(user, t.perm));

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12" data-testid="home-desk">
      <div className="lg:col-span-7">{checkIns && <CheckInHero checkIns={checkIns} tz={tz} />}</div>
      <div className="flex flex-col gap-4 lg:col-span-5">
        <CashCard cash={cash} />
        <div className="grid grid-cols-2 gap-3">{tiles.map((t) => <QuickTile key={t.label} href={t.href} label={t.label} icon={t.icon} tint={t.tint} />)}</div>
      </div>

      <Panel className="lg:col-span-4" testId="home-due-today">
        <PanelHead icon={<ReceiptIcon size={16} />} title={copy.dueToday} hint={desk.dueToday.count ? `${desk.dueToday.count} · ${formatCents(desk.dueToday.cents)}` : undefined}
          action={<SeeAll href={`${ADMIN_ROUTES.charges}?aba=open`} />} />
        {desk.dueToday.items.length === 0 ? <Empty text={copy.dueTodayEmpty} /> : (
          <ul>{desk.dueToday.items.map((c) => (
            <MemberLine key={c.chargeId} member={c.member} href={memberHref(c.member.id)} meta={c.description}
              right={<span className="text-[13px] font-semibold tabular-nums text-[var(--shapeiro-ink)]">{formatCents(c.cents)}</span>} />
          ))}</ul>
        )}
      </Panel>

      <Panel className="lg:col-span-4" testId="home-overdue">
        <PanelHead icon={<AlertCircleIcon size={16} />} title={copy.overdue} hint={desk.overdue.count ? fillTemplate(copy.studentsMoney, { count: desk.overdue.members, value: formatCents(desk.overdue.cents) }) : undefined}
          action={<SeeAll href={`${ADMIN_ROUTES.charges}?aba=overdue`} />} />
        {desk.overdue.items.length === 0 ? <Empty text={copy.overdueEmpty} /> : (
          <ul>{desk.overdue.items.map((o) => (
            <MemberLine key={o.member.id} member={o.member} href={memberHref(o.member.id)}
              meta={`${fillTemplate(copy.overdueCount, { count: o.count })} · ${formatCents(o.cents)}`}
              right={<span className="rounded-full bg-[var(--shapeiro-accent-bg)] px-2.5 py-1 text-[12px] font-semibold tabular-nums text-[var(--shapeiro-accent)]">{fillTemplate(copy.overdueDays, { days: o.days })}</span>} />
          ))}</ul>
        )}
      </Panel>

      <Panel className="lg:col-span-4" testId="home-expiring">
        <PanelHead icon={<TicketIcon size={16} />} title={copy.expiring} />
        {desk.expiring.length === 0 ? <Empty text={copy.expiringEmpty} /> : (
          <ul>{desk.expiring.map((e) => (
            <MemberLine key={e.member.id} member={e.member} href={memberHref(e.member.id, 'resumo')} meta={`${e.planName} · ${brDate(e.endsOn)}`}
              right={<span className="rounded-full bg-[var(--shapeiro-warning-bg)] px-2.5 py-1 text-[12px] font-semibold text-[var(--shapeiro-warning)]">{daysLeftText(e.daysLeft)}</span>} />
          ))}</ul>
        )}
        {desk.birthdays.length > 0 && (
          <div className="rounded-[18px] bg-[var(--shapeiro-tint-brand)] p-3" data-testid="home-birthdays">
            <p className={`mb-1 text-[12px] font-semibold ${TINT_INK.brand}`}>{copy.birthdays}</p>
            <ul>{desk.birthdays.map((b) => (
              <MemberLine key={b.member.id} member={b.member} href={memberHref(b.member.id, 'resumo')}
                meta={b.age !== null ? fillTemplate(copy.birthdayAge, { age: b.age }) : undefined} />
            ))}</ul>
          </div>
        )}
      </Panel>

      {checkIns && (
        <>
          <RecentEntries checkIns={checkIns} tz={tz} className="lg:col-span-7" seeAll />
          <WeekPanel checkIns={checkIns} className="lg:col-span-5" />
        </>
      )}
    </div>
  );
}

/** Últimas entradas (liberadas, manuais e barradas), com o horário no fuso da academia. */
export function RecentEntries({ checkIns, tz, className = '', seeAll = false, limit }: { checkIns: HomeCheckIns; tz: string; className?: string; seeAll?: boolean; limit?: number }) {
  const list = limit ? checkIns.recent.slice(0, limit) : checkIns.recent;
  return (
    <Panel className={className} testId="home-recent" art={list.length < 4 ? 'jumpRope' : undefined}>
      <PanelHead icon={<DoorIcon size={16} />} title={copy.recent} action={seeAll ? <SeeAll href={ADMIN_ROUTES.checkin} /> : undefined} />
      {list.length === 0 ? <Empty text={copy.recentEmpty} /> : (
        <ul>{list.map((r, i) => (
          <MemberLine key={`${r.member.id}-${r.at}-${i}`} member={r.member} href={memberHref(r.member.id, 'resumo')}
            meta={`${weekdayShort(dayIn(r.at, tz))} · ${timeIn(r.at, tz)}`}
            right={<EntryPill allowed={r.allowed} manual={r.manual} />} />
        ))}</ul>
      )}
    </Panel>
  );
}

function EntryPill({ allowed, manual }: { allowed: boolean; manual: boolean }) {
  const [text, tone] = !allowed ? [copy.entry.denied, 'bg-[var(--shapeiro-accent-bg)] text-[var(--shapeiro-accent)]']
    : manual ? [copy.entry.manual, 'bg-[var(--shapeiro-warning-bg)] text-[var(--shapeiro-warning)]']
      : [copy.entry.allowed, 'bg-[var(--shapeiro-positive-bg)] text-[var(--shapeiro-positive)]'];
  return <span className={`rounded-full px-2.5 py-1 text-[12px] font-semibold ${tone}`}>{text}</span>;
}

export function WeekPanel({ checkIns, className = '' }: { checkIns: HomeCheckIns; className?: string }) {
  const total = checkIns.week.reduce((t, d) => t + d.count, 0);
  return (
    <Panel className={className} testId="home-week">
      <PanelHead icon={<ChartIcon size={16} />} title={copy.weekBars} hint={fillTemplate(copy.entries, { count: total })} />
      <PillBars ariaLabel={copy.weekBars} values={checkIns.week.map((d) => d.count)} labels={checkIns.week.map((d) => weekdayShort(d.date))}
        highlight={6} height={110} format={(v) => fillTemplate(copy.entries, { count: v })} />
    </Panel>
  );
}
