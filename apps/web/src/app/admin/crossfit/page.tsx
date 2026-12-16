import type { Metadata } from 'next';
import { CrossfitView } from '../../../components/crossfit/crossfit-view';
import { ptBR } from '../../../i18n';

export const metadata: Metadata = {
  title: `${ptBR.ops.crossfit.title} — ${ptBR.brand.name}`,
};

export default async function Page({ searchParams }: { searchParams: Promise<{ dia?: string }> }) {
  const { dia } = await searchParams;
  return <CrossfitView initialDay={dia && /^\d{4}-\d{2}-\d{2}$/.test(dia) ? dia : null} />;
}
