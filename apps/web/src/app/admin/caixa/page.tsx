import type { Metadata } from 'next';
import { CashView } from '../../../components/finance/cash-view';
import { ptBR } from '../../../i18n';

export const metadata: Metadata = {
  title: `${ptBR.ops.finance.cash.title} — ${ptBR.brand.name}`,
};

export default function Page() {
  return <CashView />;
}
