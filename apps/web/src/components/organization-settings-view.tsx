'use client';

import { useCallback, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { HexColorSchema, PERMISSIONS, UpdateOrganizationSchema } from '@shapeiro/contracts';
import type { Organization, OrganizationBranding, Unit, UpdateOrganizationInput } from '@shapeiro/contracts';
import {
  BandCard,
  BuildingIcon,
  Button,
  Drawer,
  FocusCard,
  InnerCard,
  Input,
  PencilIcon,
  Select,
} from '@shapeiro/ui';
import { ptBR } from '../i18n';
import { organizationApi, unitsApi } from '../lib/api';
import { brandAssetSrc } from '../lib/brand';
import { BrandImageError, prepareBrandImages } from '../lib/brand-images';
import { apiErrorFeedback, zodFieldErrors } from '../lib/form-errors';
import type { FieldErrors } from '../lib/form-errors';
import { hasPermission } from '../lib/permissions';
import { useApiResource } from '../lib/use-api-resource';
import { AdminNoticeCard, useAdminShell } from './admin-shell';
import { FormAlert } from './admin/form-alert';
import { AdminPageHeader } from './admin/page-header';
import { AdminAccessDenied, AdminErrorState, AdminLoadingState } from './admin/page-states';
import { useSession } from './session-provider';
import { AcademyTabs } from './admin/section-tabs';
import { AcademyContactDrawer } from './admin/academy-contact-drawer';
import { PixCard } from './admin/pix-card';

const TIMEZONES = [
  'America/Sao_Paulo',
  'America/Manaus',
  'America/Fortaleza',
  'America/Recife',
  'America/Cuiaba',
  'America/Rio_Branco',
];

type DrawerKind = 'profile' | 'branding' | null;

export function OrganizationSettingsView() {
  const { user, refreshSession } = useSession();
  const { refreshTick } = useAdminShell();
  const copy = ptBR.admin.organization;
  const canRead = hasPermission(user, PERMISSIONS.ORGANIZATION_READ);
  const canUpdate = hasPermission(user, PERMISSIONS.ORGANIZATION_UPDATE);

  const loader = useCallback((signal?: AbortSignal) => organizationApi.get(signal), []);
  const org = useApiResource(loader, [refreshTick], canRead);
  const [drawer, setDrawer] = useState<DrawerKind>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!canRead) return <AdminAccessDenied permission={PERMISSIONS.ORGANIZATION_READ} />;

  const handleSaved = async (updated: Organization, message: string = copy.savedNotice) => {
    org.setData(updated);
    setDrawer(null);
    setNotice(message);
    await refreshSession({ silent: true });
  };

  const data = org.data;

  return (
    <>
      <AdminPageHeader
        title={ptBR.admin.nav.organization}
      />
      <AcademyTabs />

      {notice && <AdminNoticeCard message={notice} onDismiss={() => setNotice(null)} />}

      {org.loading && !data ? (
        <AdminLoadingState />
      ) : org.error || !data ? (
        org.error && <AdminErrorState error={org.error} onRetry={() => void org.reload()} />
      ) : (
        <BandCard>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_1.35fr]">
            <BrandPreview organization={data} />

            <InnerCard className="flex flex-col gap-4">
              <SectionHeader
                title={copy.profileTitle}
                action={
                  canUpdate ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={<PencilIcon size={14} />}
                      onClick={() => setDrawer('profile')}
                      data-testid="edit-organization-profile"
                    >
                      {copy.editProfile}
                    </Button>
                  ) : undefined
                }
              />
              <dl className="grid grid-cols-1 gap-x-4 gap-y-3 border-t border-[var(--shapeiro-border)] pt-4 text-[13px] sm:grid-cols-2">
                <Field label={copy.fields.name} value={data.name} />
                <Field label={copy.fields.legalName} value={data.legalName} />
                <Field label={copy.fields.document} value={data.document} numeric />
              </dl>
            </InnerCard>
          </div>

          <ContactCard />
          <PixCard academyName={data.branding.brandName || data.name} />

          <InnerCard className="flex flex-col gap-4">
            <SectionHeader
              title={copy.brandingTitle}
              action={
                canUpdate ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    leftIcon={<PencilIcon size={14} />}
                    onClick={() => setDrawer('branding')}
                    data-testid="edit-organization-branding"
                  >
                    {copy.editBranding}
                  </Button>
                ) : undefined
              }
            />
            <dl className="grid grid-cols-1 gap-x-4 gap-y-3 border-t border-[var(--shapeiro-border)] pt-4 text-[13px] sm:grid-cols-3">
              <Field label={copy.fields.brandName} value={data.branding.brandName} />
              <Field label={copy.fields.portalTagline} value={data.branding.portalTagline} />
              <Field label={copy.fields.primaryColor} value={data.branding.primaryColor} swatch />
            </dl>
            <LogoField organization={data} canUpdate={canUpdate} onChanged={(updated, message) => void handleSaved(updated, message)} />
          </InnerCard>
        </BandCard>
      )}

      {data && canUpdate && (
        <>
          <ProfileDrawer
            key={`profile-${data.updatedAt}`}
            open={drawer === 'profile'}
            organization={data}
            onClose={() => setDrawer(null)}
            onSaved={(updated) => void handleSaved(updated)}
          />
          <BrandingDrawer
            key={`branding-${data.updatedAt}`}
            open={drawer === 'branding'}
            organization={data}
            onClose={() => setDrawer(null)}
            onSaved={(updated) => void handleSaved(updated)}
          />
        </>
      )}
    </>
  );
}

