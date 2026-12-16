import { MemberWorkoutView } from '../../../../components/member-app/member-workout-view';

export default async function Page({ searchParams }: { searchParams: Promise<{ dia?: string }> }) {
  const { dia } = await searchParams;
  return <MemberWorkoutView initialDayId={typeof dia === 'string' ? dia : null} />;
}
