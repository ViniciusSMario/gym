import { Suspense } from 'react';
import type { Metadata } from 'next';
import { AdminLoadingState } from '../../../../components/admin/page-states';
import { TurnstilesView } from '../../../../components/turnstile/turnstiles-view';
import { ptBR } from '../../../../i18n';

export const metadata: Metadata = {
  title: `${ptBR.turnstile.title} — ${ptBR.brand.name}`,
};

export default function Page() {
  return (
    <Suspense fallback={<AdminLoadingState />}>
      <TurnstilesView />
    </Suspense>
  );
}
