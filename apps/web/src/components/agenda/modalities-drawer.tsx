'use client';

import { useState } from 'react';
import { MODALITY_CATEGORY_LABELS, ModalityCategorySchema, type AgendaModality, type ModalityCategory } from '@shapeiro/contracts';
import { Button, Drawer, Input, Select } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { agendaApi } from '../../lib/api-agenda';
import { COLOR_SWATCHES, modalityColor } from './agenda-utils';

const copy = ptBR.ops.agenda;
const errMsg = (e: unknown) => (e instanceof Error ? e.message : ptBR.errors.validationFailed);

/** Tipos de aula da academia. A categoria decide qual especialidade o professor precisa ter. */
export function ModalitiesDrawer({ modalities, onClose, onChanged }: { modalities: AgendaModality[]; onClose: () => void; onChanged: () => void }) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState<ModalityCategory>('STRENGTH');
  const [color, setColor] = useState<string | null>(null);
  const [duration, setDuration] = useState('60');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError(null);
    try { await fn(); onChanged(); return true; } catch (e) { setError(errMsg(e)); return false; } finally { setBusy(false); }
  };
  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    if (await run(() => agendaApi.createModality({ name: name.trim(), category, colorHex: color, defaultDurationMinutes: Number(duration) || 60 }))) {
      setName(''); setColor(null);
    }
  };

  return (
    <Drawer open title={copy.modalities} onClose={onClose}>
      <div className="flex flex-col gap-5" data-testid="modalities-drawer">
        {error && <p role="alert" className="rounded-[12px] bg-[var(--shapeiro-accent-bg)] px-3 py-2 text-[13px] text-[var(--shapeiro-accent)]">{error}</p>}
        <ul className="flex flex-col gap-1.5">
          {modalities.map((m) => (
            <li key={m.id} className={`flex items-center gap-3 rounded-[14px] border border-[var(--shapeiro-border)] px-3 py-2 ${m.isActive ? '' : 'opacity-60'}`} data-testid="modality-row">
              <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: modalityColor(m) }} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium text-[var(--shapeiro-ink)]">{m.name}{m.isActive ? '' : ` · ${copy.inactive}`}</span>
                <span className="block text-[12px] text-[var(--shapeiro-ink-muted)]">{MODALITY_CATEGORY_LABELS[m.category]}{m.defaultDurationMinutes ? ` · ${m.defaultDurationMinutes} min` : ''}</span>
              </span>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void run(() => agendaApi.updateModality(m.id, { isActive: !m.isActive }))}>
                {m.isActive ? copy.deactivate : copy.activate}
              </Button>
            </li>
          ))}
        </ul>

        <form onSubmit={add} className="flex flex-col gap-3 border-t border-[var(--shapeiro-border)] pt-4" data-testid="modality-form">
          <h3 className="text-[13px] font-semibold text-[var(--shapeiro-ink-soft)]">{copy.addModality}</h3>
          <Input label={copy.modalityName} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} required data-testid="modality-name" />
          <div className="grid grid-cols-2 gap-3">
            <Select label={copy.category} value={category} onChange={(e) => setCategory(e.target.value as ModalityCategory)} data-testid="modality-category">
              {ModalityCategorySchema.options.map((c) => <option key={c} value={c}>{MODALITY_CATEGORY_LABELS[c]}</option>)}
            </Select>
            <Input label={copy.defaultDuration} type="number" min={15} max={240} step={5} value={duration} onChange={(e) => setDuration(e.target.value)} />
          </div>
          <fieldset>
            <legend className="mb-1.5 text-[13px] font-medium text-[var(--shapeiro-ink-soft)]">{copy.color}</legend>
            <div className="flex flex-wrap gap-2">
              {COLOR_SWATCHES.map((c) => (
                <button key={c} type="button" aria-label={c} aria-pressed={color === c} onClick={() => setColor(color === c ? null : c)}
                  className={`h-7 w-7 rounded-full ring-offset-2 ring-offset-[var(--shapeiro-card)] ${color === c ? 'ring-2 ring-[var(--shapeiro-ink)]' : ''}`} style={{ background: c }} />
              ))}
            </div>
          </fieldset>
          <Button variant="primary" type="submit" disabled={busy || !name.trim()} data-testid="modality-add">{copy.addModality}</Button>
        </form>
      </div>
    </Drawer>
  );
}
