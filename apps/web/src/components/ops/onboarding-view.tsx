'use client';

import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { OnboardingRequestSchema } from '@shapeiro/contracts';
import { ArrowRightIcon, Button, InnerCard, Input } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { onboardingApi } from '../../lib/api-ops';
import { slugify } from '../../lib/format';
import { apiErrorFeedback, type FieldErrors } from '../../lib/form-errors';
import { FormAlert } from '../admin/form-alert';
import { useSession } from '../session-provider';
import { ThemeSwitch } from '../theme-switch';
import { ShapeiroMark } from '../brand/shapeiro-mark';
import { ShapeiroMascot } from '../brand/shapeiro-mascot';
import { AuthScene } from '../auth/auth-scene';
import { EyeIcon, EyeOffIcon } from '../auth/eye-icons';

const copy = ptBR.ops.onboarding;

function browserTimezone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

export function OnboardingView() {
  const router = useRouter();
  const { login } = useSession();
  const [checking, setChecking] = useState(true);
  const [orgName, setOrgName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  // Primeiro acesso só existe enquanto não há nenhuma academia; depois disso, vale o login.
  useEffect(() => {
    const controller = new AbortController();
    onboardingApi
      .status(controller.signal)
      .then((status) => {
        if (!status.required) router.replace('/login');
        else setChecking(false);
      })
      .catch(() => setChecking(false));
    return () => controller.abort();
  }, [router]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMessage(null);
    setErrors({});
    const timezone = browserTimezone();
    const parsed = OnboardingRequestSchema.safeParse({
      organization: { name: orgName.trim(), slug: slugify(orgName), ...(timezone ? { timezone } : {}) },
      owner: { fullName: ownerName.trim(), email: email.trim().toLowerCase(), password },
    });
    if (!parsed.success) {
      const next: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path.join('.');
        if (!next[key]) next[key] = ptBR.validation.invalid;
      }
      setErrors(next);
      setMessage(ptBR.errors.validationFailed);
      return;
    }

    setPending(true);
    try {
      await onboardingApi.create(parsed.data);
      await login({ email: parsed.data.owner.email, password, organizationSlug: parsed.data.organization.slug });
      router.replace('/admin/regras');
    } catch (err) {
      const feedback = apiErrorFeedback(err);
      setMessage(feedback.message);
      setErrors(feedback.fieldErrors);
    } finally {
      setPending(false);
    }
  };

  const fieldError = (...keys: string[]) => keys.map((k) => errors[k]).find(Boolean);

  return (
    <div className="relative isolate flex min-h-screen flex-col text-white">
      <AuthScene />
      <header className="relative z-10 px-4 py-4 sm:px-8">
        <div className="mx-auto flex max-w-[1120px] items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-3">
            <ShapeiroMark className="h-9 w-9 shrink-0 text-[var(--shapeiro-accent)]" />
            <p className="font-display text-[17px] font-bold leading-none tracking-[-0.01em] text-white">{ptBR.brand.name}</p>
          </Link>
          <ThemeSwitch />
        </div>
      </header>

      <main className="relative z-10 mx-auto flex w-full max-w-[1120px] flex-1 items-center px-4 py-6 sm:px-8">
        <div className="w-full">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.05fr_1.15fr]">
            <div className="relative isolate hidden min-h-[460px] overflow-hidden rounded-[var(--shapeiro-radius-card)] lg:flex">
              <img src="/auth/onboarding.jpg" alt="" aria-hidden="true" className="absolute inset-0 h-full w-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/55 to-black/25" />
              <div className="absolute inset-0 bg-gradient-to-br from-[color-mix(in_srgb,var(--shapeiro-brand-primary)_35%,transparent)] via-transparent to-transparent" />
              <div className="relative flex w-full flex-col justify-between gap-10 p-9 text-white">
                <span className="inline-flex w-fit items-center rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-white backdrop-blur-sm">
                  {copy.eyebrow}
                </span>
                <div>
                  <ShapeiroMascot className="mb-5 h-16 w-16" state={pending ? 'working' : message ? 'blocked' : 'idle'} mood="happy" />
                  <h2 className="font-display text-[34px] font-semibold leading-[1.05] tracking-[-0.015em]">{copy.panelTitle}</h2>
                  <p className="mt-3 max-w-[34ch] text-[14px] leading-relaxed text-white/85">{copy.panelText}</p>
                </div>
              </div>
            </div>

          <InnerCard className="flex flex-col gap-6 p-6 shadow-[0_28px_80px_-28px_rgba(0,0,0,0.7)] sm:p-8">
            <div>
              <h1 className="font-display text-[29px] font-semibold leading-tight tracking-[-0.01em] text-[var(--shapeiro-ink)]">{copy.title}</h1>
              <p className="mt-1.5 text-[14px] text-[var(--shapeiro-ink-muted)]">{copy.subtitle}</p>
            </div>
            {checking ? null : (
              <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-5" noValidate>
                {message && <FormAlert message={message} />}
                <fieldset className="flex flex-col gap-4">
                  <legend className="mb-3 text-[13px] font-semibold text-[var(--shapeiro-ink-soft)]">{copy.organization}</legend>
                  <Input label={copy.organizationName} value={orgName} onChange={(e) => setOrgName(e.target.value)}
                    error={fieldError('organization.name', 'organization.slug')} autoFocus data-testid="onboarding-org" />
                </fieldset>
                <fieldset className="flex flex-col gap-4">
                  <legend className="mb-3 text-[13px] font-semibold text-[var(--shapeiro-ink-soft)]">{copy.owner}</legend>
                  <Input label={copy.ownerName} autoComplete="name" value={ownerName} onChange={(e) => setOwnerName(e.target.value)}
                    error={fieldError('owner.fullName')} data-testid="onboarding-owner" />
                  <Input type="email" label={copy.ownerEmail} autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)}
                    error={fieldError('owner.email')} data-testid="onboarding-email" />
                  <Input type={showPassword ? 'text' : 'password'} label={copy.ownerPassword} autoComplete="new-password" value={password}
                    onChange={(e) => setPassword(e.target.value)} error={fieldError('owner.password')} data-testid="onboarding-password"
                    trailing={
                      <button type="button" onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? ptBR.login.hidePassword : ptBR.login.showPassword} aria-pressed={showPassword}
                        className="grid h-8 w-8 place-items-center rounded-full text-[var(--shapeiro-ink-muted)] transition-colors hover:bg-[var(--shapeiro-field)] hover:text-[var(--shapeiro-ink)]">
                        {showPassword ? <EyeOffIcon /> : <EyeIcon />}
                      </button>
                    } />
                </fieldset>
                <Button type="submit" variant="primary" loading={pending} rightIcon={<ArrowRightIcon size={15} />} className="w-full" data-testid="onboarding-submit">
                  {pending ? copy.submitting : copy.submit}
                </Button>
              </form>
            )}
          </InnerCard>
          </div>
        </div>
      </main>
    </div>
  );
}
