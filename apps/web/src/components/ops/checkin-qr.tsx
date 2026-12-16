'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@shapeiro/ui';
import { ptBR } from '../../i18n';

const copy = ptBR.ops.checkin;

interface DetectedBarcode { rawValue: string }
interface BarcodeDetectorLike { detect(source: CanvasImageSource): Promise<DetectedBarcode[]> }
type BarcodeDetectorCtor = new (options: { formats: string[] }) => BarcodeDetectorLike;

function detectorCtor(): BarcodeDetectorCtor | null {
  if (typeof window === 'undefined') return null;
  return (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector ?? null;
}

/**
 * Leitura do QR do app na recepção: leitor de QR (age como teclado e termina com Enter), código
 * colado ou, onde o navegador tem BarcodeDetector, a câmera do computador/tablet.
 */
export function CheckinQr({ onCode, pending }: { onCode: (code: string) => void; pending: boolean }) {
  const [value, setValue] = useState('');
  const [camera, setCamera] = useState(false);
  const [supported, setSupported] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;

  useEffect(() => { setSupported(Boolean(detectorCtor()) && Boolean(navigator.mediaDevices?.getUserMedia)); }, []);

  useEffect(() => {
    if (!camera) return;
    const Ctor = detectorCtor();
    if (!Ctor) return;
    const detector = new Ctor({ formats: ['qr_code'] });
    let stream: MediaStream | null = null;
    let timer: number | undefined;
    let stopped = false;
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        if (stopped || !videoRef.current) return;
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        const tick = async () => {
          if (stopped || !videoRef.current) return;
          const found = await detector.detect(videoRef.current).catch(() => []);
          const code = found.find((b) => b.rawValue.startsWith('PFC1.'))?.rawValue;
          if (code) { setCamera(false); onCodeRef.current(code); return; }
          timer = window.setTimeout(() => void tick(), 300);
        };
        void tick();
      } catch {
        setCamera(false);
      }
    })();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [camera]);

  const submit = () => {
    const code = value.trim();
    if (code.length < 10) return;
    setValue('');
    onCode(code);
  };

  return (
    <div className="flex flex-col gap-2 border-b border-[var(--shapeiro-border)] pb-3">
      <label className="text-[13px] font-medium text-[var(--shapeiro-ink)]" htmlFor="checkin-qr">{copy.qrLabel}</label>
      <div className="flex gap-2">
        <input id="checkin-qr" value={value} onChange={(e) => setValue(e.target.value)} placeholder={copy.qrPlaceholder}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }} data-testid="checkin-qr-input" autoComplete="off"
          className="h-10 min-w-0 flex-1 rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] px-3 font-mono text-[13px] text-[var(--shapeiro-ink)] outline-none placeholder:font-sans placeholder:text-[var(--shapeiro-ink-muted)]" />
        <Button variant="secondary" size="sm" loading={pending} onClick={submit} data-testid="checkin-qr-submit">{copy.qrSubmit}</Button>
      </div>
      {supported && (
        <div><Button variant="ghost" size="sm" onClick={() => setCamera((v) => !v)}>{camera ? copy.qrStop : copy.qrCamera}</Button></div>
      )}
      {camera && <video ref={videoRef} muted playsInline className="aspect-video w-full rounded-[var(--shapeiro-radius-control)] bg-black object-cover" />}
      <p className="text-[12px] text-[var(--shapeiro-ink-muted)]">{copy.qrHint}</p>
    </div>
  );
}
