import type { Metadata } from 'next';
import { CheckinView } from '../../../components/ops/checkin-view';
import { ptBR } from '../../../i18n';

export const metadata: Metadata = {
  title: `${ptBR.admin.nav.checkin} — ${ptBR.brand.name}`,
};

export default function Page() {
  return <CheckinView />;
}
