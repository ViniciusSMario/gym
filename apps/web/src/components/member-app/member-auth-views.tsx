'use client';

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button, Input } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { memberAuthApi } from '../../lib/member-api';
import { apiErrorFeedback } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { useApiResource } from '../../lib/use-api-resource';
import { FormAlert } from '../admin/form-alert';
import { BrandIcon } from '../brand/brand-image';
import { useBrand } from '../brand/brand-provider';
import { MemberFrame } from './member-shell';
import { useMemberSession } from './member-session';

const copy = ptBR.memberApp;

function AuthCard({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  const brand = useBrand();
  return (
    <MemberFrame>
      <div className="flex min-h-[100dvh] flex-col justify-center gap-6 px-5 py-10">
        <div className="flex flex-col gap-2">
          <BrandIcon className="mb-2 h-16 w-16" />
          <p className="text-[14px] font-medium text-[var(--shapeiro-ink-muted)]" data-testid="member-brand">{brand.name}</p>
          <h1 className="font-display text-[28px] font-semibold leading-tight tracking-[-0.01em] text-[var(--shapeiro-ink)]">{title}</h1>
          {subtitle && <p className="text-[14px] leading-relaxed text-[var(--shapeiro-ink-muted)]">{subtitle}</p>}
        </div>
        {children}
      </div>
    </MemberFrame>
  );
}

export function MemberLoginView() {
  const { status, login } = useMemberSession();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => { if (status === 'ready') router.replace('/app'); }, [status, router]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) { setError(copy.login.required); return; }
    setPending(true); setError(null);
    try {
      await login({ email, password });
    } catch (err) {
      setError(apiErrorFeedback(err).message);
    } finally {
      setPending(false);
    }
  };

  return (
    <AuthCard title={copy.login.title}>
      <form className="flex flex-col gap-4" onSubmit={(e) => void submit(e)} noValidate>
        {error && <FormAlert message={error} />}
        <Input label={copy.login.email} type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} data-testid="member-login-email" />
        <Input label={copy.login.password} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} data-testid="member-login-password" />
        <Button type="submit" variant="accent" className="h-12 w-full text-[15px]" loading={pending} data-testid="member-login-submit">{copy.login.submit}</Button>
      </form>
      <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{copy.login.noAccess}</p>
    </AuthCard>
  );
}

export function MemberActivateView({ token }: { token: string }) {
  const { activate } = useMemberSession();
  const router = useRouter();
  const loader = useCallback((signal?: AbortSignal) => memberAuthApi.invite(token, signal), [token]);
  const info = useApiResource(loader, [token], token.length >= 32);
  const [email, setEmail] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);

  if (token.length < 32 || info.error) {
    return (
      <AuthCard title={copy.activate.invalidTitle} subtitle={copy.activate.invalidText}>
        <Link href="/app/entrar" className="text-[14px] font-medium text-[var(--shapeiro-ink)] underline underline-offset-4">{copy.activate.goLogin}</Link>
      </AuthCard>
    );
  }
  if (!info.data) return <MemberFrame><p className="px-5 py-16 text-center text-[14px] text-[var(--shapeiro-ink-muted)]" role="status">{copy.loading}</p></MemberFrame>;

  const emailValue = email ?? info.data.suggestedEmail ?? '';
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errors: Record<string, string> = {};
    if (password.length < 8) errors.password = copy.activate.short;
    else if (password !== confirm) errors.confirm = copy.activate.mismatch;
    setFieldErrors(errors);
    if (Object.keys(errors).length) return;
    setPending(true); setError(null);
    try {
      await activate({ token, email: emailValue, password });
      router.replace('/app');
    } catch (err) {
      const feedback = apiErrorFeedback(err);
      setError(feedback.message);
      setFieldErrors(feedback.fieldErrors ?? {});
    } finally {
      setPending(false);
    }
  };

  return (
    <AuthCard title={fillTemplate(copy.activate.hello, { name: info.data.firstName })}
      subtitle={fillTemplate(copy.activate.subtitle, { academy: info.data.academyName })}>
      <form className="flex flex-col gap-4" onSubmit={(e) => void submit(e)} noValidate>
        {error && <FormAlert message={error} />}
        <Input label={copy.activate.email} type="email" autoComplete="email" inputMode="email" value={emailValue}
          onChange={(e) => setEmail(e.target.value)} error={fieldErrors.email} data-testid="member-activate-email" />
        <Input label={copy.activate.password} type="password" autoComplete="new-password" hint={copy.activate.passwordHint} value={password}
          onChange={(e) => setPassword(e.target.value)} error={fieldErrors.password} data-testid="member-activate-password" />
        <Input label={copy.activate.confirm} type="password" autoComplete="new-password" value={confirm}
          onChange={(e) => setConfirm(e.target.value)} error={fieldErrors.confirm} data-testid="member-activate-confirm" />
        <Button type="submit" variant="accent" className="h-12 w-full text-[15px]" loading={pending} data-testid="member-activate-submit">{copy.activate.submit}</Button>
      </form>
    </AuthCard>
  );
}
