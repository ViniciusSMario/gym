'use client';

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { WA_MESSAGE_MAX, WA_UPLOAD_MAX_BYTES, WA_UPLOAD_TYPES, type WaConversation, type WaMessage } from '@shapeiro/contracts';
import { AlertCircleIcon, Button, CheckIcon, ChevronLeftIcon, ClipboardIcon, PencilIcon, SendIcon, SkeletonBlock, UploadIcon, XIcon, cn } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { WA_READ_EVENT, waMediaUrl, whatsappApi } from '../../lib/api-crm';
import { apiErrorFeedback } from '../../lib/form-errors';
import { formatPhone } from '../../lib/ops-format';
import { FormAlert } from '../admin/form-alert';
import { Avatar } from '../member/parts';
import { ContextPanel } from './context-panel';
import { StatusTag } from './conversations-view';
import { QuickReplies } from './quick-replies';

const copy = ptBR.crm.inbox;
const POLL_MS = 3_000;

const dayKey = (iso: string, timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(iso));
function dayLabel(key: string, timeZone: string) {
  if (key === dayKey(new Date().toISOString(), timeZone)) return copy.today;
  if (key === dayKey(new Date(Date.now() - 86_400_000).toISOString(), timeZone)) return copy.yesterday;
  return new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${key}T12:00:00Z`));
}

export function ConversationThread({ id, canWrite, tz, onBack, onChanged }: { id: string; canWrite: boolean; tz: string; onBack: () => void; onChanged: () => void }) {
  const [conversation, setConversation] = useState<WaConversation | null>(null);
  const [messages, setMessages] = useState<WaMessage[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [draft, setDraft] = useState('');
  const [note, setNote] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quick, setQuick] = useState(false);
  const [showContext, setShowContext] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const stick = useRef(true);
  const keep = useRef<number | null>(null);
  const firstLoad = useRef(true);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    const page = await whatsappApi.thread(id, undefined, signal);
    if (signal?.aborted) return;
    setConversation(page.conversation);
    // A página nova traz também o "entregue/lida" das mensagens que já estavam na tela
    setMessages((prev) => {
      const fresh = new Set(page.messages.map((m) => m.id));
      return [...(prev ?? []).filter((m) => !fresh.has(m.id) && m.createdAt <= (page.messages[0]?.createdAt ?? '')), ...page.messages];
    });
    if (firstLoad.current) { setHasMore(page.hasMore); firstLoad.current = false; }
    if (page.conversation.unread > 0 && canWrite && document.visibilityState === 'visible') {
      await whatsappApi.read(id).then(() => window.dispatchEvent(new Event(WA_READ_EVENT))).catch(() => undefined);
    }
  }, [id, canWrite]);

  useEffect(() => {
    const controller = new AbortController();
    const run = () => { if (document.visibilityState === 'visible') refresh(controller.signal).catch((err) => { if (!controller.signal.aborted && firstLoad.current) setError(apiErrorFeedback(err).message); }); };
    run();
    const timer = window.setInterval(run, POLL_MS);
    document.addEventListener('visibilitychange', run);
    return () => { controller.abort(); window.clearInterval(timer); document.removeEventListener('visibilitychange', run); };
  }, [refresh]);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (keep.current !== null) { el.scrollTop = el.scrollHeight - keep.current; keep.current = null; } else if (stick.current) el.scrollTop = el.scrollHeight;
  }, [messages]);
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (el) { el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 168)}px`; }
  }, [draft]);

  const older = async () => {
    const first = messages?.[0];
    if (!first) return;
    setLoadingOlder(true);
    try {
      const page = await whatsappApi.thread(id, first.id);
      const el = scrollRef.current; keep.current = el ? el.scrollHeight - el.scrollTop : null;
      setMessages((prev) => [...page.messages, ...(prev ?? [])]); setHasMore(page.hasMore);
    } catch (err) { setError(apiErrorFeedback(err).message); } finally { setLoadingOlder(false); }
  };

  const send = async (text = draft, asNote = note) => {
    const body = text.trim();
    if (sending || (!body && !file) || body.length > WA_MESSAGE_MAX) return;
    setSending(true); setError(null); stick.current = true;
    try {
      const sent = file && !asNote ? await whatsappApi.sendFile(id, file, body) : await whatsappApi.send(id, body, asNote);
      setMessages((prev) => [...(prev ?? []), sent]);
      if (text === draft) setDraft('');
      setFile(null); onChanged(); inputRef.current?.focus();
    } catch (err) { setError(apiErrorFeedback(err).message); } finally { setSending(false); }
  };
  const pickFile = (next: File | undefined) => {
    if (!next) return;
    if (!(WA_UPLOAD_TYPES as readonly string[]).includes(next.type)) { setError('Envie uma foto (JPG, PNG, WebP) ou um PDF.'); return; }
    if (next.size > WA_UPLOAD_MAX_BYTES) { setError('O arquivo passa de 10 MB.'); return; }
    setError(null); setNote(false); setFile(next);
  };
  const patch = async (input: Parameters<typeof whatsappApi.update>[1]) => {
    setError(null);
    try { setConversation(await whatsappApi.update(id, input)); onChanged(); } catch (err) { setError(apiErrorFeedback(err).message); }
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); }
    // "/" com a caixa vazia abre as respostas prontas
    if (e.key === '/' && draft === '' && !note) { e.preventDefault(); setQuick(true); }
  };
  const time = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: tz });
  const tool = 'grid h-10 w-10 shrink-0 place-items-center rounded-full text-[var(--shapeiro-ink-soft)] hover:bg-[var(--shapeiro-hover)] hover:text-[var(--shapeiro-ink)]';

  if (!conversation) {
    return <div className="flex h-full flex-col gap-3 p-5">{error ? <FormAlert message={error} /> : [0, 1, 2].map((i) => <SkeletonBlock key={i} className={cn('h-14', i % 2 ? 'ml-auto w-1/2' : 'w-2/3')} rounded="card" />)}</div>;
  }
  return (
    <div className="grid h-full min-h-0 grid-cols-1 xl:grid-cols-[minmax(0,1fr)_290px]">
      <section className={`h-full min-h-0 min-w-0 flex-col xl:flex ${showContext ? 'hidden' : 'flex'}`} data-testid="wa-thread">
        <header className="flex items-center gap-3 border-b border-[var(--shapeiro-border)] px-3 py-3 sm:px-5">
          <button type="button" onClick={onBack} aria-label={copy.back} className={`${tool} lg:hidden`}><ChevronLeftIcon size={18} /></button>
          <button type="button" onClick={() => setShowContext(true)} className="flex min-w-0 flex-1 items-center gap-3 text-left xl:pointer-events-none" aria-label={`${ptBR.crm.context.title}: ${conversation.name}`}>
            <Avatar name={conversation.name} size={40} />
            <span className="min-w-0">
              <span className="block truncate text-[16px] font-semibold text-[var(--shapeiro-ink)]">{conversation.name}</span>
              <span className="flex items-center gap-2 whitespace-nowrap text-[13px] tabular-nums text-[var(--shapeiro-ink-muted)]">{conversation.phone ? formatPhone(conversation.phone) : null}<span className="hidden sm:inline-flex"><StatusTag c={conversation} /></span></span>
            </span>
          </button>
          {canWrite && (conversation.done
            ? <Button size="sm" variant="secondary" onClick={() => void patch({ done: false })}>{copy.reopen}</Button>
            : <Button size="sm" variant="secondary" leftIcon={<CheckIcon size={14} />} onClick={() => void patch({ done: true })} data-testid="wa-done">{copy.done}</Button>)}
        </header>
        <div ref={scrollRef} role="log" aria-live="polite" aria-label={conversation.name} data-testid="wa-messages"
          onScroll={() => { const el = scrollRef.current; if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}
          className="shapeiro-scroll flex min-h-0 flex-1 flex-col overflow-y-auto bg-[var(--shapeiro-paper)] px-3 py-4 sm:px-5">
          {hasMore && <div className="mb-3 flex justify-center"><Button size="sm" variant="secondary" loading={loadingOlder} onClick={() => void older()}>{copy.older}</Button></div>}
          {messages?.length === 0 && <p className="m-auto text-[14px] text-[var(--shapeiro-ink-muted)]">{copy.noMessages}</p>}
          <div className="mt-auto flex flex-col">
            {(messages ?? []).map((m, i) => {
              const prev = messages![i - 1]; const key = dayKey(m.createdAt, tz); const newDay = !prev || dayKey(prev.createdAt, tz) !== key;
              const mine = m.direction !== 'IN'; const isNote = m.direction === 'NOTE'; const failed = m.status === 'FAILED';
              const grouped = !newDay && prev?.direction === m.direction && prev.author === m.author && prev.automatic === m.automatic;
              return (
                <Fragment key={m.id}>
                  {newDay && <p className="my-4 text-center text-[12.5px] font-medium text-[var(--shapeiro-ink-muted)] first:mt-0">{dayLabel(key, tz)}</p>}
                  <div data-testid="wa-message" data-direction={m.direction} data-status={m.status} className={cn('flex max-w-[min(560px,84%)] flex-col', mine ? 'items-end self-end' : 'items-start self-start', grouped ? 'mt-1' : 'mt-3')}>
                    {!grouped && mine && (m.automatic || m.author || isNote) && <p className="mb-1 px-1 text-[12px] text-[var(--shapeiro-ink-muted)]">{m.automatic ? copy.automatic : [m.author, isNote ? copy.noteTag : null].filter(Boolean).join(' · ')}</p>}
                    <div className={cn('max-w-full whitespace-pre-wrap break-words rounded-[18px] px-3.5 py-2 text-[14.5px] leading-[1.45]',
                      isNote ? 'rounded-br-[6px] bg-[var(--shapeiro-warning-bg)] text-[var(--shapeiro-ink)]'
                        : mine ? 'rounded-br-[6px] bg-[var(--shapeiro-ink)] text-[var(--shapeiro-paper)]'
                          : 'rounded-bl-[6px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] text-[var(--shapeiro-ink)]')}>
                      {m.media && <Media message={m} onLoad={() => { const el = scrollRef.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }} />}
                      {m.body}
                      <span className="ml-2 inline-block translate-y-[2px] text-[11px] tabular-nums opacity-60">{time.format(new Date(m.createdAt))}{m.direction === 'OUT' && !failed && <span title={copy.status[m.status]} aria-label={copy.status[m.status]}>{m.status === 'PENDING' ? ' …' : m.status === 'SENT' ? ' ✓' : ' ✓✓'}</span>}</span>
                    </div>
                    {failed && (
                      <p className="mt-1 flex flex-wrap items-center gap-1.5 px-1 text-[12.5px] font-medium text-[var(--shapeiro-accent)]">
                        <AlertCircleIcon size={13} /> {m.error ?? copy.failed}
                        {m.body && !m.media && canWrite && <button type="button" onClick={() => void send(m.body, false)} className="underline underline-offset-2">{copy.retry}</button>}
                      </p>
                    )}
                  </div>
                </Fragment>
              );
            })}
          </div>
        </div>
        {canWrite && (
          <form onSubmit={(e) => { e.preventDefault(); void send(); }} className={`relative flex flex-col gap-2 border-t border-[var(--shapeiro-border)] p-3 ${note ? 'bg-[var(--shapeiro-warning-bg)]' : ''}`}>
            {error && <FormAlert message={error} />}
            {quick && <QuickReplies onClose={() => { setQuick(false); inputRef.current?.focus(); }} onUse={(body) => { setDraft(body); setQuick(false); window.requestAnimationFrame(() => inputRef.current?.focus()); }} />}
            {file && (
              <p className="flex w-fit items-center gap-2 rounded-full bg-[var(--shapeiro-field)] py-1 pl-3.5 pr-1.5 text-[13px] font-medium text-[var(--shapeiro-ink)]">
                {file.name}<button type="button" onClick={() => setFile(null)} aria-label={copy.removeFile} className="grid h-7 w-7 place-items-center rounded-full hover:bg-[var(--shapeiro-hover)]"><XIcon size={13} /></button>
              </p>
            )}
            <div className="flex items-end gap-1.5">
              <div className="flex">
                <button type="button" className={tool} onClick={() => setQuick((v) => !v)} aria-label={copy.quick} title={copy.quick} data-testid="wa-quick"><ClipboardIcon size={17} /></button>
                <button type="button" className={tool} onClick={() => fileRef.current?.click()} aria-label={copy.attach} title={copy.attach}><UploadIcon size={17} /></button>
                <button type="button" className={cn(tool, note && 'bg-[var(--shapeiro-ink)] text-[var(--shapeiro-card)] hover:bg-[var(--shapeiro-ink)] hover:text-[var(--shapeiro-card)]')} aria-pressed={note} onClick={() => { setNote((v) => !v); setFile(null); inputRef.current?.focus(); }} aria-label={copy.note} title={copy.note} data-testid="wa-note"><PencilIcon size={17} /></button>
                <input ref={fileRef} type="file" accept={WA_UPLOAD_TYPES.join(',')} className="hidden" onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ''; }} />
              </div>
              <textarea ref={inputRef} rows={1} value={draft} maxLength={WA_MESSAGE_MAX} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKeyDown} data-testid="wa-input"
                onPaste={(e) => { const pasted = e.clipboardData.files[0]; if (pasted) { e.preventDefault(); pickFile(pasted); } }}
                placeholder={note ? copy.notePlaceholder : copy.placeholder} aria-label={note ? copy.notePlaceholder : copy.placeholder}
                className="min-h-[44px] min-w-0 flex-1 resize-none rounded-[16px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] px-3.5 py-[11px] text-[15px] leading-[1.4] text-[var(--shapeiro-ink)] outline-none placeholder:text-[var(--shapeiro-ink-muted)] focus:border-[var(--shapeiro-border-strong)]" />
              <Button type="submit" variant={note ? 'primary' : 'accent'} loading={sending} disabled={!draft.trim() && !file} className="h-11" aria-label={note ? copy.saveNote : copy.send} leftIcon={<SendIcon size={15} />} data-testid="wa-send">
                <span className="hidden sm:inline">{note ? copy.saveNote : copy.send}</span>
              </Button>
            </div>
          </form>
        )}
      </section>
      <ContextPanel conversation={conversation} canWrite={canWrite} tz={tz} className={showContext ? 'flex' : 'hidden xl:flex'} onBack={() => setShowContext(false)} onPatch={patch} onLead={() => { void refresh(); onChanged(); }} />
    </div>
  );
}

function Media({ message, onLoad }: { message: WaMessage; onLoad: () => void }) {
  const media = message.media!;
  const label = media.name ?? copy.media[media.kind];
  if (!media.path) return <span className="mb-1 block opacity-80">{copy.media[media.kind === 'document' ? 'missing' : media.kind]}{media.kind === 'document' ? '' : `. ${copy.media.missing}`}</span>;
  const url = waMediaUrl(media.path);
  if (media.kind === 'image') {
    return (
      <a href={url} target="_blank" rel="noreferrer" className="mb-1 block">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt={label} onLoad={onLoad} className="max-h-72 max-w-full rounded-[12px]" />
      </a>
    );
  }
  if (media.kind === 'audio') return <audio controls preload="metadata" src={url} aria-label={label} className="mb-1 w-64 max-w-full" />;
  if (media.kind === 'video') return <video controls preload="metadata" src={url} aria-label={label} className="mb-1 max-h-72 max-w-full rounded-[12px]" />;
  return <a href={url} target="_blank" rel="noreferrer" className="mb-1 flex items-center gap-2 font-medium underline underline-offset-2"><ClipboardIcon size={15} />{label}</a>;
}
