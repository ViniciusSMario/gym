import { MemberActivateView } from '../../../components/member-app/member-auth-views';

export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return <MemberActivateView token={typeof token === 'string' ? token : ''} />;
}
