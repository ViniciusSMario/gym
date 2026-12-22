import type { Metadata } from 'next';
import { WodDetailView } from '../../../../components/crossfit/wod-detail-view';

export const metadata: Metadata = {
  title: 'WOD',
};

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ criado?: string }> }) {
  const [{ id }, { criado }] = await Promise.all([params, searchParams]);
  return <WodDetailView wodId={id} created={criado === '1'} />;
}
