'use client';

import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { ChangeOwnPasswordSchema } from '@shapeiro/contracts';
import { Button, Drawer, Input } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { authApi } from '../../lib/api';
import { apiErrorFeedback, zodFieldErrors } from '../../lib/form-errors';
import type { FieldErrors } from '../../lib/form-errors';
import { FormAlert } from './form-alert';

const FORM_ID = 'change-password-form';

/** Minha senha: qualquer pessoa da equipe troca a própria, sem depender do dono. */
export function ChangePasswordDrawer({ open, onClose, onChanged }: { open: boolean; onClose: () => void; onChanged: () => void }) {
  const copy = ptBR.shell.password;
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCurrent(''); setNext(''); setConfirm(''); setErrors({}); setMessage(null);
  }, [open]);

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    setErrors({}); setMessage(null);
    const parsed = ChangeOwnPasswordSchema.safeParse({ currentPassword: current, newPassword: next });
    if (!parsed.success) { setErrors(zodFieldErrors(parsed.error)); return; }
    if (next !== confirm) { setErrors({ confirm: copy.mismatch }); return; }
    setPending(true);
    try {
      await authApi.changePassword(parsed.data);
      onChanged();
    } catch (err) {
      const feedback = apiErrorFeedback(err);
      setMessage(feedback.message);
      setErrors(feedback.fieldErrors);
    } finally {
      setPending(false);
    }
  };

  return (
    <Drawer
      open={open}
      title={copy.title}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={pending}>{ptBR.common.cancel}</Button>
          <Button variant="primary" type="submit" form={FORM_ID} loading={pending} data-testid="password-submit">{copy.save}</Button>
        </div>
      }
    >
      <form id={FORM_ID} onSubmit={(e) => void submit(e)} className="flex flex-col gap-4" noValidate data-testid="password-form">
        {message && <FormAlert message={message} />}
        <Input label={copy.current} name="currentPassword" type="password" autoComplete="current-password" value={current}
          onChange={(e) => setCurrent(e.target.value)} error={errors.currentPassword} autoFocus />
        <Input label={copy.next} name="newPassword" type="password" autoComplete="new-password" value={next}
          onChange={(e) => setNext(e.target.value)} error={errors.newPassword} hint={copy.hint} />
        <Input label={copy.confirm} name="confirmPassword" type="password" autoComplete="new-password" value={confirm}
          onChange={(e) => setConfirm(e.target.value)} error={errors.confirm} />
      </form>
    </Drawer>
  );
}
