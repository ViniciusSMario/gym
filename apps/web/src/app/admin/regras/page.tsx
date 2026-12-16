import type { Metadata } from 'next';
import { RulesView } from '../../../components/ops/rules-view';
import { ptBR } from '../../../i18n';

export const metadata: Metadata = {
  title: `${ptBR.admin.nav.rules} — ${ptBR.brand.name}`,
};

export default function Page() {
  return <RulesView />;
}
