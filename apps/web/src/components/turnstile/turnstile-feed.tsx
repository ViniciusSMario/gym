'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { RELEASE_REASONS, type AccessDevice, type ReleaseReason, type TurnstileEvent } from '@shapeiro/contracts';
import { Button, DoorIcon, Drawer, Input, Select, StatusPill, type StatusTone } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { turnstileApi } from '../../lib/api-crm';
import { fillTemplate } from '../../lib/i18n-format';
import { FormAlert } from '../admin/form-alert';
import { Empty, Panel, PanelHead, timeIn } from '../home/home-parts';
import { Avatar } from '../member/parts';
import { deviceState } from './turnstiles-view';
import { useTurnstileCommand } from './use-command';

const copy = ptBR.turnstile;
const f = copy.feed;

function outcome(e: TurnstileEvent): { text: string; tone: StatusTone } {
  if (!e.allowed) return { text: f.denied, tone: 'urgent' };
  if (e.passed === false) return { text: f.gaveUp, tone: 'neutral' };
  if (e.accessStatus === 'GRACE') return { text: f.attention, tone: 'warning' };
  return { text: e.passed ? f.entered : f.allowed, tone: 'positive' };
}

/** Quem está passando agora, com o motivo de quem foi barrado. Atualiza a cada 2 s. */
export function TurnstileFeed({ devices, tz, onSelect, onNew }: {
  devices: AccessDevice[]; tz: string; onSelect: (member: { id: string; fullName: string; socialName: null }) => void; onNew: () => void;
}) {
  const [events, setEvents] = useState<TurnstileEvent[] | null>(null);
  const [releasing, setReleasing] = useState(false);

  useEffect(() => {
    let last = ''; let stopped = false;
    const controller = new AbortController();
    const load = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const items = await turnstileApi.events(12, controller.signal);
        if (stopped) return;
        const top = items[0] ? `${items[0].id}${items[0].passed}` : '';
        // Na primeira carga também conta quem passou agora há pouco: o total da tela pode ter saído antes
        if (top !== last && (last || (items[0] && Date.now() - new Date(items[0].at).getTime() < 20_000))) onNew();
        last = top; setEvents(items);
      } catch { /* a próxima volta tenta de novo */ }
    };
    void load();
    const timer = window.setInterval(() => void load(), 2_000);
    return () => { stopped = true; controller.abort(); window.clearInterval(timer); };
  }, [onNew]);

  // A gaveta fica fora do painel: ele isola a própria camada e ela abriria por baixo do resto
  return (
    <>
    <Panel testId="turnstile-feed">
      <PanelHead icon={<DoorIcon size={16} />} title={f.title}
        hint={devices.map((d) => `${d.name}: ${deviceState(d).text.toLowerCase()}`).join(' · ')}
        action={<Button size="sm" variant="secondary" onClick={() => setReleasing(true)} data-testid="turnstile-release-open">{copy.release.open}</Button>} />
      {events && events.length === 0 && <Empty text={f.empty} />}
      {events && events.length > 0 && (
        <ul className="flex flex-col">
          {events.map((e) => {
            const o = outcome(e);
            const name = e.name ?? f.unknown;
            const detail = [timeIn(e.at, tz), e.method === 'OTHER' ? null : f.method[e.method], e.offline ? f.offline : null, e.allowed ? null : e.reason].filter(Boolean).join(' · ');
            return (
              <li key={e.id} data-testid="turnstile-event" data-allowed={e.allowed} className="shapeiro-anim-rise flex items-center gap-3 border-b border-[var(--shapeiro-border)] py-2.5 last:border-0">
                <Avatar name={name} size={36} />
                <div className="min-w-0 flex-1">
                  {e.memberId ? (
                    <button type="button" onClick={() => onSelect({ id: e.memberId!, fullName: name, socialName: null })}
                      className="block max-w-full truncate text-left text-[14.5px] font-medium text-[var(--shapeiro-ink)] hover:underline">{name}</button>
                  ) : <p className="truncate text-[14.5px] font-medium text-[var(--shapeiro-ink)]">{name}</p>}
                  <p className="text-[12.5px] text-[var(--shapeiro-ink-muted)]">{detail}</p>
                </div>
                <StatusPill tone={o.tone} showDot={false}>{o.text}</StatusPill>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
    {releasing && <ReleaseDrawer devices={devices} onClose={() => setReleasing(false)} />}
    </>
  );
}

function ReleaseDrawer({ devices, onClose }: { devices: AccessDevice[]; onClose: () => void }) {
  const r = copy.release;
  const usable = devices.filter((d) => d.enabled);
  const [deviceId, setDeviceId] = useState((usable.find((d) => d.bridgeOnline) ?? usable[0])?.id ?? '');
  const [reason, setReason] = useState<ReleaseReason>('VISITOR');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const { command, waiting, error, run } = useTurnstileCommand();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(() => turnstileApi.release(deviceId, { reason, name, ...(reason === 'VISITOR' && phone.trim() ? { phone } : {}) }));
  };
  const done = command?.status === 'DONE';
  const problem = error ?? (command?.status === 'FAILED' ? fillTemplate(r.failed, { error: command.error ?? '' }) : command?.status === 'EXPIRED' ? r.expired : null);
  return (
    <Drawer open title={r.title} closeLabel={ptBR.common.close} onClose={onClose} footer={
      <>
        <Button variant="secondary" onClick={onClose}>{done ? ptBR.common.close : ptBR.common.cancel}</Button>
        {!done && <Button type="submit" form="release-form" variant="accent" loading={waiting} disabled={name.trim().length < 2 || !deviceId} data-testid="turnstile-release">{waiting ? r.waiting : r.submit}</Button>}
      </>
    }>
      <form id="release-form" className="flex flex-col gap-4" onSubmit={submit}>
        {problem && <FormAlert message={problem} />}
        {done && <p role="status" data-testid="turnstile-released" className="shapeiro-anim-pop rounded-[16px] bg-[var(--shapeiro-positive-bg)] p-4 text-[16px] font-semibold text-[var(--shapeiro-positive)]">{r.done}</p>}
        <Select label={r.reason} value={reason} onChange={(e) => setReason(e.target.value as ReleaseReason)}>
          {RELEASE_REASONS.map((x) => <option key={x} value={x}>{r.reasons[x]}</option>)}
        </Select>
        <Input label={r.name} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} data-testid="turnstile-release-name" />
        {reason === 'VISITOR' && <Input label={r.phone} hint={r.phoneHint} type="tel" value={phone} maxLength={20} onChange={(e) => setPhone(e.target.value)} />}
        {usable.length > 1 && (
          <Select label={r.device} value={deviceId} onChange={(e) => setDeviceId(e.target.value)}>
            {usable.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        )}
      </form>
    </Drawer>
  );
}

/** Depois do check-in no balcão: diz se a catraca abriu. */
export function DeskTurnstileNote({ turnstile }: { turnstile: { name: string; released: boolean } }) {
  return <p className="text-[14px] text-[var(--shapeiro-focus-ink)]" data-testid="checkin-turnstile">{fillTemplate(turnstile.released ? copy.desk.released : copy.desk.failed, { name: turnstile.name })}</p>;
}

