'use client';

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { TEAM_MESSAGE_MAX, type TeamMessage } from '@shapeiro/contracts';
import { BandCard, Button, ChatIcon, ConfirmDialog, EmptyState, SendIcon, SkeletonBlock, TrashIcon, cn } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { apiErrorFeedback } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { CHAT_READ_EVENT, teamChatApi } from '../../lib/api-ops';
import { AdminPageHeader } from '../admin/page-header';
import { FormAlert } from '../admin/form-alert';
import { Avatar } from '../member/parts';
import { useSession } from '../session-provider';

const copy = ptBR.ops.chat;
const POLL_MS = 4000;
/** Mensagens seguidas da mesma pessoa em até 5 min ficam num bloco só. */
const GROUP_MS = 5 * 60_000;

function dayKey(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
}

function dayLabel(key: string, timeZone: string) {
  const today = dayKey(new Date().toISOString(), timeZone);
  const yesterday = dayKey(new Date(Date.now() - 86_400_000).toISOString(), timeZone);
  if (key === today) return copy.today;
  if (key === yesterday) return copy.yesterday;
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  return new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
    .format(new Date(Date.UTC(y, m - 1, d)));
}

export function TeamChatView() {
  const { user } = useSession();
  const timeZone = user?.organization.timezone ?? 'America/Sao_Paulo';
  const timeFmt = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone });

  const [messages, setMessages] = useState<TeamMessage[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<TeamMessage | null>(null);
  const [removePending, setRemovePending] = useState(false);
  const [freshIds, setFreshIds] = useState<Set<string>>(new Set());
  const [unseenBelow, setUnseenBelow] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const stickToBottom = useRef(true);
  const keepOffset = useRef<number | null>(null);
  const lastId = messages?.at(-1)?.id;

  const markRead = useCallback(() => {
    if (document.visibilityState !== 'visible') return;
    void teamChatApi.markRead().then(() => window.dispatchEvent(new Event(CHAT_READ_EVENT))).catch(() => undefined);
  }, []);

  // primeira carga
  useEffect(() => {
    const controller = new AbortController();
    teamChatApi.list({}, controller.signal)
      .then((page) => { setMessages(page.items); setHasMore(page.hasMore); markRead(); })
      .catch((err) => { if (!controller.signal.aborted) setError(apiErrorFeedback(err).message); });
    return () => controller.abort();
  }, [markRead]);

  const appendNew = useCallback((items: TeamMessage[]) => {
    if (items.length === 0) return;
    setMessages((prev) => {
      const known = new Set((prev ?? []).map((m) => m.id));
      const fresh = items.filter((m) => !known.has(m.id));
      if (fresh.length === 0) return prev;
      setFreshIds((ids) => new Set([...ids, ...fresh.map((m) => m.id)]));
      if (!stickToBottom.current && fresh.some((m) => !m.mine)) setUnseenBelow(true);
      return [...(prev ?? []), ...fresh];
    });
  }, []);

  // novidades enquanto a conversa está aberta
  useEffect(() => {
    if (messages === null) return;
    let stopped = false;
    const tick = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const page = await teamChatApi.list(lastId ? { after: lastId } : {});
        if (stopped) return;
        if (page.items.length > 0) { appendNew(page.items); markRead(); }
      } catch { /* a próxima volta tenta de novo */ }
    };
    const timer = window.setInterval(() => void tick(), POLL_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') { void tick(); markRead(); } };
    document.addEventListener('visibilitychange', onVisible);
    return () => { stopped = true; window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [messages === null, lastId, appendNew, markRead]); // eslint-disable-line react-hooks/exhaustive-deps

  // rolagem: grudado no fim quando a pessoa já está lá; ao carregar antigas, mantém a posição
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (keepOffset.current !== null) {
      el.scrollTop = el.scrollHeight - keepOffset.current;
      keepOffset.current = null;
    } else if (stickToBottom.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (stickToBottom.current) setUnseenBelow(false);
  };

  const scrollToEnd = () => {
    const el = scrollRef.current;
    if (!el) return;
    stickToBottom.current = true;
    setUnseenBelow(false);
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  };

  const loadOlder = async () => {
    const first = messages?.[0];
    if (!first) return;
    setLoadingOlder(true);
    try {
      const page = await teamChatApi.list({ before: first.id });
      const el = scrollRef.current;
      keepOffset.current = el ? el.scrollHeight - el.scrollTop : null;
      setMessages((prev) => [...page.items, ...(prev ?? [])]);
      setHasMore(page.hasMore);
    } catch (err) {
      setError(apiErrorFeedback(err).message);
    } finally {
      setLoadingOlder(false);
    }
  };

  const trimmed = draft.trim();
  const over = draft.length - TEAM_MESSAGE_MAX;

  const send = async () => {
    if (!trimmed || over > 0 || sending) return;
    setSending(true); setError(null);
    try {
      const sent = await teamChatApi.send(trimmed);
      stickToBottom.current = true;
      // limpa só o que foi enviado: o que a pessoa digitou enquanto enviava fica
      setDraft((current) => (current.trim() === trimmed ? '' : current));
      appendNew([sent]);
      inputRef.current?.focus();
    } catch (err) {
      setError(apiErrorFeedback(err).message);
    } finally {
      setSending(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send();
    }
  };

  // caixa de texto cresce até ~6 linhas
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  }, [draft]);

  const confirmRemove = async () => {
    if (!removing) return;
    setRemovePending(true);
    try {
      await teamChatApi.remove(removing.id);
      setMessages((prev) => (prev ?? []).filter((m) => m.id !== removing.id));
      setRemoving(null);
    } catch (err) {
      setError(apiErrorFeedback(err).message);
      setRemoving(null);
    } finally {
      setRemovePending(false);
    }
  };

  return (
    <>
      <AdminPageHeader title={copy.title} />
      {error && <FormAlert message={error} />}
      <BandCard className="flex flex-col gap-0 overflow-hidden p-0">
        <div className="relative">
          <div ref={scrollRef} onScroll={onScroll} data-testid="chat-messages"
            className="shapeiro-scroll flex h-[calc(100dvh-330px)] min-h-[380px] flex-col overflow-y-auto px-3 py-4 sm:px-6"
            role="log" aria-live="polite" aria-label={copy.title}>
            {messages === null ? (
              <div className="flex flex-col gap-3">
                {[0, 1, 2].map((i) => <SkeletonBlock key={i} className={cn('h-14', i % 2 ? 'ml-auto w-1/2' : 'w-2/3')} rounded="card" />)}
              </div>
            ) : messages.length === 0 ? (
              <div className="m-auto">
                <EmptyState icon={<ChatIcon size={20} />} title={copy.emptyTitle} description={copy.emptyDescription} />
              </div>
            ) : (
              <>
                {hasMore && (
                  <div className="mb-3 flex justify-center">
                    <Button size="sm" variant="secondary" loading={loadingOlder} onClick={() => void loadOlder()}>{copy.older}</Button>
                  </div>
                )}
                <div className="mt-auto flex flex-col">
                  {messages.map((m, i) => {
                    const prev = messages[i - 1];
                    const key = dayKey(m.createdAt, timeZone);
                    const newDay = !prev || dayKey(prev.createdAt, timeZone) !== key;
                    const grouped = !newDay && prev && prev.author.id === m.author.id
                      && new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() < GROUP_MS;
                    return (
                      <Fragment key={m.id}>
                        {newDay && (
                          <div className="my-4 flex items-center gap-3 first:mt-0">
                            <span className="h-px flex-1 bg-[var(--shapeiro-border)]" />
                            <span className="font-display text-[11.5px] font-semibold uppercase tracking-[0.12em] text-[var(--shapeiro-ink-muted)]">
                              {dayLabel(key, timeZone)}
                            </span>
                            <span className="h-px flex-1 bg-[var(--shapeiro-border)]" />
                          </div>
                        )}
                        <div data-testid="chat-message"
                          className={cn('group flex items-end gap-2.5', m.mine ? 'flex-row-reverse' : '', grouped ? 'mt-1' : 'mt-3',
                            freshIds.has(m.id) && (m.mine ? 'shapeiro-chat-in-mine' : 'shapeiro-chat-in'))}>
                          <span className={cn('w-8 shrink-0', m.mine && 'hidden sm:block')}>
                            {!m.mine && !grouped && <Avatar name={m.author.name} size={32} />}
                          </span>
                          <div className={cn('flex min-w-0 max-w-[min(560px,78%)] flex-col', m.mine ? 'items-end' : 'items-start')}>
                            {!grouped && (
                              <p className="mb-1 flex items-baseline gap-1.5 px-1 text-[12px]">
                                <span className="font-semibold text-[var(--shapeiro-ink)]">{m.mine ? copy.you : m.author.name}</span>
                                {!m.mine && <span className="text-[var(--shapeiro-ink-muted)]">· {m.author.roleName}</span>}
                              </p>
                            )}
                            <div className="flex items-center gap-1.5">
                              {m.mine && (
                                <button type="button" onClick={() => setRemoving(m)} aria-label={copy.remove}
                                  className="grid h-7 w-7 place-items-center rounded-full text-[var(--shapeiro-ink-muted)] opacity-0 transition-opacity hover:bg-[var(--shapeiro-field)] hover:text-[var(--shapeiro-ink)] focus-visible:opacity-100 group-hover:opacity-100">
                                  <TrashIcon size={13} />
                                </button>
                              )}
                              <div className={cn('whitespace-pre-wrap break-words rounded-[18px] px-3.5 py-2 text-[14.5px] leading-[1.45]',
                                m.mine
                                  ? 'rounded-br-[6px] bg-[var(--shapeiro-ink)] text-[var(--shapeiro-paper)]'
                                  : 'rounded-bl-[6px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] text-[var(--shapeiro-ink)]')}>
                                {m.body}
                                <span className={cn('ml-2 inline-block translate-y-[2px] text-[10.5px] tabular-nums',
                                  m.mine ? 'text-[var(--shapeiro-paper)] opacity-60' : 'text-[var(--shapeiro-ink-muted)]')}>
                                  {timeFmt.format(new Date(m.createdAt))}
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>
                      </Fragment>
                    );
                  })}
                </div>
              </>
            )}
          </div>
          {unseenBelow && (
            <button type="button" onClick={scrollToEnd}
              className="shapeiro-anim-rise absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-[var(--shapeiro-accent)] px-3.5 py-1.5 text-[12.5px] font-semibold text-white shadow-[var(--shapeiro-shadow-menu)]">
              ↓ {copy.newBelow}
            </button>
          )}
        </div>

        <form className="flex items-end gap-2 border-t border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] p-3 sm:p-4"
          onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <textarea ref={inputRef} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKeyDown}
              rows={1} placeholder={copy.placeholder} aria-label={copy.placeholder} data-testid="chat-input"
              className="min-h-[44px] w-full resize-none rounded-[16px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] px-3.5 py-[11px] text-[14.5px] leading-[1.45] text-[var(--shapeiro-ink)] outline-none transition-[border-color] placeholder:text-[var(--shapeiro-ink-muted)] focus:border-[var(--shapeiro-border-strong)]" />
            <p className="hidden px-1 text-[11.5px] text-[var(--shapeiro-ink-muted)] sm:block">
              {over > 0 ? <span className="text-[var(--shapeiro-tint-rose-ink)]">{fillTemplate(copy.tooLong, { count: over })}</span> : copy.hint}
            </p>
          </div>
          <Button type="submit" variant="primary" loading={sending} disabled={!trimmed || over > 0} aria-label={copy.send}
            leftIcon={<SendIcon size={15} />} className="h-11 sm:mb-[22px]" data-testid="chat-send">
            <span className="hidden sm:inline">{copy.send}</span>
          </Button>
        </form>
      </BandCard>

      <ConfirmDialog open={removing !== null} title={copy.removeTitle} description={copy.removeDescription}
        confirmLabel={copy.removeConfirm} tone="danger" loading={removePending}
        onConfirm={() => void confirmRemove()} onCancel={() => setRemoving(null)} />
    </>
  );
}
