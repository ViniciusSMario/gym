'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { WaQuickReply } from '@shapeiro/contracts';
import { Button, Input, PencilIcon, PlusIcon, XIcon } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { whatsappApi } from '../../lib/api-crm';
import { apiErrorFeedback } from '../../lib/form-errors';
import { useApiResource } from '../../lib/use-api-resource';
import { FormAlert } from '../admin/form-alert';
import { textareaClass } from './parts';

const copy = ptBR.crm.quick;

/** Abre em cima da caixa de texto: escolhe, confere e envia. */
export function QuickReplies({ onUse, onClose }: { onUse: (body: string) => void; onClose: () => void }) {
  const loader = useCallback((signal?: AbortSignal) => whatsappApi.quickReplies(signal), []);
  const list = useApiResource(loader, []);
  const [editing, setEditing] = useState<WaQuickReply | 'new' | null>(null);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); if (editing) setEditing(null); else onClose(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing, onClose]);
  return (
    <section aria-label={copy.title} data-testid="wa-quick-panel" className="shapeiro-scroll absolute bottom-[calc(100%-4px)] left-3 right-3 z-10 max-h-[360px] overflow-y-auto rounded-[20px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] p-3 shadow-[var(--shapeiro-shadow-menu)] sm:right-auto sm:w-[420px]">
      <div className="flex items-center justify-between gap-2 px-1.5 pb-2">
        <h2 className="font-display text-[16px] font-semibold text-[var(--shapeiro-ink)]">{copy.title}</h2>
        <button type="button" onClick={onClose} aria-label={ptBR.common.close} className="grid h-8 w-8 place-items-center rounded-full hover:bg-[var(--shapeiro-hover)]"><XIcon size={14} /></button>
      </div>
      {editing ? <EditReply reply={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void list.reload(); }} /> : (
        <>
          {list.data?.length === 0 && <p className="px-1.5 pb-3 text-[14px] text-[var(--shapeiro-ink-muted)]">{copy.empty}</p>}
          <ul>
            {(list.data ?? []).map((r) => (
              <li key={r.id} className="flex items-center gap-1 rounded-[14px] hover:bg-[var(--shapeiro-hover)]">
                <button type="button" onClick={() => onUse(r.body)} className="min-w-0 flex-1 px-2.5 py-2 text-left" data-testid="wa-quick-use">
                  <span className="block truncate text-[14.5px] font-medium text-[var(--shapeiro-ink)]">{r.title}</span><span className="block truncate text-[13px] text-[var(--shapeiro-ink-muted)]">{r.body}</span>
                </button>
                <button type="button" onClick={() => setEditing(r)} aria-label={`${copy.edit}: ${r.title}`} className="mr-1 grid h-9 w-9 shrink-0 place-items-center rounded-full text-[var(--shapeiro-ink-muted)] hover:text-[var(--shapeiro-ink)]"><PencilIcon size={14} /></button>
              </li>
            ))}
          </ul>
          <Button type="button" size="sm" variant="secondary" leftIcon={<PlusIcon size={13} />} className="mt-2" onClick={() => setEditing('new')} data-testid="wa-quick-new">{copy.add}</Button>
        </>
      )}
    </section>
  );
}

/** Fica dentro do formulário da mensagem, então não pode ser outro <form>. */
function EditReply({ reply, onClose, onSaved }: { reply: WaQuickReply | null; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState(reply?.title ?? '');
  const [body, setBody] = useState(reply?.body ?? '');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (go: () => Promise<unknown>, e?: FormEvent) => {
    e?.preventDefault(); setPending(true); setError(null);
    try { await go(); onSaved(); } catch (err) { setError(apiErrorFeedback(err).message); } finally { setPending(false); }
  };
  return (
    <div className="flex flex-col gap-3 px-1.5 pb-1">
      {error && <FormAlert message={error} />}
      <Input label={copy.name} placeholder={copy.namePlaceholder} value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} data-testid="wa-quick-title" />
      <label className="flex flex-col gap-1.5">
        <span className="text-[13px] font-medium text-[var(--shapeiro-ink-soft)]">{copy.body}</span>
        <textarea rows={4} maxLength={1000} value={body} onChange={(e) => setBody(e.target.value)} className={textareaClass} data-testid="wa-quick-body" />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" type="button" size="sm" loading={pending} disabled={title.trim().length < 2 || body.trim().length < 2} onClick={() => void run(() => whatsappApi.saveQuickReply(reply?.id ?? null, { title, body }))} data-testid="wa-quick-save">{copy.save}</Button>
        <Button type="button" size="sm" variant="secondary" onClick={onClose}>{ptBR.common.cancel}</Button>
        {reply && <Button type="button" size="sm" variant="ghost" className="ml-auto" onClick={() => void run(() => whatsappApi.removeQuickReply(reply.id))}>{copy.remove}</Button>}
      </div>
    </div>
  );
}
