'use client';

import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { LoginRequestSchema } from '@shapeiro/contracts';
import {
  AlertCircleIcon,
  ArrowRightIcon,
  Button,
  CheckIcon,
  InnerCard,
  Input,
  LockIcon,
} from '@shapeiro/ui';
import { ptBR } from '../i18n';
import { API_BASE_URL, ShapeiroApiError } from '../lib/api-client';
import { onboardingApi } from '../lib/api-ops';
import { useSession } from './session-provider';
import { ThemeSwitch } from './theme-switch';
import { ShapeiroMark } from './brand/shapeiro-mark';
import { AuthScene } from './auth/auth-scene';
import { EyeIcon, EyeOffIcon } from './auth/eye-icons';
import { markWelcome } from '../lib/motion';

export function LoginView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login } = useSession();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Sem nenhuma academia cadastrada, o login não tem como funcionar: vai para o primeiro acesso.
  useEffect(() => {
    const controller = new AbortController();
    onboardingApi
      .status(controller.signal)
      .then((status) => {
        if (status.required) router.replace('/primeiro-acesso');
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [router]);

  const nextPath = searchParams.get('next');
  const safeRedirect =
    nextPath && nextPath.startsWith('/') && !nextPath.startsWith('//')
      ? nextPath
      : '/admin';

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage(null);
    setErrorCode(null);
    setFieldErrors({});

    const candidate = {
      email: email.trim().toLowerCase(),
      password,
    };

    const parsed = LoginRequestSchema.safeParse(candidate);
    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path.join('.') || 'form';
        if (!nextErrors[key]) {
          nextErrors[key] = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      setErrorMessage(ptBR.errors.validationFailed);
      return;
    }

    setSubmitting(true);
    try {
      await login(parsed.data);
      markWelcome();
      router.replace(safeRedirect);
    } catch (err) {
      if (err instanceof ShapeiroApiError) {
        setErrorCode(err.code);
        const noActiveUnit = err.details.some((detail) => detail.code === 'no_active_unit');
        if (noActiveUnit) {
          setErrorCode(null);
          setErrorMessage(ptBR.ops.noActiveUnit);
          return;
        }
        if (err.isNetworkError) {
          setErrorMessage(ptBR.errors.offlineDescription);
        } else if (err.statusCode === 401 || err.code === 'INVALID_CREDENTIALS') {
          setErrorMessage(err.message || ptBR.errors.invalidCredentials);
        } else if (err.statusCode === 429) {
          setErrorMessage(ptBR.errors.rateLimited);
        } else {
          setErrorMessage(err.message);
        }

        if (err.details.length > 0) {
          const nextErrors: Record<string, string> = {};
          for (const detail of err.details) {
            nextErrors[detail.field] = detail.message;
          }
          setFieldErrors(nextErrors);
        }
      } else {
        setErrorMessage(ptBR.errors.genericDescription);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative isolate flex min-h-screen flex-col text-white">
      <AuthScene />
      <header className="relative z-10 px-4 py-4 sm:px-8">
        <div className="mx-auto flex max-w-[1120px] items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-3">
            <ShapeiroMark className="h-9 w-9 shrink-0 text-[var(--shapeiro-accent)]" />
            <div>
              <p className="font-display text-[17px] font-bold leading-none tracking-[-0.01em] text-white">
                {ptBR.brand.name}
              </p>
              <p className="mt-0.5 text-[12px] text-white/55">
                {ptBR.brand.portalAdmin}
              </p>
            </div>
          </Link>

          <div className="flex items-center gap-3">
            <ThemeSwitch />
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto flex w-full max-w-[1120px] flex-1 items-center px-4 py-6 sm:px-8">
        <div className="w-full">
          <div className="shapeiro-stagger grid grid-cols-1 gap-4 lg:grid-cols-[1.05fr_1.15fr]">
            <div className="relative isolate flex min-h-[460px] overflow-hidden rounded-[var(--shapeiro-radius-card)]">
              <img
                src="/auth/login.jpg"
                alt=""
                aria-hidden="true"
                className="absolute inset-0 h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/55 to-black/25" />
              <div className="absolute inset-0 bg-gradient-to-br from-[var(--shapeiro-accent)]/35 via-transparent to-transparent" />
              <div className="relative flex w-full flex-col justify-between gap-10 p-7 text-white sm:p-9">
                <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-white backdrop-blur-sm">
                  <LockIcon size={12} /> {ptBR.login.eyebrow}
                </span>
                <div>
                  <h2 className="font-display text-[32px] font-semibold leading-[1.05] tracking-[-0.015em] sm:text-[38px]">
                    {ptBR.login.focusTitle}
                  </h2>
                  <ul className="mt-6 flex flex-col gap-3 text-[13.5px] text-white/85">
                    {[
                      ptBR.login.focusPoint1,
                      ptBR.login.focusPoint2,
                      ptBR.login.focusPoint3,
                    ].map((point) => (
                      <li key={point} className="flex items-start gap-2.5">
                        <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-white/20 text-white backdrop-blur-sm">
                          <CheckIcon size={12} />
                        </span>
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>

            <InnerCard className="flex flex-col justify-between gap-6 p-6 shadow-[0_28px_80px_-28px_rgba(0,0,0,0.7)] sm:p-8">
              <div>
                <h1 className="font-display text-[29px] font-semibold leading-tight tracking-[-0.01em] text-[var(--shapeiro-ink)]">
                  {ptBR.login.title}
                </h1>
                <p className="mt-1.5 text-[14px] text-[var(--shapeiro-ink-muted)]">
                  {ptBR.login.subtitle}
                </p>
              </div>

              <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
                {errorMessage && (
                  <div
                    role="alert"
                    data-testid="login-error"
                    className="flex items-start gap-2.5 rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-accent-bg)] p-3.5 text-[13px] text-[var(--shapeiro-accent)]"
                  >
                    <AlertCircleIcon size={16} className="mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <p className="font-medium">{errorMessage}</p>
                      {errorCode && (
                        <p className="mt-0.5 text-[12px] opacity-80">
                          Código: {errorCode}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                <Input
                  type="email"
                  name="email"
                  autoComplete="email"
                  label={ptBR.login.emailLabel}
                  placeholder={ptBR.login.emailPlaceholder}
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  error={fieldErrors.email}
                  required
                />

                <Input
                  type={showPassword ? 'text' : 'password'}
                  name="password"
                  autoComplete="current-password"
                  label={ptBR.login.passwordLabel}
                  placeholder={ptBR.login.passwordPlaceholder}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  error={fieldErrors.password}
                  required
                  trailing={
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? ptBR.login.hidePassword : ptBR.login.showPassword}
                      aria-pressed={showPassword}
                      className="grid h-8 w-8 place-items-center rounded-full text-[var(--shapeiro-ink-muted)] transition-colors hover:bg-[var(--shapeiro-field)] hover:text-[var(--shapeiro-ink)]"
                      data-testid="toggle-password"
                    >
                      {showPassword ? <EyeOffIcon /> : <EyeIcon />}
                    </button>
                  }
                />

                <Button
                  type="submit"
                  variant="primary"
                  loading={submitting}
                  rightIcon={<ArrowRightIcon size={15} />}
                  className="mt-2 w-full"
                  data-testid="login-submit"
                >
                  {submitting ? ptBR.login.submitting : ptBR.login.submit}
                </Button>
              </form>
            </InnerCard>
          </div>
        </div>
      </main>

      <footer className="relative z-10 px-4 pb-6 text-center text-[11px] text-white/40 sm:px-8">
        API em{' '}
        <code className="rounded bg-white/10 px-1.5 py-0.5 text-white/55">{API_BASE_URL}</code>
      </footer>
    </div>
  );
}
