/** Descobre o que é cada coluna da planilha pelo título, porque cada sistema exporta com um nome. */
import type { MemberImportField, MemberImportRow } from '@shapeiro/contracts';
import type { SheetRow } from './spreadsheet';

/** Títulos comuns, sem acento nem maiúscula. O primeiro é o do nosso modelo. */
export const IMPORT_ALIASES: Record<MemberImportField, string[]> = {
  fullName: ['nome completo', 'nome', 'aluno', 'nome do aluno', 'nome aluno', 'cliente', 'nome do cliente', 'nome cliente', 'name'],
  phone: ['telefone', 'telefone whatsapp', 'celular', 'whatsapp', 'fone', 'tel', 'telefone celular', 'celular whatsapp', 'telefone 1', 'telefone principal', 'contato', 'telefones'],
  email: ['e mail', 'email', 'e mail principal'],
  documentNumber: ['cpf', 'cpf cnpj', 'cpf do aluno', 'documento', 'n cpf', 'numero cpf'],
  birthDate: ['nascimento', 'data de nascimento', 'data nascimento', 'dt nascimento', 'dt nasc', 'data nasc', 'aniversario'],
  gender: ['sexo', 'genero'],
  registrationCode: ['codigo', 'matricula', 'cod', 'id', 'codigo do aluno', 'numero da matricula', 'n matricula', 'codigo cliente', 'cod cliente'],
  memberSince: ['aluno desde', 'cliente desde', 'data de cadastro', 'data cadastro', 'dt cadastro', 'cadastrado em', 'data da matricula', 'data de matricula', 'data matricula', 'desde'],
  planName: ['plano', 'nome do plano', 'plano atual', 'contrato', 'pacote', 'modalidade', 'tipo de plano', 'plano contratado'],
  dueDate: ['vencimento', 'data de vencimento', 'data vencimento', 'dt vencimento', 'proximo vencimento', 'dia de vencimento', 'dia vencimento', 'vence em', 'validade', 'fim do contrato', 'data fim', 'vencimento do plano', 'fim do plano'],
  price: ['valor', 'valor mensal', 'mensalidade', 'preco', 'valor do plano', 'valor plano', 'valor da mensalidade', 'valor mensalidade', 'valor pago'],
  situation: ['situacao', 'status', 'situacao do aluno', 'status do aluno', 'situacao do contrato', 'status contrato', 'ativo'],
  legalGuardianName: ['responsavel', 'nome do responsavel', 'nome responsavel', 'responsavel legal', 'responsavel financeiro'],
  legalGuardianPhone: ['telefone do responsavel', 'telefone responsavel', 'celular do responsavel', 'celular responsavel', 'contato do responsavel', 'responsavel telefone'],
  emergencyContactName: ['contato de emergencia', 'contato emergencia', 'nome emergencia', 'nome contato emergencia'],
  emergencyContactPhone: ['telefone de emergencia', 'telefone emergencia', 'tel emergencia', 'fone emergencia', 'telefone contato emergencia', 'celular emergencia'],
  addressLine1: ['endereco', 'endereco completo', 'logradouro', 'rua'],
  neighborhood: ['bairro'],
  city: ['cidade', 'municipio'],
  state: ['estado', 'uf'],
  postalCode: ['cep'],
  notes: ['observacoes', 'observacao', 'obs', 'anotacoes'],
};

export const foldHeader = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Igual vale 100; o título que contém o nome conhecido vale o tamanho do nome (o mais específico ganha). */
function score(header: string, alias: string): number {
  if (header === alias) return 100;
  return alias.length >= 4 && ` ${header} `.includes(` ${alias} `) ? alias.length : 0;
}

export type ColumnMap = Partial<Record<MemberImportField, number>>;

export function guessColumns(headers: string[]): ColumnMap {
  const options: Array<{ field: MemberImportField; column: number; points: number; order: number }> = [];
  headers.forEach((raw, column) => {
    const header = foldHeader(raw);
    if (!header) return;
    let best: { field: MemberImportField; points: number; order: number } | null = null;
    for (const [field, aliases] of Object.entries(IMPORT_ALIASES) as Array<[MemberImportField, string[]]>) {
      aliases.forEach((alias, order) => {
        const points = score(header, alias);
        if (points > (best?.points ?? 0)) best = { field, points, order };
      });
    }
    if (best) options.push({ column, ...(best as { field: MemberImportField; points: number; order: number }) });
  });
  const map: ColumnMap = {};
  for (const o of options.sort((a, b) => b.points - a.points || a.order - b.order || a.column - b.column)) {
    if (map[o.field] === undefined) map[o.field] = o.column;
  }
  return map;
}

export interface ParsedSheet { headers: string[]; rows: SheetRow[] }

/** O cabeçalho é a linha, entre as primeiras, com mais títulos conhecidos (relatório costuma ter nome da academia em cima). */
export function splitHeader(sheet: SheetRow[]): ParsedSheet {
  let best = 0; let bestCount = 0;
  sheet.slice(0, 15).forEach((row, i) => {
    const count = Object.keys(guessColumns(row.cells)).length;
    if (count > bestCount) { best = i; bestCount = count; }
  });
  return { headers: sheet[best]?.cells ?? [], rows: sheet.slice(best + 1) };
}

export function toImportRows(rows: SheetRow[], map: ColumnMap): MemberImportRow[] {
  const columns = Object.entries(map) as Array<[MemberImportField, number]>;
  return rows.map((row) => {
    const cells: MemberImportRow['cells'] = {};
    for (const [field, column] of columns) {
      const value = row.cells[column];
      if (value) cells[field] = value.slice(0, 2000);
    }
    return { line: row.line, cells };
  }).filter((row) => Object.keys(row.cells).length > 0); // linha só com coluna que não usamos (total, rodapé)
}