/** Um arquivo só: o navegador prepara a logo e o ícone quadrado, e a troca vale na hora. */
function LogoField({ organization, canUpdate, onChanged }: {
  organization: Organization; canUpdate: boolean; onChanged: (organization: Organization, message: string) => void;
}) {
  const copy = ptBR.admin.organization.logo;
  const input = useRef<HTMLInputElement>(null);
  const iconInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const logo = brandAssetSrc(organization.branding.logoUrl);
  const icon = brandAssetSrc(organization.branding.faviconUrl);

  const run = async (action: () => Promise<Organization>, message: string) => {
    setBusy(true); setError(null);
    try {
      onChanged(await action(), message);
    } catch (err) {
      setError(err instanceof BrandImageError ? copy[err.reason] : apiErrorFeedback(err).message);
    } finally {
      setBusy(false);
    }
  };
  const send = (file: File) => run(async () => {
    const images = await prepareBrandImages(file);
    await organizationApi.uploadBrandImage('logo', images.logo);
    return organizationApi.uploadBrandImage('icon', images.icon);
  }, copy.saved);
  const sendIcon = (file: File) => run(async () => organizationApi.uploadBrandImage('icon', (await prepareBrandImages(file)).icon), copy.iconSaved);
  const remove = () => run(() => organizationApi.update({ branding: { logoUrl: null, faviconUrl: null } }), copy.removed);

  return (
    <div className="flex flex-col gap-3 border-t border-[var(--shapeiro-border)] pt-4" data-testid="brand-logo-field">
      <p className="text-[12px] text-[var(--shapeiro-ink-muted)]">{copy.title}</p>
      <div className="flex flex-wrap items-center gap-4">
        {logo && (
          // eslint-disable-next-line @next/next/no-img-element -- arquivo da própria academia, servido pela API
          <img src={logo} alt={copy.previewAlt} className="h-16 w-auto max-w-[220px] rounded-[12px] border border-[var(--shapeiro-border)] bg-white object-contain p-2" />
        )}
        {icon && (
          // eslint-disable-next-line @next/next/no-img-element -- arquivo da própria academia, servido pela API
          <img src={icon} alt={copy.iconAlt} className="h-16 w-16 rounded-[14px] border border-[var(--shapeiro-border)] bg-white object-contain" />
        )}
        {canUpdate && (
          <div className="flex flex-wrap gap-2">
            <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" tabIndex={-1} aria-label={copy.send}
              data-testid="brand-logo-input"
              onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void send(file); }} />
            <Button variant="secondary" size="sm" loading={busy} onClick={() => input.current?.click()} data-testid="brand-logo-send">
              {busy ? copy.sending : logo ? copy.change : copy.send}
            </Button>
            {logo && (
              <>
                <input ref={iconInput} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" tabIndex={-1} aria-label={copy.sendIcon}
                  data-testid="brand-icon-input"
                  onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void sendIcon(file); }} />
                <Button variant="secondary" size="sm" disabled={busy} onClick={() => iconInput.current?.click()} data-testid="brand-icon-send">{copy.sendIcon}</Button>
              </>
            )}
            {(logo || icon) && (
              <Button variant="secondary" size="sm" disabled={busy} onClick={() => void remove()} data-testid="brand-logo-remove">{copy.remove}</Button>
            )}
          </div>
        )}
      </div>
      {canUpdate && <p className="text-[12px] text-[var(--shapeiro-ink-muted)]">{logo ? copy.iconHint : copy.hint}</p>}
      {error && <FormAlert message={error} />}
    </div>
  );
}

