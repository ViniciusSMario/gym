'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ASSESSMENT_PHOTO_MAX_BYTES, ASSESSMENT_PHOTO_TYPES, ASSESSMENT_SEXES, BODY_FAT_PROTOCOLS, PERMISSIONS, PHOTO_POSES,
  PROTOCOL_SKINFOLDS, SKINFOLD_SITES, ageOnDate, bodyComposition,
} from '@shapeiro/contracts';
import type {
  Assessment, AssessmentSex, BodyFatProtocol, BodySite, PhotoPose,
} from '@shapeiro/contracts';
import { BandCard, Button, ChevronLeftIcon, ConfirmDialog, InnerCard, Input, PencilIcon, Select, TrashIcon, UploadIcon } from '@shapeiro/ui';
import { progressApi } from '../../lib/api-progress';
import { AssessmentSheet } from './assessment-sheet';
import { ptBR } from '../../i18n';
import { assessmentPhotoSrc, assessmentsApi } from '../../lib/api-assessments';
import { membersApi } from '../../lib/api-ops';
import { apiErrorFeedback, type FieldErrors } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { brDate, todayIn } from '../../lib/ops-format';
import { hasPermission } from '../../lib/permissions';
import { useApiResource } from '../../lib/use-api-resource';
import { AdminNoticeCard } from '../admin-shell';
import { FormAlert } from '../admin/form-alert';
import { AdminAccessDenied, AdminErrorState, AdminLoadingState } from '../admin/page-states';
import { useSession } from '../session-provider';
import { type Draft, toDraft, toInput } from './assessment-draft';

const copy = ptBR.ops.assessments;
const f = copy.form;
type Activity = keyof typeof copy.activity;
const MEASUREMENT_GROUPS: Array<{ title: string; single?: BodySite[]; pairs?: Array<[string, BodySite, BodySite]> }> = [
  { title: f.trunk, single: ['NECK', 'SHOULDERS', 'CHEST', 'WAIST', 'ABDOMEN', 'HIPS'] },
  { title: f.upper, pairs: [
    [copy.pair.ARM_RELAXED, 'ARM_RELAXED_RIGHT', 'ARM_RELAXED_LEFT'], [copy.pair.ARM_FLEXED, 'ARM_FLEXED_RIGHT', 'ARM_FLEXED_LEFT'],
    [copy.pair.FOREARM, 'FOREARM_RIGHT', 'FOREARM_LEFT'],
  ] },
  { title: f.lower, pairs: [[copy.pair.THIGH, 'THIGH_RIGHT', 'THIGH_LEFT'], [copy.pair.CALF, 'CALF_RIGHT', 'CALF_LEFT']] },
];

const textareaClass = 'w-full rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)] px-3.5 py-2.5 text-[14px] text-[var(--shapeiro-ink)] placeholder:text-[var(--shapeiro-ink-muted)] hover:border-[var(--shapeiro-border-strong)] focus:border-[var(--shapeiro-ink)] focus:bg-[var(--shapeiro-card)] focus:outline-none';
const sectionTitle = 'font-display text-[17px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]';

