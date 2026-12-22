'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  MEMBER_IMPORT_FIELDS, MEMBER_IMPORT_MAX_ROWS, PERMISSIONS, type MemberImportField, type MemberImportPreview,
  type MemberImportResult, type MemberImportRowResult,
} from '@shapeiro/contracts';
import {
  BandCard, Button, CheckIcon, ChevronLeftIcon, ConfirmDialog, DownloadIcon, InnerCard, Pagination, RefreshIcon, Select,
  StatTile, StatusPill, Switch, UploadIcon, cn, type StatusTone,
} from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { membersApi, plansApi } from '../../lib/api-ops';
import { apiErrorFeedback } from '../../lib/form-errors';
import { fillTemplate } from '../../lib/i18n-format';
import { foldHeader, guessColumns, splitHeader, toImportRows, type ColumnMap, type ParsedSheet } from '../../lib/member-import';
import { brDate, formatCents } from '../../lib/ops-format';
import { hasPermission } from '../../lib/permissions';
import { SpreadsheetError, readSpreadsheet, toCsv } from '../../lib/spreadsheet';
import { useApiResource } from '../../lib/use-api-resource';
import { AdminPageHeader } from '../admin/page-header';
import { AdminAccessDenied } from '../admin/page-states';
import { useSession } from '../session-provider';

const copy = ptBR.ops.memberImport;
const PAGE_SIZE = 50;
const NO_PLAN = 'none';
type Filter = 'out' | 'warning' | 'in' | 'all';

const TONES: Record<MemberImportRowResult['status'], StatusTone> = { READY: 'positive', INCOMPLETE: 'warning', DUPLICATE: 'neutral', ERROR: 'urgent' };

