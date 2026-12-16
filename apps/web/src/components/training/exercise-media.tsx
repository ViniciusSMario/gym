'use client';

import { useEffect, useRef, useState } from 'react';
import type { Exercise } from '@shapeiro/contracts';
import { DumbbellIcon } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { exerciseMediaSrc } from '../../lib/api-exercises';

const copy = ptBR.ops.exercises;

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(query.matches);
    const onChange = () => setReduced(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

/** Só toca o vídeo quando o cartão aparece na tela (a grade tem dezenas deles). */
function useInView<T extends Element>(): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof IntersectionObserver === 'undefined') { setInView(true); return; }
    const observer = new IntersectionObserver(([entry]) => setInView(Boolean(entry?.isIntersecting)), { rootMargin: '120px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, inView];
}

/**
 * Animação do exercício, no papel do GIF: vídeo curto em loop (sem som) quando existe;
 * senão as duas fotos (início e fim do movimento) alternando; senão a foto única.
 */
export function ExerciseAnimation({ exercise, variant }: { exercise: Exercise; variant: 'card' | 'detail' }) {
  const reduced = usePrefersReducedMotion();
  const [ref, inView] = useInView<HTMLDivElement>();
  const videoRef = useRef<HTMLVideoElement>(null);
  const video = exercise.media.find((m) => m.kind === 'VIDEO');
  const images = exercise.media.filter((m) => m.kind === 'IMAGE');
  const playVideo = Boolean(video) && (variant === 'detail' || images.length === 0);

  useEffect(() => {
    const element = videoRef.current;
    if (!element) return;
    if (inView && !reduced) void element.play().catch(() => undefined);
    else element.pause();
  }, [inView, reduced, playVideo]);

  const frame = 'absolute inset-0 h-full w-full object-contain';
  return (
    <div
      ref={ref}
      className={`relative overflow-hidden bg-white ${variant === 'card' ? 'aspect-[4/3] rounded-[var(--shapeiro-radius-control)]' : 'aspect-video rounded-[var(--shapeiro-radius-card)] border border-[var(--shapeiro-border)]'}`}
      data-testid="exercise-animation"
    >
      {playVideo && video ? (
        <video
          ref={videoRef}
          src={exerciseMediaSrc(video.url)}
          poster={images[0] ? exerciseMediaSrc(images[0].url) : undefined}
          className={frame}
          muted
          loop
          playsInline
          preload={variant === 'detail' ? 'auto' : 'metadata'}
          controls={variant === 'detail' && reduced}
          aria-label={exercise.name}
        />
      ) : images.length > 0 ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- mídia vem do catálogo estático ou de URL assinada da API */}
          <img src={exerciseMediaSrc(images[0]!.url)} alt={exercise.name} className={frame} loading="lazy" decoding="async" />
          {images[1] && !reduced && inView && (
            // eslint-disable-next-line @next/next/no-img-element -- segunda posição do movimento
            <img src={exerciseMediaSrc(images[1].url)} alt="" aria-hidden="true" className={`${frame} shapeiro-anim-frames`} loading="lazy" decoding="async" />
          )}
        </>
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-[var(--shapeiro-hover)] text-[12px] text-[var(--shapeiro-ink-muted)]">
          <DumbbellIcon size={22} />
          {copy.noMedia}
        </div>
      )}
    </div>
  );
}
