export interface UnitStatusSnapshot {
  id: string;
  isActive: boolean;
  isDefault?: boolean;
  deletedAt?: Date | null;
}

/**
 * Retorna true somente quando a organização possui exatamente 1 unidade ativa não excluída.
 * Unidades inativas ou soft-deleted não contam para multi-unidade (UNIT-04).
 */
export function computeSingleUnitMode(units: ReadonlyArray<Pick<UnitStatusSnapshot, 'isActive' | 'deletedAt'>>): boolean {
  const activeCount = units.filter((unit) => unit.isActive && !unit.deletedAt).length;
  return activeCount === 1;
}

/**
 * Resolve o ID da unidade ativa na sessão a partir da unidade solicitada (x-unit-id),
 * da unidade padrão entre as acessíveis ou da primeira unidade acessível.
 */
export function resolveActiveUnitId(
  accessibleUnits: ReadonlyArray<Pick<UnitStatusSnapshot, 'id' | 'isDefault'>>,
  requestedUnitId?: string | null,
  preferredDefaultUnitId?: string | null,
): string | null {
  if (accessibleUnits.length === 0) {
    return null;
  }

  if (requestedUnitId && accessibleUnits.some((unit) => unit.id === requestedUnitId)) {
    return requestedUnitId;
  }

  if (preferredDefaultUnitId && accessibleUnits.some((unit) => unit.id === preferredDefaultUnitId)) {
    return preferredDefaultUnitId;
  }

  const orgDefault = accessibleUnits.find((unit) => unit.isDefault);
  return orgDefault ? orgDefault.id : accessibleUnits[0]!.id;
}