export function MemberImportView() {
  const { user } = useSession();
  const needed = [PERMISSIONS.MEMBERS_WRITE, PERMISSIONS.SUBSCRIPTIONS_WRITE, PERMISSIONS.SUBSCRIPTIONS_DISCOUNT_APPROVE];
  const denied = needed.find((p) => !hasPermission(user, p));

  const input = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [sheet, setSheet] = useState<ParsedSheet | null>(null);
  const [columns, setColumns] = useState<ColumnMap>({});
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [includeIncomplete, setIncludeIncomplete] = useState(false);
  const [preview, setPreview] = useState<MemberImportPreview | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [showColumns, setShowColumns] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [result, setResult] = useState<MemberImportResult | null>(null);

  const plansLoader = useCallback((signal?: AbortSignal) => plansApi.list({}, signal), []);
  const plans = useApiResource(plansLoader, [], !denied);

  const rows = useMemo(() => (sheet ? toImportRows(sheet.rows, columns) : []), [sheet, columns]);
  const request = useMemo(() => ({
    rows, includeIncomplete,
    plans: Object.entries(choices).filter(([, planId]) => planId).map(([name, planId]) => ({ name, planId: planId === NO_PLAN ? null : planId })),
  }), [rows, choices, includeIncomplete]);
  const canCheck = columns.fullName !== undefined && rows.length > 0 && rows.length <= MEMBER_IMPORT_MAX_ROWS;

  const latest = useRef(0);
  const check = useCallback(async () => {
    const turn = ++latest.current;
    if (!canCheck) { setPreview(null); setChecking(false); return; }
    setChecking(true);
    try {
      const next = await membersApi.previewImport(request);
      if (turn === latest.current) { setPreview(next); setError(null); }
    } catch (err) {
      if (turn === latest.current) { setPreview(null); setError(apiErrorFeedback(err).message); }
    } finally {
      if (turn === latest.current) setChecking(false);
    }
  }, [canCheck, request]);
  useEffect(() => {
    if (!sheet) return;
    const timer = setTimeout(() => void check(), 250);
    return () => clearTimeout(timer);
  }, [sheet, check]);

  const reset = () => {
    latest.current += 1;
    setSheet(null); setPreview(null); setResult(null); setError(null); setChoices({}); setIncludeIncomplete(false); setFileName(''); setChecking(false);
  };

  const pick = async (file: File | null | undefined) => {
    if (!file) return;
    reset();
    try {
      const parsed = splitHeader(await readSpreadsheet(await file.arrayBuffer()));
      if (parsed.rows.length === 0) throw new SpreadsheetError('empty');
      const guessed = guessColumns(parsed.headers);
      setSheet(parsed); setColumns(guessed); setFileName(file.name);
      setShowColumns(guessed.fullName === undefined);
    } catch (err) {
      setError(copy.fileProblem[err instanceof SpreadsheetError ? err.problem : 'damaged']);
    }
  };

  const save = async () => {
    setSaving(true); setSaveError(null);
    try {
      setResult(await membersApi.runImport(request));
      setConfirming(false);
      window.scrollTo({ top: 0 });
    } catch (err) {
      setSaveError(apiErrorFeedback(err).message);
    } finally {
      setSaving(false);
    }
  };

  /** As linhas originais que não entraram, com o motivo, para corrigir e mandar de novo. */
  const downloadLeftOut = (from: MemberImportPreview) => {
    if (!sheet) return;
    const out = new Map(from.rows.filter((r) => !entersWith(r, includeIncomplete)).map((r) => [r.line, r.problems.join(' ')]));
    const width = sheet.headers.length;
    const pad = (cells: string[]) => Array.from({ length: width }, (_, i) => cells[i] ?? '');
    const csv = toCsv([[...sheet.headers, copy.reasonColumn], ...sheet.rows.filter((r) => out.has(r.line)).map((r) => [...pad(r.cells), out.get(r.line)!])]);
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url; link.download = copy.leftOutFile; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  if (denied) return <AdminAccessDenied permission={denied} />;

  const back = (
    <Link href="/admin/alunos" className="inline-flex w-fit items-center gap-1.5 text-[13px] text-[var(--shapeiro-ink-soft)] hover:text-[var(--shapeiro-ink)]">
      <ChevronLeftIcon size={14} />{ptBR.ops.memberDetail.back}
    </Link>
  );

  if (result) {
    const out = result.totals.total - result.imported;
    return (
      <>
        {back}
        <AdminPageHeader title={copy.title} />
        <BandCard data-testid="import-done">
          <InnerCard className="flex flex-col items-start gap-4">
            <span className="grid h-12 w-12 place-items-center rounded-full bg-[var(--shapeiro-positive-bg)] text-[var(--shapeiro-positive)]"><CheckIcon size={22} /></span>
            <div>
              <h2 className="font-display text-[22px] font-semibold text-[var(--shapeiro-ink)]">{fillTemplate(copy.doneTitle, { count: result.imported })}</h2>
              <p className="mt-1 text-[14px] text-[var(--shapeiro-ink-soft)]">
                {fillTemplate(copy.doneSummary, { withPlan: result.totals.withPlan, withoutPlan: result.imported - result.totals.withPlan, overdue: result.totals.overdue })}
              </p>
              {out > 0 && <p className="mt-1 text-[14px] text-[var(--shapeiro-ink-soft)]">{fillTemplate(copy.doneOut, { count: out })}</p>}
            </div>
            <div className="flex flex-wrap gap-2">
              <Link href="/admin/alunos" data-testid="import-see-members"
                className="inline-flex h-10 items-center rounded-full bg-[var(--shapeiro-ink)] px-4 text-[13px] font-medium text-[var(--shapeiro-card)] hover:bg-[var(--shapeiro-ink-soft)]">{copy.seeMembers}</Link>
              {out > 0 && <Button leftIcon={<DownloadIcon size={15} />} onClick={() => downloadLeftOut(result)}>{copy.downloadLeftOut}</Button>}
              <Button variant="ghost" onClick={reset}>{copy.another}</Button>
            </div>
          </InnerCard>
        </BandCard>
      </>
    );
  }

  const undecided = preview?.plans.filter((p) => !p.matched) ?? [];
  const totals = preview?.totals;

  return (
    <>
      {back}
      <AdminPageHeader title={copy.title} actions={sheet ? <Button leftIcon={<UploadIcon size={15} />} onClick={() => input.current?.click()}>{copy.changeFile}</Button> : undefined} />
      <input ref={input} type="file" className="sr-only" tabIndex={-1} aria-label={copy.choose} data-testid="import-file"
        accept=".xlsx,.csv,.txt,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
        onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />

      {error && <p role="alert" data-testid="import-error" className="rounded-[var(--shapeiro-radius-control)] bg-[var(--shapeiro-accent-bg)] px-4 py-3 text-[14px] text-[var(--shapeiro-accent)]">{error}</p>}

      {!sheet && (
        <BandCard>
          <div
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); void pick(e.dataTransfer.files[0]); }}
            className={cn('flex flex-col items-center gap-4 rounded-[var(--shapeiro-radius-card)] border border-dashed bg-[var(--shapeiro-card)] px-6 py-12 text-center',
              dragging ? 'border-[var(--shapeiro-ink)]' : 'border-[var(--shapeiro-border-strong)]')}
          >
            <span className="grid h-12 w-12 place-items-center rounded-full bg-[var(--shapeiro-field)] text-[var(--shapeiro-ink-soft)]"><UploadIcon size={20} /></span>
            <div className="max-w-[52ch]">
              <h2 className="font-display text-[18px] font-semibold text-[var(--shapeiro-ink)]">{copy.dropTitle}</h2>
              <p className="mt-1.5 text-[14px] leading-relaxed text-[var(--shapeiro-ink-soft)]">{copy.dropHint}</p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="primary" leftIcon={<UploadIcon size={15} />} onClick={() => input.current?.click()}>{copy.choose}</Button>
              <a href="/modelos/alunos.xlsx" download="modelo-alunos.xlsx" data-testid="import-template"
                className="inline-flex h-10 items-center gap-2 rounded-full border border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] px-4 text-[13px] font-medium text-[var(--shapeiro-ink)] hover:border-[var(--shapeiro-border-strong)]">
                <DownloadIcon size={15} />{copy.template}
              </a>
            </div>
          </div>
          <ul className="grid gap-3 text-[13px] leading-relaxed text-[var(--shapeiro-ink-soft)] md:grid-cols-3">
            {copy.facts.map((fact) => (
              <li key={fact.title}><InnerCard padding="sm" className="h-full"><strong className="block text-[14px] font-semibold text-[var(--shapeiro-ink)]">{fact.title}</strong>{fact.text}</InnerCard></li>
            ))}
          </ul>
        </BandCard>
      )}

      {sheet && (
        <>
          <ColumnsCard sheet={sheet} fileName={fileName} columns={columns} open={showColumns} onToggle={() => setShowColumns((v) => !v)} onChange={setColumns} />
          {rows.length > MEMBER_IMPORT_MAX_ROWS && <p role="alert" className="text-[14px] text-[var(--shapeiro-accent)]">{fillTemplate(copy.tooMany, { max: MEMBER_IMPORT_MAX_ROWS })}</p>}

          {preview && preview.plans.length > 0 && (
            <BandCard title={copy.plansTitle} subtitle={copy.plansHint} data-testid="import-plans"
              action={undecided.length > 0 ? (
                <>
                  <a href="/admin/planos" target="_blank" rel="noreferrer" className="text-[13px] text-[var(--shapeiro-ink-soft)] underline underline-offset-2 hover:text-[var(--shapeiro-ink)]">{copy.createPlan}</a>
                  <Button size="sm" leftIcon={<RefreshIcon size={13} />} onClick={() => { void plans.reload(); void check(); }}>{copy.reloadPlans}</Button>
                </>
              ) : undefined}>
              <InnerCard padding="sm" className="grid gap-x-6 gap-y-4 md:grid-cols-2">
                {preview.plans.map((p) => {
                  const key = foldHeader(p.name);
                  return (
                    <Select key={key} label={fillTemplate(copy.planFrom, { name: p.name, count: p.count })} value={choices[p.name] ?? (p.matched ? p.planId ?? NO_PLAN : '')}
                      error={p.matched ? undefined : copy.planMissing} data-testid={`import-plan-${key.replace(/ /g, '-')}`}
                      onChange={(e) => setChoices((prev) => ({ ...prev, [p.name]: e.target.value }))}>
                      {!p.matched && <option value="">{copy.planChoose}</option>}
                      {(plans.data ?? []).map((plan) => <option key={plan.id} value={plan.id}>{plan.name} ({formatCents(plan.priceCents)})</option>)}
                      <option value={NO_PLAN}>{copy.planNone}</option>
                    </Select>
                  );
                })}
              </InnerCard>
            </BandCard>
          )}

          {totals && preview && (
            <div className={cn('flex flex-col gap-5 transition-opacity', checking && 'opacity-60')} aria-busy={checking}>
              <div className="grid grid-cols-2 gap-3 xl:grid-cols-4" data-testid="import-summary">
                <StatTile tint="dark" art="kettlebell" label={copy.tiles.importing} value={totals.importing} hint={fillTemplate(copy.tiles.importingHint, { total: totals.total })} testId="import-tile-importing" />
                <StatTile tint="brand" art="jumpRope" label={copy.tiles.withPlan} value={totals.withPlan} hint={fillTemplate(copy.tiles.withPlanHint, { count: totals.importing - totals.withPlan })} testId="import-tile-with-plan" />
                <StatTile tint="rose" art="stopwatch" label={copy.tiles.overdue} value={totals.overdue} hint={copy.tiles.overdueHint} testId="import-tile-overdue" />
                <StatTile tint="sand" art="box" label={copy.tiles.out} value={totals.total - totals.importing} hint={fillTemplate(copy.tiles.outHint, { duplicate: totals.duplicate })} testId="import-tile-out" />
              </div>

              {totals.incomplete > 0 && (
                <InnerCard padding="sm" className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-[14px] font-medium text-[var(--shapeiro-ink)]">{fillTemplate(copy.incompleteTitle, { count: totals.incomplete })}</p>
                    <p className="mt-0.5 text-[13px] text-[var(--shapeiro-ink-soft)]">{copy.incompleteHint}</p>
                  </div>
                  <Switch checked={includeIncomplete} onCheckedChange={setIncludeIncomplete} label={copy.incompleteSwitch} data-testid="import-incomplete" />
                </InnerCard>
              )}

              <RowsCard preview={preview} includeIncomplete={includeIncomplete} onDownload={() => downloadLeftOut(preview)} />
            </div>
          )}

          <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center justify-end gap-3 bg-[var(--shapeiro-paper)] px-1 py-3">
            {undecided.length > 0 && <p className="mr-auto text-[13px] text-[var(--shapeiro-accent)]">{copy.choosePlans}</p>}
            {columns.fullName === undefined && <p className="mr-auto text-[13px] text-[var(--shapeiro-accent)]">{copy.needName}</p>}
            <Button variant="ghost" onClick={reset}>{ptBR.common.cancel}</Button>
            <Button variant="primary" loading={checking && !preview} disabled={!totals || totals.importing === 0 || undecided.length > 0 || checking}
              onClick={() => { setSaveError(null); setConfirming(true); }} data-testid="import-submit">
              {totals && totals.importing > 0 ? fillTemplate(copy.submit, { count: totals.importing }) : copy.submitNone}
            </Button>
          </div>
        </>
      )}

      <ConfirmDialog open={confirming} title={fillTemplate(copy.confirmTitle, { count: totals?.importing ?? 0 })} description={copy.confirmText}
        confirmLabel={copy.confirm} loading={saving} error={saveError} onConfirm={() => void save()} onCancel={() => setConfirming(false)} />
    </>
  );
}

