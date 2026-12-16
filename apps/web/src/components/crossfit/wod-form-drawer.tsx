'use client';

import { useEffect, useState } from 'react';
import { ALLOWED_SCORE_TYPES, BENCHMARK_PRESETS, DEFAULT_SCORE_TYPE, WOD_TYPES } from '@shapeiro/contracts';
import type { WodDetail, WodScoreType, WodType } from '@shapeiro/contracts';
import { Button, Drawer, Input, Select } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { crossfitApi } from '../../lib/api-crossfit';
import { apiErrorFeedback, type FieldErrors } from '../../lib/form-errors';
import { FormAlert } from '../admin/form-alert';
import { clockText, parseClock } from './wod-format';

const copy = ptBR.ops.crossfit;
const f = copy.form;
export const textareaClass = 'w-full rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] px-3.5 py-2.5 text-[14px] text-[var(--shapeiro-ink)] placeholder:text-[var(--shapeiro-ink-muted)] hover:border-[var(--shapeiro-border-strong)] focus:border-[var(--shapeiro-ink)] focus:bg-[var(--shapeiro-card)] focus:outline-none';

interface Draft {
  date: string; title: string; type: WodType; scoreType: WodScoreType;
  timeCap: string; duration: string; interval: string; rounds: string; work: string; rest: string;
  description: string; scaled: string; benchmarkName: string; notes: string;
}

function emptyDraft(date: string): Draft {
  return { date, title: '', type: 'FOR_TIME', scoreType: 'TIME', timeCap: '', duration: '20', interval: '60', rounds: '10', work: '20', rest: '10',
    description: '', scaled: '', benchmarkName: '', notes: '' };
}

function draftOf(w: WodDetail): Draft {
  return {
    date: w.date, title: w.title, type: w.type, scoreType: w.scoreType,
    timeCap: clockText(w.timeCapSeconds, 'min'), duration: clockText(w.durationSeconds, 'min') || '20',
    interval: clockText(w.intervalSeconds, 's') || '60', rounds: w.rounds ? String(w.rounds) : w.type === 'TABATA' ? '8' : '10',
    work: clockText(w.workSeconds, 's') || '20', rest: clockText(w.restSeconds, 's') || '10',
    description: w.description, scaled: w.scaledDescription ?? '', benchmarkName: w.benchmarkName ?? '', notes: w.notes ?? '',
  };
}

const int = (text: string) => (text.trim() ? Number(text.trim()) : null);

