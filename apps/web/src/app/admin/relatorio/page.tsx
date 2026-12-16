import type { Metadata } from 'next';
import { ReportView } from '../../../components/finance/report-view';
import { ptBR } from '../../../i18n';

export const metadata: Metadata = {
  title: `${ptBR.ops.finance.report.title} — ${ptBR.brand.name}`,
};

export default function Page() {
  return <ReportView />;
}