/** Endereço e contato ficam na unidade da academia (ADR-007) e aparecem no app do aluno (ADR-025). */
function ContactCard() {
  const { user, activeUnitId } = useSession();
  const a = ptBR.ops.academy;
  const canEdit = hasPermission(user, PERMISSIONS.UNITS_UPDATE);
  const loader = useCallback((signal?: AbortSignal) => unitsApi.list(signal), []);
  const units = useApiResource(loader, [], hasPermission(user, PERMISSIONS.UNITS_READ));
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  const unit: Unit | undefined = units.data?.find((u) => u.id === activeUnitId) ?? units.data?.find((u) => u.isDefault) ?? units.data?.[0];
  if (!unit) return null;
  const street = [unit.address.addressLine1, unit.address.neighborhood].filter(Boolean).join(' · ');
  const cityLine = [[unit.address.city, unit.address.state].filter(Boolean).join(' - '), unit.address.postalCode].filter(Boolean).join(' · ');
  return (
    <InnerCard className="flex flex-col gap-4" data-testid="academy-contact-card">
      <SectionHeader title={a.contactTitle} action={canEdit ? (
        <Button variant="secondary" size="sm" leftIcon={<PencilIcon size={14} />} onClick={() => { setSaved(false); setEditing(true); }} data-testid="edit-academy-contact-settings">
          {a.editContact}
        </Button>
      ) : undefined} />
      {saved && <p className="text-[13px] text-[var(--shapeiro-positive)]">{a.saved}</p>}
      <dl className="grid grid-cols-1 gap-x-4 gap-y-3 border-t border-[var(--shapeiro-border)] pt-4 text-[13px] sm:grid-cols-2 lg:grid-cols-3">
        <Field label={a.address} value={[street, cityLine].filter(Boolean).join(', ') || null} />
        <Field label={a.phone} value={unit.phone} numeric />
        <Field label={a.email} value={unit.email} />
        <Field label={a.instagram} value={unit.instagram ? `@${unit.instagram}` : null} />
        <Field label={a.openingHours} value={unit.openingHours} />
      </dl>
      <p className="text-[12px] text-[var(--shapeiro-ink-muted)]">{a.appHint}</p>
      {canEdit && (
        <AcademyContactDrawer open={editing} unit={unit} onClose={() => setEditing(false)}
          onSaved={() => { setEditing(false); setSaved(true); void units.reload(); }} />
      )}
    </InnerCard>
  );
}

function SectionHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="font-display text-[17px] font-semibold tracking-[-0.01em] text-[var(--shapeiro-ink)]">{title}</h2>
      </div>
      {action}
    </div>
  );
}

function ColorSwatch({ color }: { color: string | null | undefined }) {
  const valid = color && HexColorSchema.safeParse(color).success;
  return (
    <span
      aria-hidden="true"
      className="inline-block h-4 w-4 shrink-0 rounded-full border border-[var(--shapeiro-border-strong)]"
      style={valid ? { backgroundColor: color } : undefined}
    />
  );
}

