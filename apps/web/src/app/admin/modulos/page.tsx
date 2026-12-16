import type { Metadata } from 'next';
import { ModulesView } from '../../../components/modules-view';
import { ptBR } from '../../../i18n';

export const metadata: Metadata = {
  title: `${ptBR.admin.nav.modules} — ${ptBR.brand.name}`,
};

export default function Page() {
  return <ModulesView />;
}
