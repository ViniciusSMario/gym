'use client';

import { useState } from 'react';
import type { FormEvent } from 'react';
import { CreateUserSchema, MODALITY_CATEGORY_LABELS, ModalityCategorySchema, PERMISSIONS, UpdateUserSchema, UserStatusSchema, normalizeCref } from '@shapeiro/contracts';
import type { CreateUserInput, ModalityCategory, Role, UpdateUserInput, User, UserStatus } from '@shapeiro/contracts';
import { Button, Drawer, Input, Select } from '@shapeiro/ui';
import { ptBR } from '../../i18n';
import { usersApi } from '../../lib/api';
import { apiErrorFeedback, zodFieldErrors } from '../../lib/form-errors';
import type { FieldErrors } from '../../lib/form-errors';
import { hasPermission } from '../../lib/permissions';
import { useSession } from '../session-provider';
import { AccessCredentialsCard } from '../turnstile/access-credentials-card';
import { FormAlert } from './form-alert';

const FORM_ID = 'user-form';
const USER_STATUS_OPTIONS = UserStatusSchema.options;

interface UserFormDrawerProps {
  open: boolean;
  /** Ausente = criação. */
  user: User | null;
  /** Usuário autenticado: não pode alterar o próprio perfil/situação/unidades. */
  currentUserId: string;
  roles: Role[] | null;
  rolesError: string | null;
  onClose: () => void;
  onSaved: (mode: 'create' | 'edit', user: User) => void;
}

export function UserFormDrawer(props: UserFormDrawerProps) {
  const { open, user, onClose } = props;
  const [submitting, setSubmitting] = useState(false);
  const copy = ptBR.admin.users;
  const isEdit = user !== null;
  const { user: me } = useSession();

  const handleClose = () => {
    if (!submitting) onClose();
  };

  return (
    <Drawer
      open={open}
      title={isEdit ? copy.editDrawerTitle : copy.createDrawerTitle}
      closeLabel={ptBR.common.close}
      onClose={handleClose}
      footer={
        <>
          <Button variant="secondary" onClick={handleClose} disabled={submitting}>
            {ptBR.common.cancel}
          </Button>
          <Button type="submit" form={FORM_ID} variant="primary" loading={submitting} data-testid="user-form-submit">
            {submitting ? copy.submitting : isEdit ? copy.submitEdit : copy.submitCreate}
          </Button>
        </>
      }
    >
      <UserForm key={user?.id ?? 'new'} {...props} setSubmitting={setSubmitting} />
      {/* Fora do formulário: cadastrar rosto não pode enviar o cadastro junto */}
      {user && user.status === 'ACTIVE' && hasPermission(me, PERMISSIONS.ACCESS_CHECKIN) && <div className="-mx-5 mt-4"><AccessCredentialsCard kind="user" personId={user.id} canEdit={hasPermission(me, PERMISSIONS.USERS_UPDATE)} onNotice={() => undefined} /></div>}
    </Drawer>
  );
}

