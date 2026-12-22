'use client';

import { useEffect, useRef } from 'react';
import { PRODUCT_NAME } from '@shapeiro/contracts';
import type { AvatarMood, AvatarState } from 'open-bot-avatar';
import type { MountedAvatar } from 'open-bot-avatar/dom';
import { PRODUCT_AVATAR } from './product-avatar';
import { ProductMark } from './product-mark';

type Props = {
  state?: AvatarState;
  mood?: AvatarMood;
  className?: string;
  /** Segue o mouse/dedo. */
  followPointer?: boolean;
};

/** Cor de destaque do tema atual (o canvas não entende var(--...)). */
function accentColor(): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue('--shapeiro-accent').trim();
  return value || '#d95838';
}

/**
 * Mascote vivo do produto (Open Bot Avatar): pisca, olha para o ponteiro e muda de estado.
 * Antes de montar (e sem JavaScript) mostra o logo plano. Respeita "reduzir movimento" do sistema.
 */
export function ProductMascot({ state = 'idle', mood = 'neutral', className, followPointer = true }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const avatar = useRef<MountedAvatar | null>(null);

  useEffect(() => {
    let cancelled = false;
    let observer: MutationObserver | null = null;
    void import('open-bot-avatar/dom').then(({ mountAvatar }) => {
      if (cancelled || !host.current) return;
      host.current.replaceChildren();
      avatar.current = mountAvatar(host.current, {
        definition: PRODUCT_AVATAR, color: accentColor(), followPointer, state, mood, label: PRODUCT_NAME,
      });
      // Troca de tema claro/escuro muda a cor de destaque.
      observer = new MutationObserver(() => avatar.current?.update({ color: accentColor() }));
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] });
    });
    return () => {
      cancelled = true;
      observer?.disconnect();
      avatar.current?.destroy();
      avatar.current = null;
    };
    // Monta uma vez; estado e humor mudam pelo efeito abaixo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    avatar.current?.update({ state, mood, followPointer });
  }, [state, mood, followPointer]);

  return (
    <div ref={host} className={className} data-testid="brand-mascot">
      <ProductMark className="h-full w-full text-[var(--shapeiro-accent)]" />
    </div>
  );
}
