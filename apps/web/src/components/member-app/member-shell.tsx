'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { ActivityIcon, Button, CalendarIcon, DumbbellIcon, HomeIcon, QrIcon, TimerIcon, UserIcon } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { BrandIcon } from '../brand/brand-image';
import { useMemberSession } from './member-session';

const copy = ptBR.memberApp;

/** Moldura do app: cabeçalho com o QR de entrada e a conta sempre à mão, conteúdo em coluna de celular e abas fixas embaixo. */
export function MemberShell({ children }: { children: ReactNode }) {
  const { status, profile, retry } = useMemberSession();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (status === 'anonymous') router.replace('/app/entrar');
  }, [status, router]);

  if (status === 'offline') {
    return (
      <MemberFrame>
        <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-6 text-center">
          <p className="text-[15px] text-[var(--shapeiro-ink)]">{copy.offline}</p>
          <Button variant="secondary" onClick={retry}>{copy.retry}</Button>
        </div>
      </MemberFrame>
    );
  }
  if (status !== 'ready' || !profile) {
    return <MemberFrame><p className="px-5 py-16 text-center text-[14px] text-[var(--shapeiro-ink-muted)]" role="status">{copy.loading}</p></MemberFrame>;
  }

  const tabs = [
    { href: '/app', label: copy.nav.today, icon: HomeIcon, exact: true },
    ...(profile.workoutsEnabled ? [{ href: '/app/treino', label: copy.nav.workout, icon: DumbbellIcon }] : []),
    ...(profile.scheduleEnabled ? [{ href: '/app/aulas', label: copy.nav.classes, icon: CalendarIcon }] : []),
    ...(profile.crossfitEnabled ? [{ href: '/app/wod', label: copy.nav.wod, icon: TimerIcon }] : []),
    { href: '/app/evolucao', label: copy.nav.progress, icon: ActivityIcon },
  ];

  return (
    <MemberFrame>
      <header className="print:hidden sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-[var(--shapeiro-border)] bg-[var(--shapeiro-paper)]/90 px-5 pb-3 pt-[max(12px,env(safe-area-inset-top))] backdrop-blur">
        <div className="flex min-w-0 items-center gap-2.5">
          <BrandIcon className="h-8 w-8 shrink-0" />
          <p className="truncate font-display text-[15px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]" data-testid="member-academy">{profile.academy.name}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Link href="/app/checkin" aria-current={pathname === '/app/checkin' ? 'page' : undefined} data-testid="member-tab-checkin"
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[var(--shapeiro-brand-primary)] px-4 text-[13px] font-semibold text-[var(--shapeiro-on-brand)] transition-transform active:scale-[0.97]">
            <QrIcon size={16} />{copy.nav.checkin}
          </Link>
          <Link href="/app/conta" aria-label={copy.nav.account} aria-current={pathname === '/app/conta' ? 'page' : undefined} data-testid="member-account-link"
            className={`flex h-10 w-10 items-center justify-center rounded-full border border-[var(--shapeiro-border)] text-[var(--shapeiro-ink)] ${pathname === '/app/conta' ? 'bg-[var(--shapeiro-hover)]' : 'bg-[var(--shapeiro-card)]'}`}>
            <UserIcon size={18} />
          </Link>
        </div>
      </header>
      <main className="flex flex-col gap-4 px-4 pb-28 pt-4 print:p-0">{children}</main>
      <nav aria-label={copy.title}
        className="print:hidden fixed inset-x-0 bottom-0 z-30 border-t border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] pb-[env(safe-area-inset-bottom)]">
        <ul className="mx-auto flex max-w-md">
          {tabs.map((tab) => {
            const active = tab.exact ? pathname === tab.href : pathname?.startsWith(tab.href);
            const Icon = tab.icon;
            return (
              <li key={tab.href} className="flex-1">
                <Link href={tab.href} aria-current={active ? 'page' : undefined} data-testid={`member-tab-${tab.href.split('/')[2] ?? 'hoje'}`}
                  className={`flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${active ? 'text-[var(--shapeiro-ink)]' : 'text-[var(--shapeiro-ink-muted)]'}`}>
                  <span className={`flex h-7 w-12 items-center justify-center rounded-full ${active ? 'bg-[var(--shapeiro-hover)]' : ''}`}><Icon size={19} /></span>
                  {tab.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </MemberFrame>
  );
}

export function MemberFrame({ children }: { children: ReactNode }) {
  return <div className="mx-auto min-h-[100dvh] w-full max-w-md bg-[var(--shapeiro-paper)] print:min-h-0 print:max-w-none">{children}</div>;
}

/** Título de seção dentro das telas do app. */
export function MemberHeading({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 px-1">
      <h2 className="font-display text-[16px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]">{children}</h2>
      {action}
    </div>
  );
}
