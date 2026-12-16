'use client';

import { useCallback, useEffect, useState } from 'react';
import { EQUIPMENT, EXERCISE_CATEGORIES, PERMISSIONS } from '@shapeiro/contracts';
import type { Equipment, Exercise, ExerciseCategory, ExerciseSource } from '@shapeiro/contracts';
import { BandCard, Button, DumbbellIcon, EmptyState, Pagination, PlusIcon, SearchIcon, Select, StatusPill } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { exercisesApi } from '../../lib/api-exercises';
import { fillTemplate } from '../../lib/i18n-format';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { AdminNoticeCard, useAdminShell } from '../admin-shell';
import { AdminPageHeader } from '../admin/page-header';
import { AdminAccessDenied, AdminErrorState, AdminLoadingState } from '../admin/page-states';
import { useDebounced } from '../ops/members-view';
import { useSession } from '../session-provider';
import { ExerciseDetailDrawer } from './exercise-detail-drawer';
import { ExerciseFormDrawer } from './exercise-form-drawer';
import { ExerciseAnimation } from './exercise-media';

const copy = ptBR.ops.exercises;
const PAGE_SIZE = 24;

export function ExercisesView() {
  const { user } = useSession();
  const { refreshTick } = useAdminShell();
  const canRead = hasPermission(user, PERMISSIONS.WORKOUTS_READ);
  const canWrite = hasPermission(user, PERMISSIONS.WORKOUTS_WRITE) && (user?.trainingAreas.workouts ?? false);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<ExerciseCategory | ''>('');
  const [equipment, setEquipment] = useState<Equipment | ''>('');
  const [source, setSource] = useState<ExerciseSource | ''>('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Exercise | null>(null);
  const [editing, setEditing] = useState<Exercise | 'new' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const q = useDebounced(search);

  useEffect(() => setPage(1), [q, category, equipment, source]);
  const loader = useCallback(
    (signal?: AbortSignal) => exercisesApi.list({
      q: q || undefined, category: category || undefined, equipment: equipment ? [equipment] : undefined,
      source: source || undefined, page, pageSize: PAGE_SIZE,
    }, signal),
    [q, category, equipment, source, page],
  );
  const exercises = useApiResource(loader, [q, category, equipment, source, page, refreshTick], canRead);

  if (!canRead) return <AdminAccessDenied permission={PERMISSIONS.WORKOUTS_READ} />;

  const data = exercises.data;
  const pages = data ? Math.max(1, data.meta.totalPages) : 1;
  const newButton = canWrite ? (
    <Button variant="primary" leftIcon={<PlusIcon size={15} />} onClick={() => setEditing('new')} data-testid="open-create-exercise">
      {copy.newExercise}
    </Button>
  ) : null;

  const afterSave = (exercise: Exercise, mode: 'create' | 'edit') => {
    setEditing(null);
    setNotice(mode === 'create' ? copy.created : copy.updated);
    setSelected(exercise);
    void exercises.reload();
  };

  return (
    <>
      <AdminPageHeader title={copy.title} actions={newButton} />
      {notice && <AdminNoticeCard message={notice} onDismiss={() => setNotice(null)} />}

      <BandCard>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]">
          <label className="flex h-11 items-center gap-2.5 rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] px-3.5 focus-within:border-[var(--shapeiro-border-strong)]">
            <SearchIcon size={16} className="shrink-0 text-[var(--shapeiro-ink-muted)]" />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={copy.searchPlaceholder}
              aria-label={copy.searchPlaceholder}
              className="h-full w-full bg-transparent text-[14px] text-[var(--shapeiro-ink)] outline-none placeholder:text-[var(--shapeiro-ink-muted)]"
              data-testid="exercises-search"
            />
          </label>
          <Select aria-label={copy.categoryLabel} value={category} onChange={(e) => setCategory(e.target.value as ExerciseCategory | '')} data-testid="exercises-category">
            <option value="">{copy.allCategories}</option>
            {EXERCISE_CATEGORIES.map((c) => <option key={c} value={c}>{copy.category[c]}</option>)}
          </Select>
          <Select aria-label={copy.equipmentLabel} value={equipment} onChange={(e) => setEquipment(e.target.value as Equipment | '')}>
            <option value="">{copy.allEquipment}</option>
            {EQUIPMENT.map((k) => <option key={k} value={k}>{copy.equipment[k]}</option>)}
          </Select>
          <Select aria-label={copy.sourceLabel} value={source} onChange={(e) => setSource(e.target.value as ExerciseSource | '')} data-testid="exercises-source">
            <option value="">{copy.allSources}</option>
            <option value="CATALOG">{copy.sourceCatalog}</option>
            <option value="CUSTOM">{copy.sourceCustom}</option>
          </Select>
        </div>

        {exercises.loading && !data ? (
          <AdminLoadingState variant="table" />
        ) : exercises.error ? (
          <AdminErrorState error={exercises.error} onRetry={() => void exercises.reload()} />
        ) : !data || data.items.length === 0 ? (
          <EmptyState title={copy.emptyTitle} description={copy.emptyDescription} icon={<DumbbellIcon size={20} />} action={newButton} />
        ) : (
          <>
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4" data-testid="exercises-grid">
              {data.items.map((exercise) => (
                <li key={exercise.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(exercise)}
                    className="flex h-full w-full flex-col gap-3 rounded-[var(--shapeiro-radius-card)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] p-3 text-left transition-[border-color,background-color] duration-150 hover:border-[var(--shapeiro-border-strong)] hover:bg-[var(--shapeiro-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--shapeiro-ink)]"
                    data-testid="exercise-card"
                  >
                    <ExerciseAnimation exercise={exercise} variant="card" />
                    <span className="flex flex-col gap-1.5 px-0.5">
                      <span className="text-[14px] font-medium leading-snug text-[var(--shapeiro-ink)]">{exercise.name}</span>
                      <span className="flex flex-wrap items-center gap-1.5 text-[12px] text-[var(--shapeiro-ink-muted)]">
                        <span>{copy.category[exercise.category]}</span>
                        {exercise.equipment.length > 0 && (
                          <span aria-hidden="true">·</span>
                        )}
                        {exercise.equipment.length > 0 && (
                          <span>{exercise.equipment.slice(0, 2).map((k) => copy.equipment[k]).join(', ')}</span>
                        )}
                        {exercise.source === 'CUSTOM' && <StatusPill tone="positive">{copy.customBadge}</StatusPill>}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center justify-between gap-3 text-[13px] text-[var(--shapeiro-ink-muted)]">
              <span data-testid="exercises-total">{fillTemplate(copy.total, { count: data.meta.totalItems })}</span>
              <Pagination page={page} pages={pages} onPage={setPage} />
            </div>
          </>
        )}
      </BandCard>

      <ExerciseDetailDrawer
        exercise={selected}
        canWrite={canWrite}
        onClose={() => setSelected(null)}
        onEdit={(exercise) => { setSelected(null); setEditing(exercise); }}
        onRemoved={() => { setSelected(null); setNotice(copy.removed); void exercises.reload(); }}
      />
      <ExerciseFormDrawer
        exercise={editing === 'new' ? null : editing}
        open={editing !== null && canWrite}
        onClose={() => setEditing(null)}
        onSaved={afterSave}
      />
    </>
  );
}