function Field({
  label,
  value,
  numeric,
  swatch,
  breakAll,
}: {
  label: string;
  value: string | null | undefined;
  numeric?: boolean;
  swatch?: boolean;
  breakAll?: boolean;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] text-[var(--shapeiro-ink-muted)]">{label}</dt>
      <dd
        className={`mt-0.5 flex items-center gap-2 whitespace-pre-line font-medium text-[var(--shapeiro-ink)] ${numeric ? 'tabular-nums' : ''} ${breakAll ? 'break-all' : ''}`}
      >
        {swatch && value && <ColorSwatch color={value} />}
        {value || <span className="font-normal text-[var(--shapeiro-ink-muted)]">{ptBR.common.notProvided}</span>}
      </dd>
    </div>
  );
}

function BrandPreview({ organization }: { organization: Organization }) {
  const copy = ptBR.admin.organization;
  const branding = organization.branding;
  return (
    <FocusCard
      eyebrow={copy.focusEyebrow}
      title={branding.brandName || organization.name}
      subtitle={branding.portalTagline || copy.taglineFallback}
      icon={<BuildingIcon size={18} />}
    >
      <div className="flex flex-col gap-2 border-t border-[var(--shapeiro-focus-border)] pt-4">
        <p className="text-[12px] text-[var(--shapeiro-focus-muted)]">{copy.colorsLabel}</p>
        <div className="flex flex-wrap gap-2">
          <span className="inline-flex items-center gap-2 rounded-full bg-[var(--shapeiro-focus-chip)] px-3 py-1 text-[12px] text-[var(--shapeiro-focus-ink)]">
            <ColorSwatch color={branding.primaryColor} />
            {copy.colorPrimary}: {branding.primaryColor ?? copy.colorUnset}
          </span>
        </div>
      </div>
    </FocusCard>
  );
}

interface OrgDrawerProps {
  open: boolean;
  organization: Organization;
  onClose: () => void;
  onSaved: (organization: Organization) => void;
}

/** Fluxo comum: valida no cliente com o contrato e envia PATCH /organization. */
function useOrganizationSubmit(onSaved: (organization: Organization) => void) {
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const submit = async (candidate: UpdateOrganizationInput) => {
    setFormError(null);
    setFieldErrors({});
    const parsed = UpdateOrganizationSchema.safeParse(candidate);
    if (!parsed.success) {
      setFieldErrors(zodFieldErrors(parsed.error));
      setFormError(ptBR.errors.validationFailed);
      return;
    }
    const hasChanges =
      Object.keys(parsed.data).filter((key) => key !== 'branding').length > 0 ||
      Object.keys(parsed.data.branding ?? {}).length > 0;
    if (!hasChanges) {
      setFormError(ptBR.admin.organization.noChanges);
      return;
    }
    setSubmitting(true);
    try {
      onSaved(await organizationApi.update(parsed.data));
    } catch (err) {
      const feedback = apiErrorFeedback(err);
      setFormError(feedback.message);
      setFieldErrors(feedback.fieldErrors);
    } finally {
      setSubmitting(false);
    }
  };

  const reset = () => {
    setFormError(null);
    setFieldErrors({});
  };

  return { submitting, formError, fieldErrors, submit, reset };
}

function DrawerFooter({ formId, submitting, onCancel }: { formId: string; submitting: boolean; onCancel: () => void }) {
  return (
    <>
      <Button variant="secondary" onClick={onCancel} disabled={submitting}>
        {ptBR.common.cancel}
      </Button>
      <Button type="submit" form={formId} variant="primary" loading={submitting}>
        {submitting ? ptBR.admin.organization.submitting : ptBR.admin.organization.submit}
      </Button>
    </>
  );
}

const orNull = (value: string) => (value.trim() ? value.trim() : null);

