import type { Metadata } from 'next';
import { PedagioView } from '../../../components/pedagio/pedagio-view';
import { ptBR } from '../../../i18n';

export const metadata: Metadata = {
  title: `${ptBR.admin.nav.pedagio} — ${ptBR.brand.name}`,
};

export default function Page() {
  return <PedagioView />;
}
