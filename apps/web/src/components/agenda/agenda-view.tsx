'use client';

import { useCallback, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { PERMISSIONS, timeToMinutes, type AgendaOccurrence, type ClassSchedule } from '@shapeiro/contracts';
import { BandCard, Button, ChevronLeftIcon, ChevronRightIcon, PlusIcon, Select, SlidersIcon } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { agendaApi } from '../../lib/api-agenda';
import { fillTemplate } from '../../lib/i18n-format';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { AdminPageHeader } from '../admin/page-header';
import { AdminAccessDenied, AdminErrorState, AdminLoadingState } from '../admin/page-states';
import { useSession } from '../session-provider';
import { ModalitiesDrawer } from './modalities-drawer';
import { OccurrenceDrawer } from './occurrence-drawer';
import { ScheduleDrawer } from './schedule-drawer';
import { addDays, modalityColor, mondayOf, todayInTz } from './agenda-utils';

const copy = ptBR.ops.agenda;
const HOUR = 64;
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const dayMonth = (d: string) => `${Number(d.slice(8))} de ${MONTHS[Number(d.slice(5, 7)) - 1]}`;

/** Põe aulas que se cruzam lado a lado: cada uma ganha uma raia e o total de raias do grupo. */
function lanes(list: AgendaOccurrence[]): Map<AgendaOccurrence, { lane: number; of: number }> {
  const out = new Map<AgendaOccurrence, { lane: number; of: number }>();
  const sorted = [...list].sort((a, b) => a.startTime.localeCompare(b.startTime));
  let group: AgendaOccurrence[] = []; let groupEnd = -1; let ends: number[] = [];
  const flush = () => { for (const o of group) out.set(o, { lane: out.get(o)!.lane, of: ends.length }); group = []; ends = []; };
  for (const o of sorted) {
    const s = timeToMinutes(o.startTime); const e = timeToMinutes(o.endTime);
    if (s >= groupEnd) { flush(); groupEnd = -1; }
    let lane = ends.findIndex((end) => end <= s);
    if (lane === -1) { lane = ends.length; ends.push(e); } else ends[lane] = e;
    out.set(o, { lane, of: 0 });
    group.push(o); groupEnd = Math.max(groupEnd, e);
  }
  flush();
  return out;
}

/** Anilha vista de frente: identifica a modalidade no lugar da borda colorida. */
function PlateDisc({ color, size = 11 }: { color: string; size?: number }) {
  return (
    <span aria-hidden="true" className="relative grid shrink-0 place-items-center rounded-full"
      style={{ width: size, height: size, background: color, boxShadow: 'inset 0 0 0 1.5px rgba(0,0,0,0.12)' }}>
      <span className="rounded-full bg-[var(--shapeiro-card)]" style={{ width: size * 0.34, height: size * 0.34 }} />
    </span>
  );
}

const PLATE_HEIGHTS = [17, 17, 15, 15, 12, 12];

/** Ocupação como barra carregada: cada anilha é 1/6 das vagas; turma lotada = barra cheia. */
function LoadedBar({ booked, capacity, color, small = false }: { booked: number; capacity: number; color: string; small?: boolean }) {
  const slots = PLATE_HEIGHTS.length;
  const loaded = booked === 0 ? 0 : Math.max(1, Math.min(slots, Math.round((booked / capacity) * slots)));
  const k = small ? 0.72 : 1;
  return (
    <span aria-hidden="true" className="flex min-w-0 items-center gap-[2px]">
      <span className="shrink-0 rounded-[1.5px] bg-[var(--shapeiro-ink)] opacity-55" style={{ width: 3, height: 10 * k }} />
      {PLATE_HEIGHTS.map((h, i) => (
        <span key={i} className="shrink-0 rounded-[2px] transition-colors"
          style={{ width: small ? 4 : 5, height: h * k, background: i < loaded ? color : `color-mix(in srgb, ${color} 24%, transparent)` }} />
      ))}
      <span className="h-[3px] min-w-[6px] flex-1 rounded-full bg-[var(--shapeiro-ink)] opacity-20" />
    </span>
  );
}

export function AgendaView() {
  const { user } = useSession();
  const router = useRouter();
  const params = useSearchParams();
  const tz = user?.organization.timezone;
  const today = todayInTz(tz);
  const week = mondayOf(params.get('semana') ?? today);
  const to = addDays(week, 6);
  const canManage = hasPermission(user, PERMISSIONS.MODALITIES_WRITE);
  const [modalityFilter, setModalityFilter] = useState<string | null>(null);
  const [instructorFilter, setInstructorFilter] = useState('');
  const [open, setOpen] = useState<{ scheduleId: string; date: string } | null>(null);
  const [editing, setEditing] = useState<ClassSchedule | 'new' | null>(null);
  const [modalitiesOpen, setModalitiesOpen] = useState(false);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const pickDay = (d: string) => setSelectedDay((cur) => (cur === d ? null : d));

  const loader = useCallback((s?: AbortSignal) => agendaApi.week(week, to, s), [week, to]);
  const agenda = useApiResource(loader, [week], hasPermission(user, PERMISSIONS.SCHEDULE_READ));
  const modalitiesLoader = useCallback((s?: AbortSignal) => agendaApi.modalities(s), []);
  const modalities = useApiResource(modalitiesLoader, [], true);
  const schedulesLoader = useCallback((s?: AbortSignal) => agendaApi.schedules(s), []);
  const schedules = useApiResource(schedulesLoader, [], canManage);

  const goWeek = (d: string) => router.replace(`/admin/agenda${d === mondayOf(today) ? '' : `?semana=${d}`}`, { scroll: false });
  const reloadAll = () => { void agenda.reload(); void schedules.reload(); void modalities.reload(); };

  const all = useMemo(() => agenda.data?.occurrences ?? [], [agenda.data]);
  const shown = all.filter((o) => (!modalityFilter || o.modality.id === modalityFilter) && (!instructorFilter || o.instructor.id === instructorFilter));
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const instructors = useMemo(() => [...new Map(all.map((o) => [o.instructor.id, o.instructor.name])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [all]);
  const usedModalities = useMemo(() => [...new Map(all.map((o) => [o.modality.id, o.modality])).values()], [all]);
  const startHour = Math.min(6, ...shown.map((o) => Math.floor(timeToMinutes(o.startTime) / 60)));
  const endHour = Math.max(22, ...shown.map((o) => Math.ceil(timeToMinutes(o.endTime) / 60)));
  const hours = Array.from({ length: endHour - startHour }, (_, i) => startHour + i);

  if (!hasPermission(user, PERMISSIONS.SCHEDULE_READ)) return <AdminAccessDenied permission={PERMISSIONS.SCHEDULE_READ} />;

  const chip = (on: boolean) => `h-8 shrink-0 rounded-full px-3 text-[12px] font-medium transition-colors ${on
    ? 'bg-[var(--shapeiro-ink)] text-[var(--shapeiro-card)]' : 'bg-[var(--shapeiro-field)] text-[var(--shapeiro-ink-soft)] hover:bg-[var(--shapeiro-hover)]'}`;
  const block = (o: AgendaOccurrence, style?: React.CSSProperties, compact = false, narrow = false) => {
    const color = modalityColor(o.modality);
    const full = o.capacity !== null && o.booked >= o.capacity;
    const spots = o.canceled ? copy.canceled : o.capacity === null ? `${o.booked} · ${copy.free}` : fillTemplate(copy.spots, { taken: o.booked, capacity: o.capacity });
    const tone = o.canceled ? 'text-[var(--shapeiro-accent)]' : full ? 'text-[var(--shapeiro-warning)]' : 'text-[var(--shapeiro-ink-soft)]';
    return (
      <button key={`${o.scheduleId}-${o.date}`} type="button" onClick={() => setOpen({ scheduleId: o.scheduleId, date: o.date })}
        style={style}
        data-testid="agenda-class" title={`${o.modality.name} · ${o.startTime}–${o.endTime} · ${o.instructor.name}`}
        className={`group flex min-w-0 flex-col gap-[3px] overflow-hidden rounded-[12px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] px-2 py-1.5 text-left leading-tight shadow-[0_1px_0_rgba(0,0,0,0.04)] transition-[transform,box-shadow,border-color] duration-150 hover:-translate-y-px hover:border-[var(--shapeiro-border-strong)] hover:shadow-[var(--shapeiro-shadow-active)] ${o.canceled ? 'opacity-60' : ''}`}
        aria-label={`${o.modality.name}, ${o.startTime} a ${o.endTime}, ${o.instructor.name}, ${spots}`}>
        <span className="flex min-w-0 shrink-0 items-center gap-1.5">
          <PlateDisc color={color} />
          <span className="truncate text-[12.5px] font-semibold text-[var(--shapeiro-ink)]" style={o.canceled ? { textDecoration: 'line-through' } : undefined}>{o.modality.name}</span>
        </span>
        {compact && narrow ? (
          <span className="shrink-0 truncate text-[11px] tabular-nums text-[var(--shapeiro-ink-soft)]">
            {o.startTime} · <span className={`font-semibold ${tone}`}>{spots}</span>
          </span>
        ) : compact ? (
          <span className="flex min-w-0 shrink-0 items-center gap-2 text-[11px] tabular-nums text-[var(--shapeiro-ink-soft)]">
            <span className="shrink-0">{o.startTime}</span>
            {o.capacity !== null && !o.canceled && <LoadedBar booked={o.booked} capacity={o.capacity} color={color} small />}
            <span className={`shrink-0 font-semibold ${tone}`}>{spots}</span>
          </span>
        ) : (
          <>
            <span className="shrink-0 truncate text-[11px] tabular-nums text-[var(--shapeiro-ink-soft)]">{o.startTime}–{o.endTime} · {o.instructor.name}{o.substitute ? ` (${copy.substitute})` : ''}</span>
            <span className="mt-auto flex min-w-0 shrink-0 items-center gap-2">
              {o.capacity !== null && !o.canceled && <LoadedBar booked={o.booked} capacity={o.capacity} color={color} />}
              <span className={`shrink-0 text-[11px] font-semibold tabular-nums ${tone}`}>{spots}</span>
            </span>
          </>
        )}
      </button>
    );
  };

  return (
    <>
      <AdminPageHeader title={copy.title} actions={canManage ? (
        <div className="flex gap-2">
          <Button variant="secondary" leftIcon={<SlidersIcon size={15} />} onClick={() => setModalitiesOpen(true)} data-testid="agenda-modalities">{copy.modalities}</Button>
          <Button variant="primary" leftIcon={<PlusIcon size={15} />} onClick={() => setEditing('new')} disabled={!modalities.data?.some((m) => m.isActive)} data-testid="agenda-new-class">{copy.newClass}</Button>
        </div>
      ) : undefined} />

      <BandCard>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button type="button" aria-label={copy.prevWeek} onClick={() => goWeek(addDays(week, -7))} className="grid h-9 w-9 place-items-center rounded-full border border-[var(--shapeiro-border)] hover:bg-[var(--shapeiro-hover)]"><ChevronLeftIcon size={16} /></button>
            <button type="button" onClick={() => goWeek(mondayOf(today))} className="h-9 rounded-full border border-[var(--shapeiro-border)] px-4 text-[13px] font-medium hover:bg-[var(--shapeiro-hover)]" data-testid="agenda-today">{copy.today}</button>
            <button type="button" aria-label={copy.nextWeek} onClick={() => goWeek(addDays(week, 7))} className="grid h-9 w-9 place-items-center rounded-full border border-[var(--shapeiro-border)] hover:bg-[var(--shapeiro-hover)]"><ChevronRightIcon size={16} /></button>
            <h2 className="ml-2 font-display text-[18px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]" data-testid="agenda-week">
              {fillTemplate(copy.weekLabel, { from: dayMonth(week).replace(/ de \w+$/, week.slice(5, 7) === to.slice(5, 7) ? '' : ` de ${MONTHS[Number(week.slice(5, 7)) - 1]}`), to: dayMonth(to) })}
            </h2>
          </div>
          {instructors.length > 1 && (
            <div className="w-56"><Select aria-label={copy.allInstructors} value={instructorFilter} onChange={(e) => setInstructorFilter(e.target.value)}>
              <option value="">{copy.allInstructors}</option>
              {instructors.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </Select></div>
          )}
        </div>
        {usedModalities.length > 1 && (
          <div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label={copy.modalities}>
            <button type="button" className={chip(modalityFilter === null)} aria-pressed={modalityFilter === null} onClick={() => setModalityFilter(null)}>{copy.allModalities}</button>
            {usedModalities.map((m) => (
              <button key={m.id} type="button" className={`${chip(modalityFilter === m.id)} inline-flex items-center gap-1.5`} aria-pressed={modalityFilter === m.id} onClick={() => setModalityFilter(m.id)}>
                <span className="h-2 w-2 rounded-full" style={{ background: modalityColor(m) }} /> {m.name}
              </button>
            ))}
          </div>
        )}

        {agenda.error && <AdminErrorState error={agenda.error} onRetry={() => void agenda.reload()} />}
        {!agenda.data && !agenda.error && <AdminLoadingState />}
        {agenda.data && shown.length === 0 && (
          <div className="rounded-[18px] bg-[var(--shapeiro-field)] px-5 py-8 text-center" data-testid="agenda-empty">
            <p className="text-[14px] font-medium text-[var(--shapeiro-ink)]">{copy.empty}</p>
            {canManage && <p className="mt-1 text-[13px] text-[var(--shapeiro-ink-muted)]">{modalities.data?.length ? copy.emptyHint : copy.noModalities}</p>}
          </div>
        )}

        {agenda.data && shown.length > 0 && (
          <>
            {/* Semana em grade (telas largas) */}
            <div className="hidden overflow-x-auto md:block" data-testid="agenda-grid">
              <div className="grid min-w-[860px]" style={{ gridTemplateColumns: '52px repeat(7, minmax(0, 1fr))' }}>
                <div />
                {days.map((d, i) => {
                  const isSel = d === selectedDay;
                  return (
                    <button key={d} type="button" onClick={() => pickDay(d)} aria-pressed={isSel} data-testid={`agenda-day-${d}`}
                      title={isSel ? copy.clearDay : copy.pickDay}
                      className={`mx-0.5 mb-2 rounded-[14px] py-2 text-center transition-colors ${d === today ? 'bg-[var(--shapeiro-ink)] text-[var(--shapeiro-card)]' : 'text-[var(--shapeiro-ink-soft)] hover:bg-[var(--shapeiro-hover)]'} ${isSel ? 'ring-2 ring-[var(--shapeiro-accent)] ring-offset-1 ring-offset-[var(--shapeiro-card)]' : ''}`}>
                      <div className="text-[11px] uppercase tracking-wide opacity-80">{copy.weekdays[(i + 1) % 7]}</div>
                      <div className="font-display text-[18px] font-semibold tabular-nums">{Number(d.slice(8))}</div>
                    </button>
                  );
                })}
                <div className="relative" style={{ height: hours.length * HOUR }}>
                  {hours.map((h, i) => <span key={h} className="absolute right-2 -translate-y-1/2 text-[11px] tabular-nums text-[var(--shapeiro-ink-muted)]" style={{ top: i * HOUR }}>{h}h</span>)}
                </div>
                {days.map((d) => {
                  const list = shown.filter((o) => o.date === d);
                  const lay = lanes(list);
                  const isSel = d === selectedDay;
                  const dimmed = selectedDay !== null && !isSel;
                  return (
                    <div key={d} className={`relative mx-0.5 rounded-[14px] transition-opacity ${dimmed ? 'opacity-35' : ''}`}
                      style={{ height: hours.length * HOUR,
                      backgroundColor: isSel ? 'color-mix(in srgb, var(--shapeiro-tint-brand) 85%, transparent)' : d === today ? 'color-mix(in srgb, var(--shapeiro-tint-brand) 55%, transparent)' : undefined,
                      backgroundImage: `repeating-linear-gradient(to bottom, var(--shapeiro-border) 0 1px, transparent 1px ${HOUR}px)` }}>
                      {list.map((o) => {
                        const top = ((timeToMinutes(o.startTime) - startHour * 60) / 60) * HOUR;
                        const height = Math.max(34, ((timeToMinutes(o.endTime) - timeToMinutes(o.startTime)) / 60) * HOUR - 3);
                        const { lane, of } = lay.get(o)!;
                        return block(o, { position: 'absolute', top: top + 1, height, left: `calc(${(lane / of) * 100}% + 2px)`, width: `calc(${100 / of}% - 4px)` }, height < 60 || of > 1, of > 1);
                      })}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Lista por dia (celular) */}
            <div className="flex flex-col gap-4 md:hidden">
              {days.map((d, i) => {
                const list = shown.filter((o) => o.date === d);
                if (!list.length) return null;
                const isSel = d === selectedDay;
                const dimmed = selectedDay !== null && !isSel;
                return (
                  <section key={d} className={`transition-opacity ${dimmed ? 'opacity-35' : ''}`}>
                    <button type="button" onClick={() => pickDay(d)} aria-pressed={isSel} data-testid={`agenda-day-${d}`}
                      className={`mb-2 flex w-full items-center gap-2 rounded-[10px] px-1 py-1 text-left text-[13px] font-semibold transition-colors hover:bg-[var(--shapeiro-hover)] ${isSel ? 'text-[var(--shapeiro-accent)]' : d === today ? 'text-[var(--shapeiro-accent)]' : 'text-[var(--shapeiro-ink-soft)]'}`}>
                      {isSel && <span className="h-3.5 w-1 rounded-full bg-[var(--shapeiro-accent)]" />}
                      {copy.weekdaysLong[(i + 1) % 7]}, {dayMonth(d)}{d === today ? ` · ${copy.today}` : ''}
                    </button>
                    <div className="flex flex-col gap-2">{list.map((o) => block(o, { position: 'relative', minHeight: 64 }))}</div>
                  </section>
                );
              })}
            </div>
          </>
        )}
      </BandCard>

      {open && (
        <OccurrenceDrawer key={`${open.scheduleId}-${open.date}`} scheduleId={open.scheduleId} date={open.date} today={agenda.data?.today ?? today}
          onClose={() => setOpen(null)} onChanged={() => void agenda.reload()}
          onEditSchedule={canManage ? () => { const s = schedules.data?.find((x) => x.id === open.scheduleId); if (s) { setOpen(null); setEditing(s); } } : undefined} />
      )}
      {editing && (
        <ScheduleDrawer key={editing === 'new' ? 'new' : editing.id} schedule={editing === 'new' ? null : editing} modalities={modalities.data ?? []} today={today}
          onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reloadAll(); }} />
      )}
      {modalitiesOpen && (
        <ModalitiesDrawer modalities={modalities.data ?? []} onClose={() => setModalitiesOpen(false)} onChanged={reloadAll} />
      )}
    </>
  );
}