function UserForm({
  user,
  currentUserId,
  roles,
  rolesError,
  onSaved,
  setSubmitting,
}: UserFormDrawerProps & { setSubmitting: (value: boolean) => void }) {
  const copy = ptBR.admin.users;
  const isEdit = user !== null;
  const isSelf = user?.id === currentUserId;

  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [roleId, setRoleId] = useState(user?.roleId ?? '');
  const [status, setStatus] = useState<UserStatus>(user?.status ?? 'ACTIVE');
  const [specialties, setSpecialties] = useState<ModalityCategory[]>(user?.specialties ?? []);
  const [cref, setCref] = useState(user?.crefNumber ?? '');
  const crefValue = (): string | null | 'invalid' => (cref.trim() ? normalizeCref(cref) ?? 'invalid' : null);
  const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const orNull = (value: string) => (value.trim() ? value.trim() : null);

  const buildCreate = (): CreateUserInput => ({
    fullName: fullName.trim(),
    ...(displayName.trim() ? { displayName: displayName.trim() } : {}),
    email: email.trim().toLowerCase(),
    password,
    ...(phone.trim() ? { phone: phone.trim() } : {}),
    roleId,
    status,
    // Academia única (ADR-007): toda a equipe acessa a academia
    allUnitsAccess: true,
    unitIds: [],
    specialties,
    ...(crefValue() ? { crefNumber: crefValue() as string } : {}),
  });

  const buildUpdate = (current: User): UpdateUserInput => {
    const payload: UpdateUserInput = {};
    if (fullName.trim() !== current.fullName) payload.fullName = fullName.trim();
    if (orNull(displayName) !== current.displayName) payload.displayName = orNull(displayName);
    const nextEmail = email.trim().toLowerCase();
    if (nextEmail !== current.email) payload.email = nextEmail;
    if (orNull(phone) !== current.phone) payload.phone = orNull(phone);
    if (password) payload.password = password;
    if (!sameList(specialties, current.specialties)) payload.specialties = specialties;
    if (crefValue() !== current.crefNumber) payload.crefNumber = crefValue() as string | null;
    if (!isSelf) {
      if (roleId !== current.roleId) payload.roleId = roleId;
      if (status !== current.status) payload.status = status;
      // Cadastros antigos com acesso restrito passam a acessar a academia
      if (!current.allUnitsAccess) { payload.allUnitsAccess = true; payload.unitIds = []; }
    }
    return payload;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    setFieldErrors({});
    if (crefValue() === 'invalid') {
      setFieldErrors({ crefNumber: copy.crefInvalid });
      setFormError(ptBR.errors.validationFailed);
      return;
    }

    const parsed = isEdit ? UpdateUserSchema.safeParse(buildUpdate(user)) : CreateUserSchema.safeParse(buildCreate());
    if (!parsed.success) {
      setFieldErrors(zodFieldErrors(parsed.error));
      setFormError(ptBR.errors.validationFailed);
      return;
    }
    if (isEdit && Object.keys(parsed.data).length === 0) {
      setFormError(copy.noChanges);
      return;
    }

    setSubmitting(true);
    try {
      const saved = isEdit
        ? await usersApi.update(user.id, parsed.data as UpdateUserInput)
        : await usersApi.create(parsed.data as CreateUserInput);
      onSaved(isEdit ? 'edit' : 'create', saved);
    } catch (err) {
      const feedback = apiErrorFeedback(err);
      setFormError(feedback.message);
      setFieldErrors(feedback.fieldErrors);
    } finally {
      setSubmitting(false);
    }
  };

  const accessLocked = isSelf;

  return (
    <form id={FORM_ID} onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
      {formError && <FormAlert message={formError} />}
      {rolesError && <FormAlert message={rolesError} />}

      <Input
        label={copy.fields.fullName}
        value={fullName}
        onChange={(event) => setFullName(event.target.value)}
        error={fieldErrors.fullName}
        autoComplete="off"
        required
        autoFocus
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Input
          label={copy.fields.displayName}
          value={displayName}
          onChange={(event) => setDisplayName(event.target.value)}
          error={fieldErrors.displayName}
          autoComplete="off"
        />
        <Input
          type="tel"
          label={copy.fields.phone}
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          error={fieldErrors.phone}
          autoComplete="off"
        />
      </div>
      <Input
        type="email"
        label={copy.fields.email}
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        error={fieldErrors.email}
        autoComplete="off"
        required
      />
      <Input
        type="password"
        label={isEdit ? copy.fields.newPassword : copy.fields.password}
        hint={isEdit ? copy.newPasswordHint : copy.passwordHint}
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        error={fieldErrors.password}
        autoComplete="new-password"
        required={!isEdit}
      />

      <fieldset className="flex flex-col gap-3 border-t border-[var(--shapeiro-border)] pt-4" data-testid="user-specialties">
        <legend className="mb-1 text-[13px] font-medium text-[var(--shapeiro-ink-soft)]">{copy.teachingTitle}</legend>
        <p className="-mt-1 text-[12px] text-[var(--shapeiro-ink-muted)]">{copy.teachingHint}</p>
        <div className="flex flex-wrap gap-1.5">
          {ModalityCategorySchema.options.filter((c) => c !== 'CUSTOM').map((c) => {
            const on = specialties.includes(c);
            return (
              <button key={c} type="button" aria-pressed={on} data-testid={`specialty-${c}`}
                onClick={() => setSpecialties((list) => (on ? list.filter((x) => x !== c) : [...list, c]))}
                className={`h-8 rounded-full px-3 text-[12px] font-medium transition-colors ${on
                  ? 'bg-[var(--shapeiro-ink)] text-[var(--shapeiro-card)]' : 'border border-[var(--shapeiro-border)] text-[var(--shapeiro-ink-soft)] hover:bg-[var(--shapeiro-hover)]'}`}>
                {MODALITY_CATEGORY_LABELS[c]}
              </button>
            );
          })}
        </div>
        <Input label={copy.fields.cref} hint={copy.crefHint} value={cref} placeholder="012345-G/SP" error={fieldErrors.crefNumber}
          onChange={(event) => setCref(event.target.value)} onBlur={() => { const n = normalizeCref(cref); if (n) setCref(n); }}
          autoComplete="off" data-testid="user-cref" />
      </fieldset>

      <div className="flex flex-col gap-4 border-t border-[var(--shapeiro-border)] pt-4">
        {accessLocked && <p className="text-[12px] text-[var(--shapeiro-ink-muted)]">{copy.selfLockedHint}</p>}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select
            label={copy.fields.role}
            value={roleId}
            onChange={(event) => setRoleId(event.target.value)}
            error={fieldErrors.roleId}
            disabled={accessLocked || !roles}
            required
          >
            <option value="">{copy.selectRole}</option>
            {(roles ?? []).map((role) => (
              <option key={role.id} value={role.id}>
                {role.name}
              </option>
            ))}
          </Select>
          <Select
            label={copy.fields.status}
            value={status}
            onChange={(event) => setStatus(event.target.value as UserStatus)}
            error={fieldErrors.status}
            disabled={accessLocked}
          >
            {USER_STATUS_OPTIONS.map((value) => (
              <option key={value} value={value}>
                {copy.status[value]}
              </option>
            ))}
          </Select>
        </div>

      </div>
    </form>
  );
}
