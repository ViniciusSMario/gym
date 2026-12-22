'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import { ClipboardIcon, UploadIcon } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { DocumentFileError, prepareDocument } from '../../lib/document-file';

const copy = ptBR.documents.certificate;

/** Escolhe a foto ou o PDF, já reduz a foto grande e mostra o que vai ser enviado. */
export function DocumentFilePicker({ file, error, onFile, onError }: { file: Blob | null; error?: string; onFile: (file: Blob | null) => void; onError: (message: string) => void }) {
  const inputId = useId();
  const [busy, setBusy] = useState(false);
  const preview = useMemo(() => (file && file.type.startsWith('image/') ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const pick = async (picked: File | undefined) => {
    if (!picked) return;
    setBusy(true);
    try { onFile(await prepareDocument(picked)); } catch (err) {
      onFile(null);
      onError(copy[err instanceof DocumentFileError ? err.reason : 'fileUnreadable']);
    } finally { setBusy(false); }
  };
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={inputId} className="flex min-h-[96px] cursor-pointer flex-col items-center justify-center gap-2 overflow-hidden rounded-[var(--shapeiro-radius-card)] border border-dashed border-[var(--shapeiro-border-strong)] bg-[var(--shapeiro-field)] p-3 text-center focus-within:ring-2 focus-within:ring-[var(--shapeiro-ink)]">
        {preview
          // eslint-disable-next-line @next/next/no-img-element -- prévia local do arquivo escolhido
          ? <img src={preview} alt="" className="max-h-56 rounded-[12px] object-contain" />
          : file && <span className="inline-flex items-center gap-2 text-[14px] font-medium text-[var(--shapeiro-ink)]"><ClipboardIcon size={18} /> PDF</span>}
        <span className="inline-flex items-center gap-2 text-[14px] font-medium text-[var(--shapeiro-ink)]"><UploadIcon size={16} />{busy ? ptBR.memberApp.loading : file ? copy.chooseAgain : copy.choose}</span>
        <input id={inputId} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="sr-only" data-testid="certificate-file"
          onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
      </label>
      {error && <p role="alert" className="text-[13px] text-[var(--shapeiro-accent)]">{error}</p>}
    </div>
  );
}
