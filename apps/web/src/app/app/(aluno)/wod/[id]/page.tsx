import { MemberWodDetailView } from '../../../../../components/member-app/member-wod-views';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <MemberWodDetailView wodId={id} />;
}