export function WodFormDrawer({ open, date, wod, onClose, onSaved }: {
  open: boolean; date: string; wod: WodDetail | null; onClose: () => void; onSaved: (saved: WodDetail, created: boolean) => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => emptyDraft(date));
  const [preset, setPreset] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  useEffect(() => {
    if (!open) return;
    setDraft(wod ? draftOf(wod) : emptyDraft(date)); setPreset(''); setMessage(null); setErrors({}); setBusy(false);
  }, [open, wod, date]);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const scoreLocked = Boolean(wod && wod.resultCount > 0);

  function changeType(type: WodType) {
    setDraft((d) => ({
      ...d, type,
      scoreType: scoreLocked || ALLOWED_SCORE_TYPES[type].includes(d.scoreType) ? d.scoreType : DEFAULT_SCORE_TYPE[type],
      rounds: type === 'TABATA' && d.rounds === '10' ? '8' : type === 'EMOM' && d.rounds === '8' ? '10' : d.rounds,
    }));
  }

  function applyPreset(name: string) {
    setPreset(name);
    const p = BENCHMARK_PRESETS.find((b) => b.name === name);
    if (!p) return;
    setDraft((d) => ({
      ...d, title: p.name, benchmarkName: p.name, type: p.type, scoreType: scoreLocked ? d.scoreType : p.scoreType,
      timeCap: clockText(p.timeCapSeconds ?? null, 'min'), duration: p.durationSeconds ? clockText(p.durationSeconds, 'min') : d.duration,
      description: p.description, scaled: p.scaledDescription,
    }));
  }

  async function submit() {
    setBusy(true); setMessage(null); setErrors({});
    const input = {
      date: draft.date, title: draft.title, type: draft.type, scoreType: draft.scoreType,
      timeCapSeconds: parseClock(draft.timeCap, 'min'), durationSeconds: parseClock(draft.duration, 'min'),
      intervalSeconds: parseClock(draft.interval, 's'), rounds: int(draft.rounds),
      workSeconds: parseClock(draft.work, 's'), restSeconds: parseClock(draft.rest, 's'),
      description: draft.description, scaledDescription: draft.scaled || null, benchmarkName: draft.benchmarkName || null, notes: draft.notes || null,
    };
    try {
      const saved = wod ? await crossfitApi.save(wod.id, input) : await crossfitApi.create(input);
      onSaved(saved, !wod);
    } catch (error) {
      const feedback = apiErrorFeedback(error);
      setMessage(feedback.message); setErrors(feedback.fieldErrors); setBusy(false);
    }
  }

  const t = draft.type;
  return (
    <Drawer open={open} title={wod ? f.editTitle : f.newTitle} onClose={onClose}
      footer={(
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={busy}>{ptBR.common.cancel}</Button>
          <Button variant="primary" loading={busy} onClick={() => void submit()} data-testid="wod-save">{f.save}</Button>
        </div>
      )}>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void submit(); }} data-testid="wod-form">
        {message && <FormAlert message={message} />}
        <Select label={f.preset} hint={f.presetHint} value={preset} onChange={(e) => applyPreset(e.target.value)} data-testid="wod-preset">
          <option value="">{f.presetNone}</option>
          {BENCHMARK_PRESETS.map((b) => <option key={b.name} value={b.name}>{b.name}</option>)}
        </Select>
        <div className="grid grid-cols-2 gap-3">
          <Input label={f.date} type="date" value={draft.date} onChange={(e) => set('date', e.target.value)} error={errors.date} data-testid="wod-date" />
          <Input label={f.title} value={draft.title} maxLength={80} placeholder={f.titlePlaceholder} onChange={(e) => set('title', e.target.value)}
            error={errors.title} data-testid="wod-title" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Select label={f.type} value={t} onChange={(e) => changeType(e.target.value as WodType)} data-testid="wod-type">
            {WOD_TYPES.map((type) => <option key={type} value={type}>{copy.type[type]}</option>)}
          </Select>
          <Select label={f.scoreType} value={draft.scoreType} disabled={scoreLocked} hint={scoreLocked ? f.scoreLocked : undefined}
            onChange={(e) => set('scoreType', e.target.value as WodScoreType)} error={errors.scoreType} data-testid="wod-score">
            {(scoreLocked ? [draft.scoreType] : ALLOWED_SCORE_TYPES[t]).map((s) => <option key={s} value={s}>{copy.score[s]}</option>)}
          </Select>
        </div>
        {(t === 'FOR_TIME' || t === 'FREE') && (
          <Input label={f.timeCap} hint={f.timeCapHint} inputMode="numeric" value={draft.timeCap} onChange={(e) => set('timeCap', e.target.value)}
            error={errors.timeCapSeconds} data-testid="wod-timecap" />
        )}
        {t === 'AMRAP' && (
          <Input label={f.duration} inputMode="numeric" value={draft.duration} onChange={(e) => set('duration', e.target.value)}
            error={errors.durationSeconds} data-testid="wod-duration" />
        )}
        {t === 'EMOM' && (
          <div className="grid grid-cols-2 gap-3">
            <Input label={f.interval} inputMode="numeric" value={draft.interval} onChange={(e) => set('interval', e.target.value)} error={errors.intervalSeconds} data-testid="wod-interval" />
            <Input label={f.rounds} inputMode="numeric" value={draft.rounds} onChange={(e) => set('rounds', e.target.value)} error={errors.rounds} data-testid="wod-rounds" />
          </div>
        )}
        {t === 'TABATA' && (
          <div className="grid grid-cols-3 gap-3">
            <Input label={f.work} inputMode="numeric" value={draft.work} onChange={(e) => set('work', e.target.value)} error={errors.workSeconds} data-testid="wod-work" />
            <Input label={f.rest} inputMode="numeric" value={draft.rest} onChange={(e) => set('rest', e.target.value)} error={errors.restSeconds} data-testid="wod-rest" />
            <Input label={f.rounds} inputMode="numeric" value={draft.rounds} onChange={(e) => set('rounds', e.target.value)} error={errors.rounds} data-testid="wod-rounds" />
          </div>
        )}
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium text-[var(--shapeiro-ink)]">{f.description}</span>
          <textarea rows={5} maxLength={4000} value={draft.description} placeholder={f.descriptionPlaceholder} onChange={(e) => set('description', e.target.value)}
            className={textareaClass} data-testid="wod-description" aria-invalid={errors.description ? true : undefined} />
          {errors.description && <span role="alert" className="text-[12px] text-[var(--shapeiro-danger)]">{errors.description}</span>}
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium text-[var(--shapeiro-ink)]">{f.scaled}</span>
          <textarea rows={3} maxLength={4000} value={draft.scaled} onChange={(e) => set('scaled', e.target.value)} className={textareaClass} data-testid="wod-scaled" />
        </label>
        <Input label={f.benchmarkName} hint={f.benchmarkHint} value={draft.benchmarkName} maxLength={60} onChange={(e) => set('benchmarkName', e.target.value)}
          error={errors.benchmarkName} data-testid="wod-benchmark" />
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium text-[var(--shapeiro-ink)]">{f.notes}</span>
          <textarea rows={2} maxLength={1000} value={draft.notes} onChange={(e) => set('notes', e.target.value)} className={textareaClass} />
        </label>
      </form>
    </Drawer>
  );
}
