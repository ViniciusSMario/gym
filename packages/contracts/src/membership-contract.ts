/**
 * Contrato de adesão: a academia escreve um modelo com campos entre chaves, o sistema preenche com os
 * dados do aluno e ele aceita no app. O texto aceito fica guardado inteiro, com o SHA-256 dele.
 */
import { z } from 'zod';
import { EntityIdSchema, IsoDateTimeSchema } from './common';
import { ContractSignatureMethodSchema } from './contracts';
import { isValidCpf } from './documents-br';
import { unknownVariables } from './whatsapp';

export const CONTRACT_VARIABLES = [
  'aluno', 'cpf', 'nascimento', 'endereco', 'plano', 'valor', 'matricula', 'inicio', 'vencimento', 'renovacao', 'academia', 'cnpj', 'cidade', 'data',
] as const;
export type ContractVariable = (typeof CONTRACT_VARIABLES)[number];
export const CONTRACT_BODY_MIN = 100;
export const CONTRACT_BODY_MAX = 40_000;

/** Ponto de partida, sem multa nem prazo definidos: a academia ajusta e um advogado revisa antes de usar. */
export const DEFAULT_CONTRACT_TITLE = 'Contrato de adesão';
export const DEFAULT_CONTRACT_BODY = `Pelo presente contrato, {academia}, CNPJ {cnpj}, em {cidade}, aqui chamada ACADEMIA, e {aluno}, CPF {cpf}, aqui chamado(a) ALUNO(A), combinam o seguinte:

# 1. O que está sendo contratado
O(a) ALUNO(A) contrata o plano {plano}, que dá direito ao uso da academia e às modalidades incluídas nele, nos horários de funcionamento.

# 2. Valor e pagamento
O valor do plano é {valor}. Taxa de matrícula: {matricula}. Com pagamento em atraso, a entrada pode ser suspensa até a regularização.

# 3. Prazo e renovação
O plano começa em {inicio} e o período atual vai até {vencimento}. {renovacao}

# 4. Cancelamento
O(a) ALUNO(A) pode pedir o cancelamento na recepção ou pelos canais de atendimento da academia. [Descreva aqui o prazo de aviso e as condições de cancelamento da sua academia.]

# 5. Saúde
O(a) ALUNO(A) declara que informou à academia qualquer problema de saúde, lesão ou restrição a exercícios e que avisará se algo mudar. A academia pode pedir atestado médico.

# 6. Regras de uso
O(a) ALUNO(A) se compromete a seguir as orientações dos professores, usar toalha e roupa adequada, guardar os equipamentos depois do uso e respeitar os demais alunos. [Acrescente as regras da sua academia.]

# 7. Dados pessoais
A academia usa os dados do(a) ALUNO(A) para o cadastro, a cobrança, o controle de entrada e o acompanhamento do treino, e não os vende a terceiros. O(a) ALUNO(A) pode pedir acesso, correção ou exclusão dos seus dados na recepção.

{cidade}, {data}.`;

/** Colchetes que sobraram do modelo: trecho que a academia ainda precisa escrever. */
export function contractGaps(body: string): string[] {
  return [...body.matchAll(/\[[^\]\n]{8,}\]/g)].map((m) => m[0]);
}

export interface ContractBlock { kind: 'title' | 'text'; text: string }
/** Texto em blocos para a tela e a impressão: linha que começa com # é título; linha em branco separa parágrafos. */
export function contractBlocks(body: string): ContractBlock[] {
  const blocks: ContractBlock[] = [];
  let open: string[] = [];
  const flush = () => { if (open.length) blocks.push({ kind: 'text', text: open.join('\n') }); open = []; };
  for (const raw of body.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trimEnd();
    const title = /^#{1,3}\s+(.+)$/.exec(line);
    if (title) { flush(); blocks.push({ kind: 'title', text: title[1]!.trim() }); } else if (!line.trim()) flush(); else open.push(line);
  }
  flush();
  return blocks;
}

