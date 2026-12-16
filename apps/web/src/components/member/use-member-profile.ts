'use client';

import { useCallback, useMemo } from 'react';
import { DEFAULT_BUSINESS_RULES, PERMISSIONS, alertsForModules, memberFollowUpAlerts, usesWorkoutSheet } from '@shapeiro/contracts';
import type { Assessment, FollowUpAlert, FollowUpCode, MemberDetail } from '@shapeiro/contracts';
import { assessmentsApi } from '../../lib/api-assessments';
import { businessRulesApi, financeApi } from '../../lib/api-ops';
import { progressApi } from '../../lib/api-progress';
import { workoutsApi } from '../../lib/api-workouts';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { useSession } from '../session-provider';

/** Data (AAAA-MM-DD) de um instante no fuso da academia. */
export function dateIn(iso: string, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
}

const ASSESSMENT_CODES: FollowUpCode[] = ['NO_ASSESSMENT', 'REASSESSMENT_DUE'];
const TRAINING_CODES: FollowUpCode[] = ['ABSENT', 'NEVER_CAME', 'NO_WORKOUT', 'WORKOUT_RENEWAL', 'GOAL_LATE'];

/**
 * Tudo que a ficha do aluno mostra além do cadastro: avaliações, evolução, treino ativo, atraso e regras.
 * Cada parte só carrega se o perfil tem a permissão; os avisos de uma parte sem permissão não aparecem.
 */
export function useMemberProfile(memberId: string, detail: MemberDetail | null) {
  const { user } = useSession();
  const tz = user?.organization.timezone;
  const modules = user?.enabledModules ?? [];
  // Módulo desligado pelo dono some da ficha como se não houvesse permissão (ADR-024)
  const canBody = hasPermission(user, PERMISSIONS.ASSESSMENTS_READ) && modules.includes('assessments');
  const canTrain = hasPermission(user, PERMISSIONS.WORKOUTS_READ);
  const workoutsOn = modules.includes('workouts');
  const canMoney = hasPermission(user, PERMISSIONS.FINANCE_WRITE);

  const assessments = useApiResource(useCallback((s?: AbortSignal) => assessmentsApi.list(memberId, s), [memberId]), [memberId], canBody);
  const progress = useApiResource(useCallback((s?: AbortSignal) => progressApi.get(memberId, 12, s), [memberId]), [memberId], canTrain);
  const workouts = useApiResource(useCallback((s?: AbortSignal) => workoutsApi.list({ scope: 'members', memberId, status: 'ACTIVE', pageSize: 5 }, s), [memberId]), [memberId], canTrain && workoutsOn);
  const overdue = useApiResource(useCallback((s?: AbortSignal) => financeApi.charges({ memberId, status: 'overdue', pageSize: 1 }, s), [memberId]), [memberId], canMoney);
  const rules = useApiResource(useCallback((s?: AbortSignal) => businessRulesApi.view(s), []), [], Boolean(user));

  const items: Assessment[] = useMemo(() => assessments.data?.items ?? [], [assessments.data]);
  const chronological = useMemo(() => [...items].reverse(), [items]);
  const activeWorkout = workouts.data?.items[0] ?? null;
  const ruleValues = rules.data?.values ?? DEFAULT_BUSINESS_RULES;

  // Planos em vigor; a ficha só é cobrada se algum deles tem musculação (CrossFit, pilates etc. seguem a aula)
  const liveSubs = useMemo(() => (detail?.subscriptions ?? []).filter((s) => ['PENDING', 'ACTIVE', 'PAST_DUE', 'FROZEN'].includes(s.status)
    && (!s.currentPeriodEnd || new Date(s.currentPeriodEnd).getTime() >= Date.now())), [detail]);
  const needsWorkout = workoutsOn && (liveSubs.length === 0 || liveSubs.some((s) => usesWorkoutSheet(s.modalityCategories)));

  const alerts: FollowUpAlert[] | null = useMemo(() => {
    if (!detail) return null;
    if ((canBody && !assessments.data) || (canTrain && (!progress.data || (workoutsOn && !workouts.data))) || (canMoney && !overdue.data)) return null;
    const f = progress.data?.frequency;
    const visits = [f?.lastSessionAt, f?.lastCheckInAt].filter((v): v is string => Boolean(v)).map((v) => dateIn(v, tz)).sort();
    const all = memberFollowUpAlerts({
      today: dateIn(new Date().toISOString(), tz),
      memberSince: dateIn(detail.member.createdAt, tz),
      hasLivePlan: liveSubs.length > 0,
      needsWorkout,
      lastAssessmentOn: items[0]?.assessedOn ?? null,
      lastVisitOn: visits[visits.length - 1] ?? null,
      activeWorkout: activeWorkout ? { startsOn: activeWorkout.startsOn, createdOn: dateIn(activeWorkout.createdAt, tz) } : null,
      overdue: { count: overdue.data?.totalItems ?? 0, amountCents: overdue.data?.totalCents ?? 0 },
      lateGoals: progress.data?.goals.filter((g) => g.status === 'ACTIVE' && !g.reached && g.daysLeft !== null && g.daysLeft < 0).length ?? 0,
    }, ruleValues);
    return alertsForModules(all, modules).filter((a) => (canBody || !ASSESSMENT_CODES.includes(a.code)) && (canTrain || !TRAINING_CODES.includes(a.code)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- modules vem da sessão
  }, [detail, liveSubs, needsWorkout, canBody, canTrain, workoutsOn, canMoney, assessments.data, progress.data, workouts.data, overdue.data, items, activeWorkout, ruleValues, tz]);

  const reload = () => { assessments.reload(); progress.reload(); workouts.reload(); overdue.reload(); };
  return { tz, canBody, canTrain, workoutsOn, canMoney, assessments, items, chronological, progress, activeWorkout, alerts, needsWorkout, rules: ruleValues, reload };
}
export type MemberProfileData = ReturnType<typeof useMemberProfile>;
