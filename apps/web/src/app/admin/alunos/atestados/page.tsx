import type { Metadata } from 'next';
import { CertificatesView } from '../../../../components/documents/certificate-review';
import { ptBR } from '../../../../i18n';

export const metadata: Metadata = { title: ptBR.documents.certificate.review.title };

export default function Page() {
  return <CertificatesView />;
}
