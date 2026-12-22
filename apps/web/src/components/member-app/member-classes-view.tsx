'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { MEMBER_BOOKING_MESSAGES, type MemberClass, type MemberClassesResponse } from '@shapeiro/contracts';
import { Button, CheckIcon, ConfirmDialog, InnerCard } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { apiErrorFeedback } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { memberApi } from '../../lib/member-api';
import { addDaysTo } from '../../lib/ops-format';
import { useApiResource } from '../../lib/use-api-resource';
import { FormAlert } from '../admin/form-alert';
import { classDayLabel, classWeekdayShort, MemberClassCard } from './member-class-card';
import { MemberHeading } from './member-shell';
import { MemberError, MemberLoading } from './member-today-view';

const copy = ptBR.memberApp.classes;
const keyOf = (c: MemberClass) => `${c.scheduleId}|${c.date}`;

function daysOf(data: MemberClassesResponse): string[] {
  const out: string[] = [];
  for (let d = data.today; d <= data.until; d = addDaysTo(d, 1)) out.push(d);
  return out;
}

/** Aulas da academia: o aluno escolhe o dia, reserva e cancela a própria vaga. */
export function MemberClassesView() {
  const loader = useCallback((signal?: AbortSignal) => memberApi.classes(signal), []);
  const resource = useApiResource(loader, [], true);
  const { data, reload, setData } = resource;
  const [day, setDay] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ key: string; message: string } | null>(null);
  const [canceling, setCanceling] = useState<MemberClass | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);

  // Voltar para o app mostra as vagas de agora, não as de quando a tela foi aberta
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') void reload(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [reload]);

  const days = useMemo(() => (data ? daysOf(data) : []), [data]);
  if (!data) return resource.error ? <MemberError message={resource.error.message} onRetry={() => void reload()} /> : <MemberLoading />;

  const mine = data.classes.filter((c) => c.canCancel);
  const activeDay = day && days.includes(day) ? day : data.classes.find((c) => c.problem !== 'CLASS_OVER')?.date ?? data.today;
  const ofDay = data.classes.filter((c) => c.date === activeDay);
  // A aula que já começou só interessa a quem está nela
  const list = ofDay.filter((c) => c.booking || c.problem !== 'CLASS_OVER');

  const book = async (c: MemberClass) => {
    setPending(keyOf(c)); setProblem(null);
    try {
      setData(await memberApi.bookClass({ scheduleId: c.scheduleId, classDate: c.date }));
    } catch (err) {
      setProblem({ key: keyOf(c), message: apiErrorFeedback(err).message });
      void reload(); // a última vaga pode ter saído enquanto a tela estava aberta
    } finally {
      setPending(null);
    }
  };
  const cancel = async () => {
    if (!canceling?.booking) return;
    setPending(keyOf(canceling)); setCancelError(null);
    try {
      setData(await memberApi.cancelClass(canceling.booking.id));
      setCanceling(null);
    } catch (err) {
      setCancelError(apiErrorFeedback(err).message);
    } finally {
      setPending(null);
    }
  };
  const cancelButton = (c: MemberClass) => (
    <Button variant="secondary" size="sm" className="h-10" onClick={() => { setProblem(null); setCancelError(null); setCanceling(c); }} data-testid="class-cancel">{copy.cancel}</Button>
  );

  return (
    <>
      <h1 className="px-1 font-display text-[24px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]">{copy.title}</h1>

      {mine.length > 0 && (
        <section className="flex flex-col gap-2" data-testid="member-my-classes">
          <MemberHeading>{copy.mine}</MemberHeading>
          {mine.map((c) => (
            <MemberClassCard key={keyOf(c)} item={c} day={classDayLabel(c.date, data.today)} testId="member-booked-class">
              <div className="flex justify-end">{cancelButton(c)}</div>
            </MemberClassCard>
          ))}
        </section>
      )}

      <section className="flex flex-col gap-3">
        <MemberHeading>{copy.pick}</MemberHeading>
        <div role="tablist" aria-label={copy.pick} className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          {days.map((d) => {
            const active = d === activeDay;
            const booked = data.classes.some((c) => c.date === d && c.canCancel);
            return (
              <button key={d} type="button" role="tab" aria-selected={active} aria-label={classDayLabel(d, data.today)} data-testid={`class-day-${d}`}
                onClick={() => { setDay(d); setProblem(null); }}
                className={`relative flex h-16 w-14 shrink-0 flex-col items-center justify-center rounded-[16px] border transition-colors ${active ? 'border-transparent bg-[var(--shapeiro-ink)] text-[var(--shapeiro-paper)]' : 'border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] text-[var(--shapeiro-ink)]'}`}>
                <span className={`text-[12px] ${active ? '' : 'text-[var(--shapeiro-ink-muted)]'}`}>{d === data.today ? copy.today : classWeekdayShort(d)}</span>
                <span className="text-[18px] font-semibold tabular-nums">{Number(d.slice(8, 10))}</span>
                {booked && <span aria-hidden="true" className="absolute bottom-1.5 h-1.5 w-1.5 rounded-full bg-[var(--shapeiro-positive)]" />}
              </button>
            );
          })}
        </div>

        {data.classes.length === 0 ? (
          <InnerCard className="text-[14px] text-[var(--shapeiro-ink-muted)]">{copy.empty}</InnerCard>
        ) : list.length === 0 ? (
          <InnerCard className="text-[14px] text-[var(--shapeiro-ink-muted)]">{ofDay.length ? copy.emptyToday : copy.emptyDay}</InnerCard>
        ) : list.map((c) => {
          const key = keyOf(c);
          return (
            <MemberClassCard key={key} item={c}>
              {problem?.key === key && <FormAlert message={problem.message} />}
              {c.canceled ? null : c.booking ? (
                <div className="flex items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[var(--shapeiro-positive)]" data-testid="class-booked"><CheckIcon size={16} />{copy.status[c.booking.status]}</span>
                  {c.canCancel && cancelButton(c)}
                </div>
              ) : !c.requiresBooking ? null : c.problem === null ? (
                <Button variant="accent" className="h-11 w-full text-[14px]" loading={pending === key} disabled={pending !== null} onClick={() => void book(c)} data-testid="class-book">{copy.book}</Button>
              ) : c.problem === 'FULL' ? null : problem?.key === key ? null : (
                <p className="text-[13px] text-[var(--shapeiro-ink-muted)]" data-testid="class-problem">{MEMBER_BOOKING_MESSAGES[c.problem]}</p>
              )}
            </MemberClassCard>
          );
        })}
      </section>

      <ConfirmDialog
        open={canceling !== null}
        title={copy.cancelTitle}
        description={canceling ? [
          fillTemplate(copy.cancelText, { name: canceling.modality.name, day: classDayLabel(canceling.date, data.today).toLowerCase(), time: canceling.startTime }),
          canceling.lateCancel ? copy.cancelLate : '',
        ].filter(Boolean).join(' ') : ''}
        confirmLabel={copy.cancel} cancelLabel={copy.keep} tone="danger"
        loading={pending !== null} error={cancelError} onConfirm={() => void cancel()} onCancel={() => setCanceling(null)} />
    </>
  );
}
