import type { Metadata } from 'next';
import { ContractModelView } from '../../../../components/documents/contract-model-view';
import { ptBR } from '../../../../i18n';

export const metadata: Metadata = { title: ptBR.documents.contract.tab };

export default function Page() {
  return <ContractModelView />;
}
