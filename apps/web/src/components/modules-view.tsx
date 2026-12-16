'use client';

import { useCallback, useMemo, useState } from 'react';
import { BASE_MODULES, MODULE_CATALOG, OPTIONAL_MODULES, PERMISSIONS, UpdateOrganizationModulesSchema } from '@shapeiro/contracts';
import type { ModuleKey } from '@shapeiro/contracts';
import {
  BandCard,
  Button,
  ConfirmDialog,
  FocusCard,
  InnerCard,
  LayersIcon,
  LockIcon,
  RefreshIcon,
  StatusPill,
  Switch,
} from '@shapeiro/ui';
import { ptBR } from '../i18n';
import { modulesApi } from '../lib/api';
import { apiErrorFeedback, zodFieldErrors } from '../lib/form-errors';
import { fillTemplate } from '../lib/i18n-format';
import { hasPermission } from '../lib/permissions';
import { useApiResource } from '../lib/use-api-resource';
import { AdminNoticeCard, useAdminShell } from './admin-shell';
import { FormAlert } from './admin/form-alert';
import { AdminPageHeader } from './admin/page-header';
import { AdminAccessDenied, AdminErrorState, AdminLoadingState } from './admin/page-states';
import { useSession } from './session-provider';
import { AcademyTabs } from './admin/section-tabs';

export function ModulesView() {
  const { user, refreshSession } = useSession();
  const { refreshTick } = useAdminShell();
  const copy = ptBR.admin.modules;
  const canRead = hasPermission(user, PERMISSIONS.ORGANIZATION_READ);
  const canManage = hasPermission(user, PERMISSIONS.ORGANIZATION_MANAGE_MODULES);

  const loader = useCallback((signal?: AbortSignal) => modulesApi.list(signal), []);
  const modules = useApiResource(loader, [refreshTick], canRead);

  const [draft, setDraft] = useState<Partial<Record<ModuleKey, boolean>>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const serverState = useMemo(() => {
    const map = new Map<ModuleKey, boolean>();
    for (const mod of modules.data?.modules ?? []) map.set(mod.moduleKey, mod.enabled);
    return map;
  }, [modules.data]);

  const effective = (key: ModuleKey) => draft[key] ?? serverState.get(key) ?? false;
  const changes = (Object.keys(draft) as ModuleKey[]).filter((key) => draft[key] !== (serverState.get(key) ?? false));
  const toDisable = changes.filter((key) => draft[key] === false);
  const enabledCount = OPTIONAL_MODULES.filter((mod) => effective(mod.key)).length;

  const save = async () => {
    setSaveError(null);
    const parsed = UpdateOrganizationModulesSchema.safeParse({
      modules: changes.map((moduleKey) => ({ moduleKey, enabled: Boolean(draft[moduleKey]) })),
    });
    if (!parsed.success) {
      setSaveError(Object.values(zodFieldErrors(parsed.error))[0] ?? ptBR.errors.validationFailed);
      setConfirmOpen(false);
      return;
    }
    setSaving(true);
    try {
      const updated = await modulesApi.update(parsed.data);
      modules.setData(updated);
      setDraft({});
      setConfirmOpen(false);
      setNotice(copy.savedNotice);
      await refreshSession({ silent: true });
    } catch (err) {
      setSaveError(apiErrorFeedback(err).message);
      setConfirmOpen(false);
    } finally {
      setSaving(false);
    }
  };

  if (!canRead) return <AdminAccessDenied permission={PERMISSIONS.ORGANIZATION_READ} />;

  const moduleName = (key: ModuleKey) => MODULE_CATALOG.find((mod) => mod.key === key)?.name ?? key;

  return (
    <>
      <AdminPageHeader
        title={ptBR.admin.nav.organization}
        actions={
          <Button
            variant="secondary"
            leftIcon={<RefreshIcon size={15} />}
            onClick={() => {
              setDraft({});
              void modules.reload();
            }}
            disabled={modules.loading || saving}
          >
            {ptBR.orgUnits.actions.refresh}
          </Button>
        }
      />
      <AcademyTabs />

      {notice && <AdminNoticeCard message={notice} onDismiss={() => setNotice(null)} />}

      {modules.loading && !modules.data ? (
        <AdminLoadingState />
      ) : modules.error ? (
        <AdminErrorState error={modules.error} onRetry={() => void modules.reload()} />
      ) : (
        <BandCard>
          <FocusCard
            eyebrow={copy.focusEyebrow}
            title={fillTemplate(copy.focusCount, { enabled: enabledCount, total: OPTIONAL_MODULES.length })}
            subtitle={
              canManage
                ? changes.length > 0
                  ? fillTemplate(copy.pendingCount, { count: changes.length })
                  : copy.pendingNone
                : copy.readOnlyHint
            }
            icon={<LayersIcon size={18} />}
            action={
              canManage && changes.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  <Button variant="focus-ghost" size="sm" onClick={() => setDraft({})} disabled={saving}>
                    {copy.discard}
                  </Button>
                  <Button
                    variant="focus-light"
                    size="sm"
                    loading={saving}
                    onClick={() => (toDisable.length > 0 ? setConfirmOpen(true) : void save())}
                    data-testid="save-modules"
                  >
                    {saving ? copy.saving : copy.save}
                  </Button>
                </div>
              ) : undefined
            }
          />

          {saveError && <FormAlert message={saveError} />}

          <InnerCard className="flex items-start gap-3" data-testid="modules-base">
            <span className="mt-0.5 text-[var(--shapeiro-ink-muted)]"><LockIcon size={16} /></span>
            <div className="min-w-0">
              <h3 className="font-display text-[15px] font-semibold text-[var(--shapeiro-ink)]">{copy.baseTitle}</h3>
              <p className="mt-1 text-[13px] text-[var(--shapeiro-ink-soft)]">{BASE_MODULES.map((m) => m.name).join(' · ')}</p>
              <p className="mt-1 text-[12px] text-[var(--shapeiro-ink-muted)]">{copy.baseHint}</p>
            </div>
          </InnerCard>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {OPTIONAL_MODULES.map((mod) => {
              const isEnabled = effective(mod.key);
              const changed = changes.includes(mod.key);
              return (
                <InnerCard key={mod.key} className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <h3 className="font-display text-[15px] font-semibold text-[var(--shapeiro-ink)]">{mod.name}</h3>
                    <p className="mt-1 text-[12px] text-[var(--shapeiro-ink-muted)]">{mod.description}</p>
                    <div className="mt-3">
                      <StatusPill tone={changed ? 'urgent' : isEnabled ? 'positive' : 'neutral'}>
                        {isEnabled ? copy.enabled : copy.disabled}
                      </StatusPill>
                    </div>
                  </div>
                  <Switch
                    checked={isEnabled}
                    disabled={!canManage || saving}
                    label={fillTemplate(copy.toggleAria, { name: mod.name })}
                    onCheckedChange={(next) => {
                      setSaveError(null);
                      setDraft((prev) => ({ ...prev, [mod.key]: next }));
                    }}
                  />
                </InnerCard>
              );
            })}
          </div>
        </BandCard>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title={fillTemplate(copy.confirmTitle, { count: toDisable.length })}
        description={fillTemplate(copy.confirmDescription, { names: toDisable.map(moduleName).join(', ') })}
        confirmLabel={saving ? copy.saving : copy.confirmAction}
        cancelLabel={ptBR.common.cancel}
        tone="danger"
        loading={saving}
        onConfirm={() => void save()}
        onCancel={() => {
          if (!saving) setConfirmOpen(false);
        }}
      />
    </>
  );
}
