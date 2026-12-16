import { Suspense } from 'react';
import type { Metadata } from 'next';
import { LoginView } from '../../components/login-form';
import { ptBR } from '../../i18n';

export const metadata: Metadata = {
  title: `${ptBR.login.title} — ${ptBR.brand.name}`,
};

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[var(--shapeiro-paper)]" />}>
      <LoginView />
    </Suspense>
  );
}