export const ContractModelSchema = z.object({
  id: EntityIdSchema, version: z.number().int().positive(), title: z.string(), body: z.string(), updatedAt: IsoDateTimeSchema,
});
export type ContractModel = z.infer<typeof ContractModelSchema>;

export const ContractModelResponseSchema = z.object({
  /** Nulo = a academia não usa contrato no sistema. */
  model: ContractModelSchema.nullable(),
  /** A regra "Exigir contrato assinado para entrar" está ligada. */
  required: z.boolean(),
  /** Alunos com plano em vigor (diária não assina contrato). */
  total: z.number().int(),
  signed: z.number().int(),
  /** Quem falta assinar, os 100 primeiros por nome. */
  pending: z.array(z.object({ memberId: EntityIdSchema, name: z.string(), planName: z.string(), hasApp: z.boolean() })),
});
export type ContractModelResponse = z.infer<typeof ContractModelResponseSchema>;

export const SaveContractModelSchema = z.object({
  title: z.string().trim().min(3, 'Dê um nome ao contrato.').max(120),
  body: z.string().trim().min(CONTRACT_BODY_MIN, 'O texto do contrato está muito curto.').max(CONTRACT_BODY_MAX, 'O texto do contrato está grande demais.'),
}).strict().superRefine((value, ctx) => {
  const wrong = unknownVariables(value.body, CONTRACT_VARIABLES);
  if (wrong.length) ctx.addIssue({ code: 'custom', path: ['body'], message: `Não existe o campo ${wrong.map((w) => `{${w}}`).join(', ')}.` });
});
export type SaveContractModelInput = z.infer<typeof SaveContractModelSchema>;

export const SignedContractSchema = z.object({
  id: EntityIdSchema, title: z.string(), body: z.string(), hash: z.string().nullable(), planName: z.string().nullable(),
  signedAt: IsoDateTimeSchema, method: ContractSignatureMethodSchema,
  signedByName: z.string().nullable(), signedByDocument: z.string().nullable(),
  /** Vale para o plano atual do aluno. */
  current: z.boolean(),
});
export type SignedContract = z.infer<typeof SignedContractSchema>;

/** NONE: sem modelo ou sem plano em vigor. DAILY: diária não assina. HOLDER: quem assina é o titular do plano. */
export const MemberContractStatusSchema = z.enum(['NONE', 'DAILY', 'HOLDER', 'PENDING', 'SIGNED']);
export const MemberContractSchema = z.object({
  status: MemberContractStatusSchema,
  required: z.boolean(),
  /** O texto já preenchido, para ler e aceitar. */
  pending: z.object({
    title: z.string(), body: z.string(), hash: z.string(), signerName: z.string(),
    /** O cadastro não tem CPF: quem assina informa. */
    needsDocument: z.boolean(),
    /** Menor de idade: assina o responsável legal. */
    needsGuardian: z.boolean(), guardianName: z.string().nullable(),
  }).nullable(),
  /** Do mais recente para o mais antigo. */
  signed: z.array(SignedContractSchema),
});
export type MemberContract = z.infer<typeof MemberContractSchema>;

const cpf = z.string().transform((v) => v.replace(/\D/g, '')).refine(isValidCpf, 'CPF inválido.');
const personName = z.string().trim().min(5, 'Escreva o nome completo.').max(160).refine((v) => /\s/.test(v), 'Escreva o nome completo.');
export const SignMemberContractSchema = z.object({
  hash: z.string().regex(/^[a-f0-9]{64}$/), accepted: z.literal(true),
  document: cpf.optional(), guardianName: personName.optional(), guardianDocument: cpf.optional(),
}).strict();
export type SignMemberContractInput = z.input<typeof SignMemberContractSchema>;

export const PaperContractSchema = z.object({ signedByName: personName, signedByDocument: cpf.optional() }).strict();
export type PaperContractInput = z.input<typeof PaperContractSchema>;
