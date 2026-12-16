'use client';

import type { MemberDetail } from '@shapeiro/contracts';
import { MemberWodCard } from '../crossfit/member-wod-card';
import { Panel } from '../home/home-parts';
import { FrequencyPanel, LoadsPanel, RecordsPanel } from '../progress/member-progress-view';
import { MemberWorkoutCard } from '../training/member-workout-card';
import { ptBR } from '../../i18n';
import type { MemberProfileData } from './use-member-profile';

/** Aba Treino: a ficha e os treinos feitos, a frequência, recordes e carga, e o CrossFit. */
export function TrainingTab({ detail, data, name, onNotice }: { detail: MemberDetail; data: MemberProfileData; name: string; onNotice: (message: string) => void }) {
  const progress = data.progress.data;
  // Quem só faz CrossFit (ou outra aula): o CrossFit vem primeiro; recordes e carga só aparecem se houver registro
  const classesFirst = !data.needsWorkout;
  const showLifts = Boolean(progress && (data.needsWorkout || progress.records.length > 0 || progress.loads.length > 0));
  return (
    <div className="flex flex-col gap-4">
      {classesFirst && <MemberWodCard memberId={detail.member.id} />}
      {data.workoutsOn && <MemberWorkoutCard memberId={detail.member.id} memberName={name} needsWorkout={data.needsWorkout} onNotice={(m) => { onNotice(m); data.reload(); }} />}
      {progress ? (
        <>
          <FrequencyPanel data={progress} />
          {showLifts && (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <RecordsPanel data={progress} />
              <LoadsPanel data={progress} />
            </div>
          )}
        </>
      ) : <Panel className="min-h-[200px] animate-pulse"><span className="sr-only">{ptBR.common.loading}</span></Panel>}
      {!classesFirst && <MemberWodCard memberId={detail.member.id} />}
    </div>
  );
}
