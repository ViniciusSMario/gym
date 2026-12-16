'use client';

import { useCallback } from 'react';
import Link from 'next/link';
import type { WorkoutDay } from '@shapeiro/contracts';
import { ArrowRightIcon, ErrorState, FocusCard, InnerCard, SkeletonBlock, TrophyIcon } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { plural } from '../../i18n/member-app.pt-BR';
import { memberApi } from '../../lib/member-api';
import { fillTemplate } from '../../lib/i18n-format';
import { isoToBrDate } from '../../lib/ops-format';
import { useApiResource } from '../../lib/use-api-resource';
import { wodSummary } from '../crossfit/wod-format';
import { MemberHeading } from './member-shell';
import { useMemberSession } from './member-session';

const copy = ptBR.memberApp.today;

export const dayTitle = (day: Pick<WorkoutDay, 'label' | 'name'>) => `Treino ${day.label}${day.name ? ` · ${day.name}` : ''}`;

export function MemberError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <ErrorState title={ptBR.errors.genericTitle} description={message} retryLabel={ptBR.memberApp.retry} onRetry={onRetry} />;
}

export function MemberLoading() {
  return (
    <div className="flex flex-col gap-3" role="status" aria-label={ptBR.memberApp.loading}>
      <SkeletonBlock className="h-8 w-2/3" />
      <SkeletonBlock className="h-40 w-full" />
      <SkeletonBlock className="h-24 w-full" />
    </div>
  );
}