const entersWith = (row: MemberImportRowResult, includeIncomplete: boolean) => row.status === 'READY' || (row.status === 'INCOMPLETE' && includeIncomplete);

function ColumnsCard({ sheet, fileName, columns, open, onToggle, onChange }: {
  sheet: ParsedSheet; fileName: string; columns: ColumnMap; open: boolean; onToggle: () => void; onChange: (next: ColumnMap) => void;
}) {
  const found = MEMBER_IMPORT_FIELDS.filter((f) => columns[f] !== undefined);
  const sample = (column: number | undefined) => (column === undefined ? undefined : sheet.rows.find((r) => r.cells[column])?.cells[column]);
  const set = (field: MemberImportField, value: string) => {
    const next = { ...columns };
    if (value === '') delete next[field]; else next[field] = Number(value);
    onChange(next);
  };
  return (
    <BandCard title={fileName} subtitle={fillTemplate(copy.columnsFound, { rows: sheet.rows.length, found: found.length })}
      action={<Button size="sm" onClick={onToggle} aria-expanded={open} data-testid="import-columns-toggle">{open ? copy.columnsClose : copy.columnsOpen}</Button>}>
      {open ? (
        <InnerCard padding="sm" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-testid="import-columns">
          {MEMBER_IMPORT_FIELDS.map((field) => {
            const example = sample(columns[field]);
            return (
              <Select key={field} label={copy.fields[field]} value={columns[field] ?? ''} onChange={(e) => set(field, e.target.value)} data-testid={`import-column-${field}`}
                error={field === 'fullName' && columns.fullName === undefined ? copy.needName : undefined}
                hint={example ? fillTemplate(copy.example, { value: example.slice(0, 40) }) : undefined}>
                <option value="">{copy.columnNone}</option>
                {sheet.headers.map((h, i) => (h || sample(i) ? <option key={i} value={i}>{h || fillTemplate(copy.columnUntitled, { n: i + 1 })}</option> : null))}
              </Select>
            );
          })}
        </InnerCard>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {found.map((f) => <span key={f} className="rounded-full bg-[var(--shapeiro-card)] px-2.5 py-1 text-[12px] text-[var(--shapeiro-ink-soft)]">{copy.fields[f]}</span>)}
        </div>
      )}
    </BandCard>
  );
}

