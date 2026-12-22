import type { Metadata } from 'next';
import { PlansView } from '../../../components/ops/plans-view';
import { ptBR } from '../../../i18n';

export const metadata: Metadata = {
  title: ptBR.admin.nav.plans,
};

export default function Page() {
  return <PlansView />;
}