export function MemberTodayView() {
  const { profile } = useMemberSession();
  const loader = useCallback((signal?: AbortSignal) => memberApi.today(signal), []);
  const today = useApiResource(loader, [], true);

  if (today.error) return <MemberError message={today.error.message} onRetry={today.reload} />;
  const data = today.data;
  if (!data) return <MemberLoading />;

  const plan = data.plan;
  const suggested = plan?.days.find((d) => d.id === data.suggestedDayId) ?? plan?.days[0] ?? null;
  const others = plan?.days.filter((d) => d.id !== suggested?.id) ?? [];
  const target = data.weeklyTarget;

  return (
    <>
      <section className="flex flex-col gap-2 px-1 pt-1">
        <h1 className="font-display text-[26px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]" data-testid="member-greeting">
          {fillTemplate(copy.greeting, { name: profile?.firstName ?? '' })}
        </h1>
        <div className="flex items-center gap-3">
          {target && (
            <div className="flex gap-1" aria-hidden="true">
              {Array.from({ length: target }, (_, i) => (
                <span key={i} className={`h-2 w-5 rounded-full ${i < data.sessionsThisWeek ? 'bg-[var(--shapeiro-positive)]' : 'bg-[var(--shapeiro-track)]'}`} />
              ))}
            </div>
          )}
          <p className="text-[13px] tabular-nums text-[var(--shapeiro-ink-muted)]" data-testid="member-week">
            {target ? fillTemplate(copy.week, { count: data.sessionsThisWeek, target }) : fillTemplate(copy.weekNoTarget, { count: data.sessionsThisWeek, noun: plural(data.sessionsThisWeek, 'treino', 'treinos') })}
          </p>
        </div>
      </section>

      {plan && suggested ? (
        <FocusCard eyebrow={copy.suggested} title={dayTitle(suggested)} subtitle={`${plan.name} · ${fillTemplate(copy.exercises, { count: suggested.items.length, noun: plural(suggested.items.length, 'exercício', 'exercícios') })}`} data-testid="member-today-plan">
          <div className="flex flex-col gap-3 border-t border-[var(--shapeiro-focus-border)] pt-4">
            <ul className="flex flex-col gap-1 text-[13px] text-[var(--shapeiro-focus-muted)]">
              {suggested.items.slice(0, 4).map((item) => (
                <li key={item.id} className="flex justify-between gap-3"><span className="truncate">{item.exercise.name}</span><span className="shrink-0 tabular-nums">{item.sets} × {item.reps}</span></li>
              ))}
              {suggested.items.length > 4 && <li>+{suggested.items.length - 4}</li>}
            </ul>
            <Link href={`/app/treino?dia=${suggested.id}`} data-testid="member-start-workout"
              className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-[var(--shapeiro-pure-white)] text-[15px] font-semibold text-[#14161b] transition-transform active:scale-[0.98]">
              {copy.start}<ArrowRightIcon size={16} />
            </Link>
          </div>
        </FocusCard>
      ) : (
        <InnerCard className="flex flex-col gap-1.5" data-testid="member-no-plan">
          <p className="font-display text-[16px] font-semibold text-[var(--shapeiro-ink)]">{copy.noPlanTitle}</p>
          <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.noPlanText}</p>
        </InnerCard>
      )}

      {others.length > 0 && (
        <section className="flex flex-col gap-2">
          <MemberHeading>{copy.other}</MemberHeading>
          <div className="flex flex-wrap gap-2">
            {others.map((d) => (
              <Link key={d.id} href={`/app/treino?dia=${d.id}`}
                className="inline-flex h-10 items-center rounded-full border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] px-4 text-[13px] font-medium text-[var(--shapeiro-ink)]">
                {dayTitle(d)}
              </Link>
            ))}
          </div>
        </section>
      )}

      {data.wods.length > 0 && (
        <section className="flex flex-col gap-2">
          <MemberHeading>{copy.wods}</MemberHeading>
          {data.wods.map((w) => (
            <Link key={w.id} href={`/app/wod/${w.id}`} data-testid="member-today-wod">
              <InnerCard className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-display text-[16px] font-semibold text-[var(--shapeiro-ink)]">{w.title}</p>
                  <p className="text-[12px] text-[var(--shapeiro-ink-muted)]">{wodSummary(w)}</p>
                  <p className="mt-1 text-[13px] font-medium text-[var(--shapeiro-ink)]">
                    {w.myScore ? fillTemplate(copy.myScore, { score: w.myScore }) : w.scoreType === 'NONE' ? null : copy.noScore}
                  </p>
                </div>
                {w.myScore ? <TrophyIcon size={20} className="shrink-0 text-[var(--shapeiro-positive)]" /> : <ArrowRightIcon size={18} className="shrink-0 text-[var(--shapeiro-ink-muted)]" />}
              </InnerCard>
            </Link>
          ))}
        </section>
      )}

      {data.lastSession && (
        <section className="flex flex-col gap-2">
          <MemberHeading>{copy.last}</MemberHeading>
          <InnerCard className="text-[13px] text-[var(--shapeiro-ink-muted)]" data-testid="member-last-session">
            {fillTemplate(copy.lastLine, {
              day: dayTitle({ label: data.lastSession.dayLabel, name: data.lastSession.dayName }),
              date: isoToBrDate(data.lastSession.performedAt, profile?.academy.timezone),
              sets: data.lastSession.sets.length,
              noun: plural(data.lastSession.sets.length, 'série', 'séries'),
            })}
          </InnerCard>
        </section>
      )}

      {profile && (profile.academy.phone || profile.academy.address || profile.academy.instagram || profile.academy.openingHours) && (
        <section className="flex flex-col gap-2">
          <MemberHeading>{copy.academy}</MemberHeading>
          <InnerCard className="flex flex-col gap-1.5 text-[13px] text-[var(--shapeiro-ink-soft)]" data-testid="member-academy-contact">
            {profile.academy.openingHours && <p className="whitespace-pre-line">{profile.academy.openingHours}</p>}
            {profile.academy.address && <p>{profile.academy.address}</p>}
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {profile.academy.phone && (
                <a className="font-medium text-[var(--shapeiro-ink)] underline underline-offset-2" target="_blank" rel="noreferrer"
                  href={`https://wa.me/55${profile.academy.phone.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '')}`}>{copy.whatsapp}</a>
              )}
              {profile.academy.instagram && (
                <a className="font-medium text-[var(--shapeiro-ink)] underline underline-offset-2" target="_blank" rel="noreferrer"
                  href={`https://instagram.com/${profile.academy.instagram.replace(/^@/, '')}`}>@{profile.academy.instagram.replace(/^@/, '')}</a>
              )}
            </div>
          </InnerCard>
        </section>
      )}
    </>
  );
}