function RowsCard({ preview, includeIncomplete, onDownload }: { preview: MemberImportPreview; includeIncomplete: boolean; onDownload: () => void }) {
  const groups = useMemo(() => {
    const inside = preview.rows.filter((r) => entersWith(r, includeIncomplete));
    return { out: preview.rows.filter((r) => !entersWith(r, includeIncomplete)), warning: inside.filter((r) => r.warnings.length > 0 || r.problems.length > 0), in: inside, all: preview.rows };
  }, [preview, includeIncomplete]);
  const [chosen, setChosen] = useState<Filter | null>(null);
  const [page, setPage] = useState(1);
  const filter: Filter = chosen ?? (groups.out.length > 0 ? 'out' : groups.warning.length > 0 ? 'warning' : 'all');
  const rows = groups[filter];
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, pages);

  return (
    <BandCard title={copy.rowsTitle} action={groups.out.length > 0 ? <Button size="sm" leftIcon={<DownloadIcon size={13} />} onClick={onDownload} data-testid="import-download-out">{copy.downloadLeftOut}</Button> : undefined}>
      <div className="flex flex-wrap gap-2" role="group" aria-label={copy.rowsTitle}>
        {(['out', 'warning', 'in', 'all'] as const).map((f) => (
          <button key={f} type="button" aria-pressed={filter === f} onClick={() => { setChosen(f); setPage(1); }} data-testid={`import-filter-${f}`}
            className={cn('h-9 rounded-full border px-3.5 text-[13px] font-medium tabular-nums', filter === f
              ? 'border-transparent bg-[var(--shapeiro-ink)] text-[var(--shapeiro-card)]' : 'border-[var(--shapeiro-border)] bg-[var(--shapeiro-card)] text-[var(--shapeiro-ink-soft)] hover:border-[var(--shapeiro-border-strong)]')}>
            {copy.filters[f]} ({groups[f].length})
          </button>
        ))}
      </div>
      <InnerCard padding="none" className="overflow-hidden">
        {rows.length === 0 ? <p className="px-5 py-8 text-center text-[14px] text-[var(--shapeiro-ink-muted)]">{copy.rowsEmpty}</p> : (
          <ul data-testid="import-rows">
            {rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE).map((r) => (
              <li key={r.line} className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 border-b border-[var(--shapeiro-border)] px-4 py-3 last:border-b-0 sm:px-5">
                <div className="min-w-0">
                  <p className="truncate text-[14px] font-medium text-[var(--shapeiro-ink)]">{r.name || copy.noName}</p>
                  <p className="text-[12px] tabular-nums text-[var(--shapeiro-ink-muted)]">
                    {fillTemplate(copy.line, { line: r.line })}
                    {r.plan && ` · ${r.plan.name} · ${formatCents(r.plan.priceCents)} · ${fillTemplate(r.plan.overdue ? copy.wasDue : copy.due, { date: brDate(r.plan.dueDate) })}`}
                  </p>
                </div>
                <StatusPill tone={entersWith(r, includeIncomplete) ? 'positive' : TONES[r.status]} className="self-start">{entersWith(r, includeIncomplete) ? copy.status.READY : copy.status[r.status]}</StatusPill>
                {[...r.problems, ...r.warnings].length > 0 && <p className="col-span-2 text-[13px] leading-relaxed text-[var(--shapeiro-ink-soft)]">{[...r.problems, ...r.warnings].join(' ')}</p>}
              </li>
            ))}
          </ul>
        )}
      </InnerCard>
      {pages > 1 && <Pagination page={current} pages={pages} onPage={setPage} summary={fillTemplate(copy.rowsCount, { count: rows.length })} />}
    </BandCard>
  );
}
