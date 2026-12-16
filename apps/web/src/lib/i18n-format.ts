/** Substitui marcadores `{chave}` em textos do dicionário. */
/** Troca `{chave}` pelo valor; `{chave|singular|plural}` escolhe a palavra pelo número (1 → singular). */
export function fillTemplate(template: string, values: Record<string, string | number>): string {
  return template
    .replace(/\{(\w+)\|([^|}]*)\|([^}]*)\}/g, (match, key: string, one: string, many: string) =>
      key in values ? (Number(values[key]) === 1 ? one : many) : match)
    .replace(/\{(\w+)\}/g, (match, key: string) =>
      key in values ? String(values[key]) : match,
    );
}
