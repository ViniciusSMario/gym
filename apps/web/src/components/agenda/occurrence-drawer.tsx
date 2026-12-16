'use client';

import { useCallback, useState } from 'react';
import { PERMISSIONS, timeToMinutes, type ClassBooking, type OccurrenceDetail } from '@shapeiro/contracts';
import { Button, Drawer, Input, Select } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { agendaApi } from '../../lib/api-agenda';
import { membersApi } from '../../lib/api-ops';
import { fillTemplate } from '../../lib/i18n-format';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { Avatar } from '../member/parts';
import { useSession } from '../session-provider';
import { nowMinutesInTz } from './agenda-utils';

const copy = ptBR.ops.agenda;
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const weekdayOf = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
const longDate = (d: string) => `${copy.weekdaysLong[weekdayOf(d)]}, ${Number(d.slice(8))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;
const errMsg = (e: unknown) => (e instanceof Error ? e.message : ptBR.errors.validationFailed);

const STATUS_TONE: Record<ClassBooking['status'], string> = {
  BOOKED: 'bg-[var(--shapeiro-field)] text-[var(--shapeiro-ink-soft)]',
  ATTENDED: 'bg-[var(--shapeiro-positive-bg)] text-[var(--shapeiro-positive)]',
  NO_SHOW: 'bg-[var(--shapeiro-accent-bg)] text-[var(--shapeiro-accent)]',
  CANCELED: 'bg-[var(--shapeiro-field)] text-[var(--shapeiro-ink-muted)]',
};

/** Aula num dia: lista de alunos, reserva, presença e, para a gestão, substituto ou cancelamento. */
export function OccurrenceDrawer({ scheduleId, date, today, onClose, onChanged, onEditSchedule }: {
  scheduleId: string; date: string; today: string; onClose: () => void; onChanged: () => void; onEditSchedule?: () => void;
}) {
  const { user } = useSession();
  const tz = user?.organization.timezone;
  const canBook = hasPermission(user, PERMISSIONS.SCHEDULE_WRITE);
  const canManage = hasPermission(user, PERMISSIONS.MODALITIES_WRITE);
  const loader = useCallback((s?: AbortSignal) => agendaApi.occurrence(scheduleId, date, s), [scheduleId, date]);
  const res = useApiResource(loader, [scheduleId, date], true);
  const [detail, setDetail] = useState<OccurrenceDetail | null>(null);
  const occ = detail ?? res.data;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<OccurrenceDetail>) => {
    setBusy(true); setError(null);
    try { setDetail(await fn()); onChanged(); return true; } catch (e) { setError(errMsg(e)); return false; } finally { setBusy(false); }
  };

  const started = occ ? date < today || (date === today && nowMinutesInTz(tz) >= timeToMinutes(occ.startTime)) : false;
  const isPast = date < today;
  const canMark = occ ? canBook || occ.instructor.id === user?.id : false;
  const active = occ?.bookings.filter((b) => b.status !== 'CANCELED') ?? [];
  const canceledList = occ?.bookings.filter((b) => b.status === 'CANCELED') ?? [];

  return (
    <Drawer open title={occ?.modality.name ?? copy.title} onClose={onClose}
      subtitle={occ ? fillTemplate(copy.occurrenceSubtitle, { date: longDate(date), start: occ.startTime, end: occ.endTime }) : undefined}
      footer={onEditSchedule ? <Button variant="ghost" onClick={onEditSchedule}>{copy.editSchedule}</Button> : undefined}>
      {!occ && <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{res.error ? res.error.message : ptBR.common.loading}</p>}
      {occ && (
        <div className="flex flex-col gap-5" data-testid="occurrence-drawer">
          {occ.canceled && (
            <p className="rounded-[14px] bg-[var(--shapeiro-accent-bg)] px-4 py-3 text-[13px] font-medium text-[var(--shapeiro-accent)]" data-testid="occurrence-canceled">
              {fillTemplate(copy.canceledBecause, { reason: occ.cancelReason ?? '' })}
            </p>
          )}
          <dl className="grid grid-cols-3 gap-2">
            {[
              [copy.instructor, `${occ.instructor.name}${occ.substitute ? ` (${copy.substitute})` : ''}`],
              [copy.room, occ.room ?? '—'],
              [copy.booked, occ.capacity === null ? `${occ.booked} · ${copy.free}` : `${occ.booked}/${occ.capacity}`],
            ].map(([k, v]) => (
              <div key={k} className="rounded-[14px] bg-[var(--shapeiro-field)] px-3 py-2.5">
                <dt className="text-[11px] text-[var(--shapeiro-ink-muted)]">{k}</dt>
                <dd className="truncate text-[13px] font-semibold text-[var(--shapeiro-ink)]" title={v}>{v}</dd>
              </div>
            ))}
          </dl>

          {error && <p role="alert" className="rounded-[12px] bg-[var(--shapeiro-accent-bg)] px-3 py-2 text-[13px] text-[var(--shapeiro-accent)]" data-testid="occurrence-error">{error}</p>}

          {canBook && !occ.canceled && !isPast && (
            <BookMember disabled={busy || (occ.capacity !== null && occ.booked >= occ.capacity)} taken={new Set(active.map((b) => b.member.id))}
              onPick={(memberId) => run(() => agendaApi.book({ scheduleId, classDate: date, memberId }))} />
          )}

          <section>
            <h3 className="mb-2 text-[13px] font-semibold text-[var(--shapeiro-ink-soft)]">{copy.booked}</h3>
            {active.length === 0 && <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.noBookings}</p>}
            <ul className="flex flex-col gap-1.5" data-testid="occurrence-bookings">
              {active.map((b) => (
                <li key={b.id} className="flex items-center gap-3 rounded-[14px] border border-[var(--shapeiro-border)] px-3 py-2" data-testid="occurrence-booking">
                  <Avatar name={b.member.name} size={30} />
                  <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-[var(--shapeiro-ink)]">{b.member.name}</span>
                  {b.status !== 'BOOKED' && <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS_TONE[b.status]}`}>{copy.status[b.status]}</span>}
                  {started && canMark && !occ.canceled && (b.status === 'BOOKED' ? (
                    <span className="flex gap-1">
                      <Button size="sm" variant="secondary" disabled={busy} onClick={() => run(() => agendaApi.attendance(b.id, 'ATTENDED'))} data-testid="booking-present">{copy.present}</Button>
                      <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => agendaApi.attendance(b.id, 'NO_SHOW'))} data-testid="booking-absent">{copy.absent}</Button>
                    </span>
                  ) : (
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => agendaApi.attendance(b.id, 'BOOKED'))}>{copy.undo}</Button>
                  ))}
                  {!started && canBook && b.status === 'BOOKED' && (
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => agendaApi.cancel(b.id))} aria-label={`${copy.cancelBooking}: ${b.member.name}`} data-testid="booking-cancel">{copy.cancelBooking}</Button>
                  )}
                </li>
              ))}
            </ul>
            {canceledList.length > 0 && (
              <ul className="mt-2 flex flex-col gap-1">
                {canceledList.map((b) => (
                  <li key={b.id} className="flex items-center gap-2 px-1 text-[12px] text-[var(--shapeiro-ink-muted)]">
                    <span className="line-through">{b.member.name}</span>
                    <span>· {copy.status.CANCELED}{b.lateCancel ? ` ${copy.lateCancel}` : ''}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {canManage && !isPast && <ManageDay occ={occ} busy={busy} onSave={(input) => run(() => agendaApi.override({ scheduleId, classDate: date, ...input }))} />}
        </div>
      )}
    </Drawer>
  );
}

function BookMember({ disabled, taken, onPick }: { disabled: boolean; taken: Set<string>; onPick: (memberId: string) => Promise<boolean> }) {
  const [q, setQ] = useState('');
  const term = q.trim();
  const loader = useCallback((s?: AbortSignal) => membersApi.list({ q: term, pageSize: 6 }, s), [term]);
  const list = useApiResource(loader, [term], term.length >= 2);
  const items = term.length >= 2 ? (list.data?.items ?? []).filter((m) => !taken.has(m.id)) : [];
  return (
    <section className="flex flex-col gap-2">
      <Input label={copy.addMember} placeholder={copy.searchMember} value={q} onChange={(e) => setQ(e.target.value)} disabled={disabled} autoComplete="off" data-testid="book-search" />
      {items.length > 0 && (
        <ul className="flex flex-col gap-1">
          {items.map((m) => (
            <li key={m.id}>
              <button type="button" disabled={disabled} data-testid="book-pick"
                onClick={async () => { if (await onPick(m.id)) setQ(''); }}
                className="flex w-full items-center gap-3 rounded-[12px] px-2 py-1.5 text-left hover:bg-[var(--shapeiro-hover)] disabled:opacity-50">
                <Avatar name={m.socialName || m.fullName} size={28} />
                <span className="min-w-0 flex-1 truncate text-[13px] text-[var(--shapeiro-ink)]">{m.socialName || m.fullName}</span>
                <span className="text-[12px] font-medium text-[var(--shapeiro-accent)]">{copy.book}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Exceções só desta data: professor substituto ou aula cancelada (com motivo). */
function ManageDay({ occ, busy, onSave }: {
  occ: OccurrenceDetail; busy: boolean; onSave: (input: { canceled: boolean; reason?: string | null; substituteInstructorUserId?: string | null }) => Promise<boolean>;
}) {
  const loader = useCallback((s?: AbortSignal) => agendaApi.instructors(s), []);
  const instructors = useApiResource(loader, [], true);
  const [sub, setSub] = useState(occ.substitute ? occ.instructor.id : '');
  const [reason, setReason] = useState('');
  const qualified = (instructors.data ?? []).filter((i) => i.specialties.includes(occ.modality.category) || occ.modality.category === 'CUSTOM');
  return (
    <section className="flex flex-col gap-3 border-t border-[var(--shapeiro-border)] pt-4" data-testid="occurrence-manage">
      <h3 className="text-[13px] font-semibold text-[var(--shapeiro-ink-soft)]">{copy.manageTitle}</h3>
      {occ.canceled ? (
        <Button variant="secondary" disabled={busy} onClick={() => void onSave({ canceled: false })}>{copy.restoreClass}</Button>
      ) : (
        <>
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <Select label={copy.substituteLabel} value={sub} onChange={(e) => setSub(e.target.value)} data-testid="occurrence-substitute">
                <option value="">{copy.noSubstitute}</option>
                {qualified.map((i) => <option key={i.id} value={i.id}>{i.name}{i.crefNumber ? '' : ` (${copy.needsCref})`}</option>)}
              </Select>
            </div>
            <Button variant="secondary" disabled={busy} onClick={() => void onSave({ canceled: false, substituteInstructorUserId: sub || null })}>{copy.saveSubstitute}</Button>
          </div>
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <Input label={copy.cancelReason} placeholder={copy.cancelReasonPlaceholder} value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} data-testid="occurrence-cancel-reason" />
            </div>
            <Button variant="accent" disabled={busy || !reason.trim()} onClick={() => void onSave({ canceled: true, reason: reason.trim() })} data-testid="occurrence-cancel">{copy.cancelClass}</Button>
          </div>
        </>
      )}
    </section>
  );
}