export function AssessmentEditorView({ assessmentId, memberId: memberParam }: { assessmentId: string | null; memberId?: string | null }) {
  const router = useRouter();
  const { user } = useSession();
  const canRead = hasPermission(user, PERMISSIONS.ASSESSMENTS_READ);
  const canWrite = hasPermission(user, PERMISSIONS.ASSESSMENTS_WRITE);
  const assessmentLoader = useCallback((signal?: AbortSignal) => assessmentsApi.get(assessmentId!, signal), [assessmentId]);
  const remote = useApiResource(assessmentLoader, [assessmentId], canRead && Boolean(assessmentId));
  const memberId = remote.data?.memberId ?? memberParam ?? null;
  const memberLoader = useCallback((signal?: AbortSignal) => membersApi.detail(memberId!, signal), [memberId]);
  const member = useApiResource(memberLoader, [memberId], canRead && Boolean(memberId));
  // Para o laudo: a avaliação anterior (comparação) e o objetivo do aluno (cor da variação)
  const historyLoader = useCallback((signal?: AbortSignal) => assessmentsApi.list(memberId!, signal), [memberId]);
  const history = useApiResource(historyLoader, [memberId], canRead && Boolean(memberId));
  const goalLoader = useCallback((signal?: AbortSignal) => progressApi.get(memberId!, 12, signal), [memberId]);
  const progress = useApiResource(goalLoader, [memberId], canRead && Boolean(memberId) && hasPermission(user, PERMISSIONS.WORKOUTS_READ));
  const gymName = user?.organization.branding.brandName || user?.organization.name || '';
  const [mode, setMode] = useState<'sheet' | 'edit'>(assessmentId ? 'sheet' : 'edit');

  const [assessment, setAssessment] = useState<Assessment | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<PhotoPose | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const fileInputs = useRef<Partial<Record<PhotoPose, HTMLInputElement | null>>>({});

  const m = member.data?.member;
  const defaultSex: AssessmentSex = m?.gender === 'FEMALE' ? 'FEMALE' : 'MALE';
  useEffect(() => { if (remote.data) { setAssessment(remote.data); setDraft(toDraft(remote.data, remote.data.sex)); } }, [remote.data]);
  useEffect(() => { if (!assessmentId && m && !draft) setDraft(toDraft(null, defaultSex)); }, [assessmentId, m, draft, defaultSex]);

  const age = m?.birthDate && draft ? ageOnDate(m.birthDate, draft.assessedOn) : null;
  const preview = useMemo(() => {
    if (!draft) return null;
    const input = toInput(draft);
    if (typeof input === 'string') return null;
    return bodyComposition({
      sex: draft.sex, age, weightKg: input.weightKg ?? null, heightCm: input.heightCm ?? null, protocol: draft.protocol,
      bodyFatPercentInput: input.bodyFatPercentInput ?? null, skinfolds: input.skinfolds ?? {}, measurements: input.measurements ?? {},
    });
  }, [draft, age]);

  if (!canRead) return <AdminAccessDenied permission={PERMISSIONS.ASSESSMENTS_READ} />;
  if (remote.error || member.error) return <AdminErrorState error={(remote.error ?? member.error)!} onRetry={() => { void remote.reload(); void member.reload(); }} />;
  if (!draft || !m || !memberId) return <AdminLoadingState />;

  const name = m.socialName || m.fullName;
  const previous = assessment
    ? (history.data?.items ?? [])
      .filter((x) => x.id !== assessment.id && (x.assessedOn < assessment.assessedOn || (x.assessedOn === assessment.assessedOn && x.createdAt < assessment.createdAt)))
      .sort((x, y) => (x.assessedOn === y.assessedOn ? y.createdAt.localeCompare(x.createdAt) : y.assessedOn.localeCompare(x.assessedOn)))[0] ?? null
    : null;
  const showSheet = mode === 'sheet' && assessment !== null;
  const backHref = `/admin/alunos/${memberId}?aba=corpo`;
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => (d ? { ...d, [key]: value } : d));
  const readOnly = !canWrite;
  const folds = draft.protocol === 'POLLOCK_3' || draft.protocol === 'POLLOCK_7' ? PROTOCOL_SKINFOLDS[draft.protocol][draft.sex] : [];

  async function save() {
    const input = toInput(draft!);
    setErrors({}); setNotice(null);
    if (typeof input === 'string') { setMessage(input); return; }
    setMessage(null); setSaving(true);
    try {
      if (assessment) {
        const saved = await assessmentsApi.save(assessment.id, input);
        setAssessment(saved); setDraft(toDraft(saved, saved.sex)); setNotice(f.saved);
      } else {
        const created = await assessmentsApi.create({ ...input, memberId: memberId! });
        router.replace(`/admin/avaliacoes/${created.id}?criada=1`);
      }
    } catch (error) {
      const feedback = apiErrorFeedback(error);
      setErrors(feedback.fieldErrors); setMessage(feedback.message);
    } finally {
      setSaving(false);
    }
  }

  async function upload(pose: PhotoPose, file: File | undefined) {
    if (!file || !assessment) return;
    setMessage(null); setNotice(null);
    if (!(ASSESSMENT_PHOTO_TYPES as readonly string[]).includes(file.type) || file.size > ASSESSMENT_PHOTO_MAX_BYTES) {
      setMessage(f.photosHint); return;
    }
    setUploading(pose);
    try {
      setAssessment(await assessmentsApi.addPhoto(assessment.id, pose, file));
    } catch (error) {
      setMessage(apiErrorFeedback(error).message);
    } finally {
      setUploading(null);
    }
  }

  const numberInput = (label: string, value: string, onChange: (v: string) => void, opts: { error?: string; testId?: string; mode?: 'decimal' | 'numeric' } = {}) => (
    <Input label={label} inputMode={opts.mode ?? 'decimal'} value={value} error={opts.error} onChange={(e) => onChange(e.target.value)}
      data-testid={opts.testId} />
  );

  return (
    <div className="flex flex-col gap-5">
      <Link href={backHref} className="inline-flex items-center gap-1.5 print:hidden text-[13px] text-[var(--shapeiro-ink-muted)] hover:text-[var(--shapeiro-ink)]">
        <ChevronLeftIcon size={14} /> {copy.back}
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-4 print:hidden">
        <div>
          {assessment && <p className="text-[13px] font-medium text-[var(--shapeiro-ink-muted)]">{name}</p>}
          <h1 className="font-display text-[26px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]" data-testid="assessment-title">
            {assessment ? fillTemplate(f.editTitle, { date: brDate(assessment.assessedOn) }) : fillTemplate(f.newTitle, { name })}
          </h1>
        </div>
        {assessment && (
          <div className="flex flex-wrap gap-2">
            {showSheet && <Button variant="secondary" onClick={() => window.print()} data-testid="assessment-print">{copy.sheet.print}</Button>}
            {canWrite && (showSheet ? (
              <Button variant="primary" leftIcon={<PencilIcon size={14} />} onClick={() => setMode('edit')} data-testid="assessment-edit">{copy.sheet.edit}</Button>
            ) : (
              <Button variant="secondary" onClick={() => setMode('sheet')} data-testid="assessment-view-sheet">{copy.sheet.view}</Button>
            ))}
            {canWrite && !showSheet && (
              <Button variant="ghost" leftIcon={<TrashIcon size={14} />} onClick={() => setConfirmDelete(true)}>{f.remove}</Button>
            )}
          </div>
        )}
      </div>

      {notice && <div className="print:hidden"><AdminNoticeCard message={notice} onDismiss={() => setNotice(null)} /></div>}
      <CreatedNotice onShow={(text) => { setNotice(text); setMode('edit'); }} />
      {readOnly && !showSheet && <p className="text-[13px] text-[var(--shapeiro-ink-muted)]">{f.readOnly}</p>}

      {showSheet ? (
        <AssessmentSheet assessment={assessment} previous={previous} memberName={name} gymName={gymName}
          goal={progress.data?.profile.goal ?? null} />
      ) : (
      <BandCard>
        {message && <FormAlert message={message} />}
        <fieldset disabled={readOnly} className="flex flex-col gap-4">
          <InnerCard className="flex flex-col gap-3">
            <h2 className={sectionTitle}>{f.sections.data}</h2>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <Input label={f.assessedOn} type="date" value={draft.assessedOn} max={todayIn()} error={errors.assessedOn}
                onChange={(e) => set('assessedOn', e.target.value)} />
              <Select label={f.sex} hint={f.sexHint} value={draft.sex} onChange={(e) => set('sex', e.target.value as AssessmentSex)}>
                {ASSESSMENT_SEXES.map((s) => <option key={s} value={s}>{copy.sex[s]}</option>)}
              </Select>
              {numberInput(f.weight, draft.weight, (v) => set('weight', v), { error: errors.weightKg, testId: 'assessment-weight' })}
              {numberInput(f.height, draft.height, (v) => set('height', v), { error: errors.heightCm, testId: 'assessment-height' })}
              {numberInput(f.heartRate, draft.heartRate, (v) => set('heartRate', v), { error: errors.restingHeartRate, mode: 'numeric' })}
              {numberInput(f.systolic, draft.systolic, (v) => set('systolic', v), { error: errors.systolic, mode: 'numeric' })}
              {numberInput(f.diastolic, draft.diastolic, (v) => set('diastolic', v), { error: errors.diastolic, mode: 'numeric' })}
            </div>
          </InnerCard>

          <InnerCard className="flex flex-col gap-3">
            <h2 className={sectionTitle}>{f.sections.anamnesis}</h2>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-[13px] font-medium text-[var(--shapeiro-ink-soft)]">{f.parqTitle}</legend>
              {copy.parq.map((question, i) => (
                <div key={i} className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--shapeiro-border)] pb-2 text-[13px] last:border-0">
                  <span className="min-w-0 flex-1 text-[var(--shapeiro-ink)]">{i + 1}. {question}</span>
                  <div role="radiogroup" aria-label={`${i + 1}. ${question}`} className="flex gap-1">
                    {([true, false] as const).map((answer) => (
                      <button key={String(answer)} type="button" role="radio" aria-checked={draft.parq[i] === answer}
                        onClick={() => set('parq', draft.parq.map((v, k) => (k === i ? answer : v)))}
                        className={`h-8 rounded-full px-3 text-[12px] font-medium transition-colors ${draft.parq[i] === answer
                          ? 'bg-[var(--shapeiro-ink)] text-[var(--shapeiro-card)]' : 'border border-[var(--shapeiro-border)] text-[var(--shapeiro-ink-soft)] hover:bg-[var(--shapeiro-hover)]'}`}>
                        {answer ? f.yes : f.no}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              {draft.parq.some((v) => v === true) && <p role="status" className="text-[13px] font-medium text-[var(--shapeiro-accent)]">{f.parqWarning}</p>}
            </fieldset>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {(['goals', 'injuries', 'diseases', 'medications', 'surgeries'] as const).map((key) => (
                <label key={key} className="flex flex-col gap-1.5">
                  <span className="text-[13px] font-medium text-[var(--shapeiro-ink-soft)]">{f[key]}</span>
                  <textarea rows={2} maxLength={key === 'goals' ? 500 : 1000} value={draft.texts[key]} className={textareaClass}
                    onChange={(e) => set('texts', { ...draft.texts, [key]: e.target.value })} />
                </label>
              ))}
              <div className="grid grid-cols-2 gap-3">
                <Select label={f.activityLevel} value={draft.activity} onChange={(e) => set('activity', e.target.value as Activity | '')}>
                  <option value="">{f.activityNone}</option>
                  {(Object.keys(copy.activity) as Activity[]).map((a) => <option key={a} value={a}>{copy.activity[a]}</option>)}
                </Select>
                <Select label={f.smoker} value={draft.smoker} onChange={(e) => set('smoker', e.target.value as Draft['smoker'])}>
                  <option value="">{f.activityNone}</option>
                  <option value="yes">{f.yes}</option>
                  <option value="no">{f.no}</option>
                </Select>
              </div>
            </div>
          </InnerCard>

          <InnerCard className="flex flex-col gap-3">
            <h2 className={sectionTitle}>{f.sections.composition}</h2>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <div className="flex flex-col gap-3">
                <Select label={f.protocol} value={draft.protocol} onChange={(e) => set('protocol', e.target.value as BodyFatProtocol)} data-testid="assessment-protocol">
                  {BODY_FAT_PROTOCOLS.map((p) => <option key={p} value={p}>{copy.protocol[p]}</option>)}
                </Select>
                {draft.protocol === 'BIOIMPEDANCE' && numberInput(f.bodyFat, draft.bodyFat, (v) => set('bodyFat', v), { error: errors.bodyFatPercentInput })}
                {folds.length > 0 && (
                  <fieldset className="flex flex-col gap-2">
                    <legend className="mb-2 text-[13px] font-medium text-[var(--shapeiro-ink-soft)]">{f.skinfoldsTitle}</legend>
                    {age === null && <p className="text-[12px] text-[var(--shapeiro-accent)]">{f.needsAge}</p>}
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                      {SKINFOLD_SITES.filter((s) => folds.includes(s)).map((site) => (
                        <Input key={site} label={copy.skinfold[site]} inputMode="decimal" value={draft.skinfolds[site] ?? ''}
                          onChange={(e) => set('skinfolds', { ...draft.skinfolds, [site]: e.target.value })} data-testid={`skinfold-${site}`} />
                      ))}
                    </div>
                    {errors.skinfolds && <p role="alert" className="text-[12px] text-[var(--shapeiro-accent)]">{errors.skinfolds}</p>}
                  </fieldset>
                )}
              </div>
              <div className="rounded-[var(--shapeiro-radius-control)] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] p-3.5" data-testid="assessment-preview">
                <p className="mb-2 text-[13px] font-medium text-[var(--shapeiro-ink-soft)]">{f.resultTitle}</p>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[13px]">
                  {([
                    [copy.stats.bmi, preview?.bmi, ''], [copy.stats.bodyFat, preview?.bodyFatPercent, '%'],
                    [copy.stats.fatMass, preview?.fatMassKg, ' kg'], [copy.stats.leanMass, preview?.leanMassKg, ' kg'],
                    [copy.stats.whr, preview?.waistHipRatio, ''],
                  ] as Array<[string, number | null | undefined, string]>).map(([label, value, unit]) => (
                    <div key={label}>
                      <dt className="text-[12px] text-[var(--shapeiro-ink-muted)]">{label}</dt>
                      <dd className="font-semibold tabular-nums text-[var(--shapeiro-ink)]">{value === null || value === undefined ? '—' : `${value.toLocaleString('pt-BR')}${unit}`}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
          </InnerCard>

          <InnerCard className="flex flex-col gap-3">
            <div>
              <h2 className={sectionTitle}>{f.sections.measurements}</h2>
              <p className="mt-0.5 text-[12px] text-[var(--shapeiro-ink-muted)]">{f.measurementsHint}</p>
            </div>
            {MEASUREMENT_GROUPS.map((group) => (
              <fieldset key={group.title} className="flex flex-col gap-2">
                <legend className="mb-2 text-[13px] font-medium text-[var(--shapeiro-ink-soft)]">{group.title}</legend>
                {group.single && (
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
                    {group.single.map((site) => (
                      <Input key={site} label={copy.site[site]} inputMode="decimal" value={draft.measurements[site] ?? ''}
                        onChange={(e) => set('measurements', { ...draft.measurements, [site]: e.target.value })} data-testid={`measure-${site}`} />
                    ))}
                  </div>
                )}
                {group.pairs && (
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
                    {group.pairs.map(([label, right, left]) => (
                      <div key={right} className="grid grid-cols-2 gap-2">
                        <Input label={`${label} — ${copy.right}`} inputMode="decimal" value={draft.measurements[right] ?? ''}
                          onChange={(e) => set('measurements', { ...draft.measurements, [right]: e.target.value })} data-testid={`measure-${right}`} />
                        <Input label={`${label} — ${copy.left}`} inputMode="decimal" value={draft.measurements[left] ?? ''}
                          onChange={(e) => set('measurements', { ...draft.measurements, [left]: e.target.value })} data-testid={`measure-${left}`} />
                      </div>
                    ))}
                  </div>
                )}
              </fieldset>
            ))}
            {errors.measurements && <p role="alert" className="text-[12px] text-[var(--shapeiro-accent)]">{errors.measurements}</p>}
          </InnerCard>

          <InnerCard className="flex flex-col gap-3">
            <h2 className={sectionTitle}>{f.notes}</h2>
            <textarea rows={2} maxLength={2000} value={draft.notes} className={textareaClass} aria-label={f.notes}
              onChange={(e) => set('notes', e.target.value)} />
          </InnerCard>
        </fieldset>

        <InnerCard className="flex flex-col gap-3">
          <div>
            <h2 className={sectionTitle}>{f.sections.photos}</h2>
            <p className="mt-0.5 text-[12px] text-[var(--shapeiro-ink-muted)]">{assessment ? f.photosHint : f.photosAfterSave}</p>
          </div>
          {assessment && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {PHOTO_POSES.map((pose) => {
                const photo = assessment.photos.find((p) => p.pose === pose);
                return (
                  <div key={pose} className="flex flex-col gap-2" data-testid={`photo-${pose}`}>
                    <span className="text-[13px] font-medium text-[var(--shapeiro-ink-soft)]">{copy.pose[pose]}</span>
                    <div className="flex aspect-[3/4] items-center justify-center overflow-hidden rounded-[10px] border border-[var(--shapeiro-border)] bg-[var(--shapeiro-field)]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {photo ? <img src={assessmentPhotoSrc(photo.url)} alt={copy.pose[pose]} className="h-full w-full object-cover" referrerPolicy="no-referrer" />
                        : <UploadIcon size={20} className="text-[var(--shapeiro-ink-muted)]" />}
                    </div>
                    {canWrite && (
                      <div className="flex gap-1.5">
                        <input ref={(el) => { fileInputs.current[pose] = el; }} type="file" accept={ASSESSMENT_PHOTO_TYPES.join(',')} className="sr-only"
                          aria-label={`${f.upload} — ${copy.pose[pose]}`} data-testid={`photo-input-${pose}`}
                          onChange={(e) => { void upload(pose, e.target.files?.[0]); e.target.value = ''; }} />
                        <Button variant="secondary" size="sm" loading={uploading === pose} leftIcon={<UploadIcon size={14} />}
                          onClick={() => fileInputs.current[pose]?.click()}>
                          {uploading === pose ? f.uploading : photo ? f.replace : f.upload}
                        </Button>
                        {photo && (
                          <Button variant="ghost" size="sm" aria-label={`${f.removePhoto} — ${copy.pose[pose]}`}
                            onClick={() => void assessmentsApi.removePhoto(assessment.id, photo.id).then(setAssessment)
                              .catch((err: unknown) => setMessage(apiErrorFeedback(err).message))}>
                            <TrashIcon size={14} />
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </InnerCard>

        {canWrite && (
          <div className="flex justify-end">
            <Button variant="primary" loading={saving} onClick={() => void save()} data-testid="assessment-save">{saving ? f.saving : f.save}</Button>
          </div>
        )}
      </BandCard>
      )}

      {assessment && (
        <ConfirmDialog open={confirmDelete} tone="danger" title={fillTemplate(f.removeTitle, { date: brDate(assessment.assessedOn) })}
          description={f.removeDescription} confirmLabel={f.remove} onCancel={() => setConfirmDelete(false)}
          onConfirm={() => void assessmentsApi.remove(assessment.id).then(() => router.push(backHref))
            .catch((err: unknown) => { setConfirmDelete(false); setMessage(apiErrorFeedback(err).message); })} />
      )}
    </div>
  );
}

/** Mostra "avaliação salva, envie as fotos" uma vez depois de criar (?criada=1) e limpa a URL. */
function CreatedNotice({ onShow }: { onShow: (message: string) => void }) {
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get('criada') === '1') {
      onShow(f.created);
      url.searchParams.delete('criada');
      window.history.replaceState(null, '', url.pathname + url.search);
    }
  }, [onShow]);
  return null;
}
