import type { Metadata } from 'next';
import { WodTvView } from '../../../../../components/crossfit/wod-tv-view';
import { ptBR } from '../../../../../i18n';

export const metadata: Metadata = {
  title: `${ptBR.ops.crossfit.detail.tv} — ${ptBR.brand.name}`,
};

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <WodTvView wodId={id} />;
}
