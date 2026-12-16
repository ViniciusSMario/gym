'use client';

import { useCallback, useEffect, useState } from 'react';
import { WOD_DIVISIONS } from '@shapeiro/contracts';
import type { MemberListItem, WodDetail, WodDivision, WodResult } from '@shapeiro/contracts';
import { Button, Drawer, Input, Switch } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { crossfitApi } from '../../lib/api-crossfit';
import { membersApi } from '../../lib/api-ops';
import { apiErrorFeedback, type FieldErrors } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { useApiResource } from '../../lib/use-api-resource';
import { FormAlert } from '../admin/form-alert';
import { useDebounced } from '../ops/members-view';
import { parseClock } from './wod-format';

const copy = ptBR.ops.crossfit.result;
const memberName = (m: Pick<MemberListItem, 'fullName' | 'socialName'>) => m.socialName || m.fullName;
const int = (text: string) => (text.trim() ? Number(text.trim()) : null);
const decimal = (text: string) => (text.trim() ? Number(text.trim().replace(',', '.')) : null);

/** Lançar ou corrigir o resultado de um aluno no WOD. A pontuação define os campos. */
export function ResultDrawer({ open, wod, editing, onClose, onSaved }: {
  open: boolean; wod: WodDetail; editing: WodResult | null; onClose: () => void; onSaved: (detail: WodDetail) => void;
}) {
  const [search, setSearch] = useState('');
  const [chosen, setChosen] = useState<{ id: string; name: string } | null>(null);
  const [division, setDivision] = useState<WodDivision>('RX');
  const [time, setTime] = useState('');
  const [capped, setCapped] = useState(false);
  const [rounds, setRounds] = useState('');
  const [reps, setReps] = useState('');
  const [load, setLoad] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const q = useDebounced(search);

  useEffect(() => {
    if (!open) return;
    const e = editing;
    setSearch(''); setChosen(e ? { id: e.memberId, name: e.memberName } : null); setDivision(e?.division ?? 'RX');
    setTime(e?.timeSeconds ? `${Math.floor(e.timeSeconds / 60)}:${String(e.timeSeconds % 60).padStart(2, '0')}` : '');
    setCapped(e?.capped ?? false); setRounds(e?.rounds?.toString() ?? ''); setReps(e?.reps?.toString() ?? '');
    setLoad(e?.loadKg?.toString().replace('.', ',') ?? ''); setNotes(e?.notes ?? ''); setMessage(null); setErrors({}); setBusy(false);
  }, [open, editing]);

  const loader = useCallback((signal?: AbortSignal) => membersApi.list({ q, pageSize: 8 }, signal), [q]);
  const members = useApiResource(loader, [q], open && q.length >= 2 && !chosen);
  const already = chosen && !editing && wod.results.some((r) => r.memberId === chosen.id);
  const st = wod.scoreType;

  async function submit() {
    if (!chosen) { setErrors({ memberId: copy.needMember }); setMessage(copy.needMember); return; }
    const timeSeconds = st === 'TIME' && !capped ? parseClock(time, 'min') : null;
    if (timeSeconds !== null && Number.isNaN(timeSeconds)) { setErrors({ timeSeconds: copy.badTime }); setMessage(copy.badTime); return; }
    setBusy(true); setMessage(null); setErrors({});
    try {
      onSaved(await crossfitApi.saveResult(wod.id, {
        memberId: chosen.id, division, timeSeconds, capped: st === 'TIME' && capped,
        rounds: st === 'ROUNDS_REPS' ? int(rounds) : null,
        reps: st === 'REPS' || st === 'ROUNDS_REPS' || (st === 'TIME' && capped) ? int(reps) : null,
        loadKg: st === 'LOAD' ? decimal(load) : null, notes: notes || null,
      }));
    } catch (error) {
      const feedback = apiErrorFeedback(error);
      setMessage(feedback.message); setErrors(feedback.fieldErrors); setBusy(false);
    }
  }

  return (
    <Drawer open={open} title={editing ? fillTemplate(copy.editTitle, { name: editing.memberName }) : copy.title} subtitle={wod.title} onClose={onClose}
      footer={(
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={busy}>{ptBR.common.cancel}</Button>
          <Button variant="primary" loading={busy} onClick={() => void submit()} data-testid="result-save">{copy.save}</Button>
        </div>
      )}>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void submit(); }} data-testid="result-form">
        {message && <FormAlert message={message} />}
        {chosen ? (
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-3 rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] px-3.5 py-2.5">
              <p className="text-[14px] font-medium text-[var(--shapeiro-ink)]" data-testid="result-member">{fillTemplate(copy.chosen, { name: chosen.name })}</p>
              {!editing && <Button variant="ghost" size="sm" onClick={() => setChosen(null)}>{copy.change}</Button>}
            </div>
            {already && <p className="text-[12px] text-[var(--shapeiro-ink-muted)]">{copy.already}</p>}
          </div>
        ) : (
          <>
            <Input label={copy.search} type="search" value={search} onChange={(e) => setSearch(e.target.value)} autoFocus
              error={errors.memberId} data-testid="result-member-search" />
            {q.length >= 2 && members.data && (members.data.items.length === 0 ? (
              <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.noResults}</p>
            ) : (
              <ul className="flex flex-col divide-y divide-[var(--shapeiro-border)]">
                {members.data.items.map((m) => (
                  <li key={m.id} className="flex items-center justify-between gap-3 py-2">
                    <span className="text-[14px] text-[var(--shapeiro-ink)]">{memberName(m)}</span>
                    <Button variant="secondary" size="sm" onClick={() => setChosen({ id: m.id, name: memberName(m) })}
                      aria-label={`${copy.choose} ${memberName(m)}`}>{copy.choose}</Button>
                  </li>
                ))}
              </ul>
            ))}
          </>
        )}

        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-[13px] font-medium text-[var(--shapeiro-ink)]">{copy.division}</legend>
          <div className="inline-flex w-fit rounded-full border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] p-1" role="radiogroup" aria-label={copy.division}>
            {WOD_DIVISIONS.map((d) => (
              <button key={d} type="button" role="radio" aria-checked={division === d} onClick={() => setDivision(d)} data-testid={`result-division-${d}`}
                className={`h-8 rounded-full px-4 text-[13px] font-medium transition-colors ${division === d ? 'bg-[var(--shapeiro-ink)] text-[var(--shapeiro-card)]' : 'text-[var(--shapeiro-ink)]'}`}>
                {ptBR.ops.crossfit.division[d]}
              </button>
            ))}
          </div>
        </fieldset>

        {st === 'TIME' && (
          <>
            {wod.timeCapSeconds !== null && <div className="flex items-center justify-between gap-3"><span className="text-[14px] text-[var(--shapeiro-ink)]">{copy.capped}</span><Switch label={copy.capped} checked={capped} onCheckedChange={setCapped} data-testid="result-capped" /></div>}
            {capped ? (
              <Input label={copy.capReps} inputMode="numeric" value={reps} onChange={(e) => setReps(e.target.value)} error={errors.reps} data-testid="result-reps" />
            ) : (
              <Input label={copy.time} placeholder={copy.timePlaceholder} inputMode="numeric" value={time} onChange={(e) => setTime(e.target.value)}
                error={errors.timeSeconds} data-testid="result-time" />
            )}
          </>
        )}
        {st === 'ROUNDS_REPS' && (
          <div className="grid grid-cols-2 gap-3">
            <Input label={copy.rounds} inputMode="numeric" value={rounds} onChange={(e) => setRounds(e.target.value)} error={errors.rounds} data-testid="result-rounds" />
            <Input label={copy.extraReps} inputMode="numeric" value={reps} onChange={(e) => setReps(e.target.value)} error={errors.reps} data-testid="result-reps" />
          </div>
        )}
        {st === 'REPS' && <Input label={copy.reps} inputMode="numeric" value={reps} onChange={(e) => setReps(e.target.value)} error={errors.reps} data-testid="result-reps" />}
        {st === 'LOAD' && <Input label={copy.load} inputMode="decimal" value={load} onChange={(e) => setLoad(e.target.value)} error={errors.loadKg} data-testid="result-load" />}
        {st === 'NONE' && <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.noneHint}</p>}
        <Input label={copy.notes} placeholder={copy.notesPlaceholder} value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />
      </form>
    </Drawer>
  );
}
