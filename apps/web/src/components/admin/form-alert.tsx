import { AlertCircleIcon } from '@shapeiro/ui';

/** Alerta de erro de formulário/ação com a mensagem real da API ou da validação. */
export function FormAlert({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="shapeiro-anim-rise flex items-start gap-2.5 rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-accent-bg)] p-3.5 text-[13px] text-[var(--shapeiro-accent)]"
    >
      <AlertCircleIcon size={16} className="mt-0.5 shrink-0" />
      <span>{message}</span>
    </div>
  );
}
