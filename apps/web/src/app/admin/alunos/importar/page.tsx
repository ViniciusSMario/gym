import type { Metadata } from 'next';
import { MemberImportView } from '../../../../components/ops/member-import-view';
import { ptBR } from '../../../../i18n';

export const metadata: Metadata = {
  title: ptBR.ops.memberImport.title,
};

export default function Page() {
  return <MemberImportView />;
}
