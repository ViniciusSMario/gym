'use client';

import { useCallback, useState } from 'react';
import { MODALITY_CATEGORY_LABELS, type AgendaModality, type ClassSchedule } from '@shapeiro/contracts';
import { Button, ConfirmDialog, Drawer, Input, Select } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { agendaApi } from '../../lib/api-agenda';
import { useApiResource } from '../../lib/use-api-resource';

const copy = ptBR.ops.agenda;
const ORDER = [1, 2, 3, 4, 5, 6, 0]; // segunda primeiro
const errMsg = (e: unknown) => (e instanceof Error ? e.message : ptBR.errors.validationFailed);

/** Aula na grade semanal: modalidade, professor habilitado, dias, horário, vagas e sala. */
export function ScheduleDrawer({ schedule, modalities, today, onClose, onSaved }: {
  schedule: ClassSchedule | null; modalities: AgendaModality[]; today: string; onClose: () => void; onSaved: () => void;
}) {
  const editing = Boolean(schedule);
  const active = modalities.filter((m) => m.isActive || m.id === schedule?.modality.id);
  const loader = useCallback((s?: AbortSignal) => agendaApi.instructors(s), []);
  const instructors = useApiResource(loader, [], true);
  const [modalityId, setModalityId] = useState(schedule?.modality.id ?? (active.length === 1 ? active[0]!.id : ''));
  const [instructorId, setInstructorId] = useState(schedule?.instructor.id ?? '');
  const [days, setDays] = useState<number[]>(schedule ? [schedule.weekday] : []);
  const [start, setStart] = useState(schedule?.startTime ?? '07:00');
  const [duration, setDuration] = useState(String(schedule?.durationMinutes ?? 60));
  const [capacity, setCapacity] = useState(schedule ? (schedule.capacity === null ? '' : String(schedule.capacity)) : '15');
  const [room, setRoom] = useState(schedule?.room ?? '');
  const [validFrom, setValidFrom] = useState(schedule?.validFrom ?? today);
  const [validUntil, setValidUntil] = useState(schedule?.validUntil ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const modality = active.find((m) => m.id === modalityId);
  const qualified = (instructors.data ?? []).filter((i) => !modality || modality.category === 'CUSTOM' || i.specialties.includes(modality.category));
  const pickModality = (id: string) => {
    setModalityId(id);
    const m = active.find((x) => x.id === id);
    if (m?.defaultDurationMinutes && !editing) setDuration(String(m.defaultDurationMinutes));
    if (m && instructorId && !(instructors.data ?? []).some((i) => i.id === instructorId && (m.category === 'CUSTOM' || i.specialties.includes(m.category)))) setInstructorId('');
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true); setError(null);
    const base = {
      modalityId, instructorUserId: instructorId, startTime: start, durationMinutes: Number(duration),
      capacity: capacity.trim() ? Number(capacity) : null, room: room.trim() || null, validFrom, validUntil: validUntil || null,
    };
    try {
      if (schedule) await agendaApi.updateSchedule(schedule.id, { ...base, weekday: days[0] });
      else await agendaApi.createSchedules({ ...base, weekdays: days });
      onSaved();
    } catch (e) { setError(errMsg(e)); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!schedule) return;
    setBusy(true); setError(null);
    try { await agendaApi.removeSchedule(schedule.id); setConfirmRemove(false); onSaved(); } catch (e) { setError(errMsg(e)); setConfirmRemove(false); } finally { setBusy(false); }
  };
  const valid = modalityId && instructorId && days.length > 0 && /^\d{2}:\d{2}$/.test(start) && Number(duration) >= 15;

  return (
    <Drawer open title={editing ? copy.scheduleEdit : copy.scheduleCreate} onClose={onClose}
      footer={
        <div className="flex w-full items-center justify-between gap-2">
          {editing ? <Button variant="ghost" onClick={() => setConfirmRemove(true)} disabled={busy} data-testid="schedule-remove">{copy.remove}</Button> : <span />}
          <Button variant="primary" type="submit" form="schedule-form" disabled={busy || !valid} data-testid="schedule-save">{busy ? copy.saving : copy.save}</Button>
        </div>
      }>
      <form id="schedule-form" onSubmit={submit} className="flex flex-col gap-4" data-testid="schedule-form">
        {error && <p role="alert" className="rounded-[12px] bg-[var(--shapeiro-accent-bg)] px-3 py-2 text-[13px] text-[var(--shapeiro-accent)]" data-testid="schedule-error">{error}</p>}
        <Select label={copy.modality} value={modalityId} onChange={(e) => pickModality(e.target.value)} required data-testid="schedule-modality">
          <option value="">{copy.pickModality}</option>
          {active.map((m) => <option key={m.id} value={m.id}>{m.name} · {MODALITY_CATEGORY_LABELS[m.category]}</option>)}
        </Select>
        <Select label={copy.instructor} value={instructorId} onChange={(e) => setInstructorId(e.target.value)} required disabled={!modality} data-testid="schedule-instructor"
          hint={modality && instructors.data && qualified.length === 0 ? copy.noQualified : undefined}>
          <option value="">{copy.pickInstructor}</option>
          {qualified.map((i) => <option key={i.id} value={i.id}>{i.name}{i.crefNumber ? '' : ` (${copy.needsCref})`}</option>)}
        </Select>
        <fieldset>
          <legend className="mb-1.5 text-[13px] font-medium text-[var(--shapeiro-ink-soft)]">{editing ? copy.weekday : copy.days}</legend>
          <div className="flex flex-wrap gap-1.5">
            {ORDER.map((d) => {
              const on = days.includes(d);
              return (
                <button key={d} type="button" aria-pressed={on} data-testid={`schedule-day-${d}`}
                  onClick={() => setDays((list) => (editing ? [d] : on ? list.filter((x) => x !== d) : [...list, d]))}
                  className={`h-9 w-12 rounded-full text-[13px] font-medium transition-colors ${on ? 'bg-[var(--shapeiro-ink)] text-[var(--shapeiro-card)]'
                    : 'border border-[var(--shapeiro-border)] text-[var(--shapeiro-ink-soft)] hover:bg-[var(--shapeiro-hover)]'}`}>
                  {copy.weekdays[d]}
                </button>
              );
            })}
          </div>
        </fieldset>
        <div className="grid grid-cols-3 gap-3">
          <Input label={copy.startTime} type="time" value={start} onChange={(e) => setStart(e.target.value)} required step={300} data-testid="schedule-start" />
          <Input label={copy.duration} type="number" min={15} max={240} step={5} value={duration} onChange={(e) => setDuration(e.target.value)} required data-testid="schedule-duration" />
          <Input label={copy.capacity} type="number" min={1} max={200} value={capacity} onChange={(e) => setCapacity(e.target.value)} hint={copy.capacityHint} data-testid="schedule-capacity" />
        </div>
        <Input label={copy.room} placeholder={copy.roomPlaceholder} value={room} maxLength={60} onChange={(e) => setRoom(e.target.value)} data-testid="schedule-room" />
        <div className="grid grid-cols-2 gap-3">
          <Input label={copy.validFrom} type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} required />
          <Input label={copy.validUntil} type="date" value={validUntil} min={validFrom} onChange={(e) => setValidUntil(e.target.value)} />
        </div>
      </form>
      <ConfirmDialog open={confirmRemove} title={copy.removeConfirm} description={copy.removeConfirmText} confirmLabel={copy.remove} tone="danger"
        loading={busy} onConfirm={() => void remove()} onCancel={() => setConfirmRemove(false)} />
    </Drawer>
  );
}