function ProfileDrawer({ open, organization, onClose, onSaved }: OrgDrawerProps) {
  const copy = ptBR.admin.organization;
  const [name, setName] = useState(organization.name);
  const [legalName, setLegalName] = useState(organization.legalName ?? '');
  const [document, setDocument] = useState(organization.document ?? '');
  const [timezone, setTimezone] = useState(organization.timezone);
  const { submitting, formError, fieldErrors, submit, reset } = useOrganizationSubmit(onSaved);

  const close = () => {
    if (submitting) return;
    setName(organization.name);
    setLegalName(organization.legalName ?? '');
    setDocument(organization.document ?? '');
    setTimezone(organization.timezone);
    reset();
    onClose();
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const candidate: UpdateOrganizationInput = {};
    if (name.trim() !== organization.name) candidate.name = name.trim();
    if (orNull(legalName) !== organization.legalName) candidate.legalName = orNull(legalName);
    if (orNull(document) !== organization.document) candidate.document = orNull(document);
    if (timezone !== organization.timezone) candidate.timezone = timezone;
    void submit(candidate);
  };

  const timezones = TIMEZONES.includes(organization.timezone) ? TIMEZONES : [organization.timezone, ...TIMEZONES];

  return (
    <Drawer
      open={open}
      title={copy.profileDrawerTitle}
      closeLabel={ptBR.common.close}
      onClose={close}
      footer={<DrawerFooter formId="organization-profile-form" submitting={submitting} onCancel={close} />}
    >
      <form id="organization-profile-form" onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
        {formError && <FormAlert message={formError} />}
        <Input
          label={copy.fields.name}
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={fieldErrors.name}
          required
          autoFocus
        />
        <Input
          label={copy.fields.legalName}
          value={legalName}
          onChange={(event) => setLegalName(event.target.value)}
          error={fieldErrors.legalName}
        />
        <Input
          label={copy.fields.document}
          value={document}
          onChange={(event) => setDocument(event.target.value)}
          error={fieldErrors.document}
          inputMode="numeric"
        />
        <Select
          label={copy.fields.timezone}
          value={timezone}
          onChange={(event) => setTimezone(event.target.value)}
          error={fieldErrors.timezone}
        >
          {timezones.map((tz) => (
            <option key={tz} value={tz}>
              {tz}
            </option>
          ))}
        </Select>
      </form>
    </Drawer>
  );
}

const BRANDING_FIELDS = ['brandName', 'portalTagline', 'primaryColor'] as const satisfies ReadonlyArray<keyof OrganizationBranding>;
type BrandingTextKey = (typeof BRANDING_FIELDS)[number];

function initialBranding(branding: OrganizationBranding): Record<BrandingTextKey, string> {
  return Object.fromEntries(
    BRANDING_FIELDS.map((key) => [key, branding[key] ?? '']),
  ) as Record<BrandingTextKey, string>;
}

function BrandingDrawer({ open, organization, onClose, onSaved }: OrgDrawerProps) {
  const copy = ptBR.admin.organization;
  const [values, setValues] = useState(() => initialBranding(organization.branding));
  const { submitting, formError, fieldErrors, submit, reset } = useOrganizationSubmit(onSaved);

  const close = () => {
    if (submitting) return;
    setValues(initialBranding(organization.branding));
    reset();
    onClose();
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const branding: Record<string, string | null> = {};
    for (const key of BRANDING_FIELDS) {
      const next = orNull(values[key]);
      if (next !== (organization.branding[key] ?? null)) branding[key] = next;
    }
    void submit({ branding });
  };

  return (
    <Drawer
      open={open}
      title={copy.brandingDrawerTitle}
      closeLabel={ptBR.common.close}
      onClose={close}
      footer={<DrawerFooter formId="organization-branding-form" submitting={submitting} onCancel={close} />}
    >
      <form id="organization-branding-form" onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
        {formError && <FormAlert message={formError} />}
        {BRANDING_FIELDS.map((key, index) => (
          <Input
            key={key}
            name={key}
            label={copy.fields[key]}
            hint={copy.hints[key]}
            placeholder={key === 'primaryColor' ? '#000000' : undefined}
            value={values[key]}
            onChange={(event) => setValues((prev) => ({ ...prev, [key]: event.target.value }))}
            error={fieldErrors[`branding.${key}`]}
            autoFocus={index === 0}
            trailing={key === 'primaryColor' ? (
              <input
                type="color"
                aria-label={copy.fields.primaryColor}
                value={/^#[0-9a-f]{6}$/i.test(values.primaryColor) ? values.primaryColor : '#d95838'}
                onChange={(event) => setValues((prev) => ({ ...prev, primaryColor: event.target.value }))}
                className="h-8 w-8 cursor-pointer rounded-full border-0 bg-transparent p-0"
                data-testid="brand-color-picker"
              />
            ) : undefined}
          />
        ))}
      </form>
    </Drawer>
  );
}
