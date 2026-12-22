import { MemberWorkoutView } from '../../../../components/member-app/member-workout-view';

export default async function Page({ searchParams }: { searchParams: Promise<{ dia?: string; iniciar?: string }> }) {
  const { dia, iniciar } = await searchParams;
  return <MemberWorkoutView initialDayId={typeof dia === 'string' ? dia : null} starting={iniciar === '1'} />;
}
