import { Suspense } from 'react';
import type { Metadata } from 'next';
import { ChargesView } from '../../../components/finance/charges-view';
import { ptBR } from '../../../i18n';

export const metadata: Metadata = {
  title: `${ptBR.ops.finance.charges.title} — ${ptBR.brand.name}`,
};

export default function Page() {
  return (
    <Suspense>
      <ChargesView />
    </Suspense>
  );
}
