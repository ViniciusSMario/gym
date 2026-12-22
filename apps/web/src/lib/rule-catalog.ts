import type { BusinessRuleKey } from '@shapeiro/contracts';

export type RuleSection = 'access' | 'dates' | 'sale' | 'freeze' | 'cancel' | 'members' | 'cash' | 'followup' | 'agenda';

export type RuleControl =
  | { type: 'boolean' }
  | { type: 'number'; min: number; max: number; suffix?: string }
  | { type: 'percent' }
  | { type: 'money' }
  | { type: 'time' }
  | { type: 'enum'; options: Array<{ value: string; label: string }> }
  | { type: 'fields' }
  | { type: 'reasons' };

export interface RuleDefinition {
  key: BusinessRuleKey;
  section: RuleSection;
  label: string;
  help: string;
  control: RuleControl;
}

/**
 * Regras que o sistema já aplica hoje, na ordem em que aparecem na tela.
 * Regras de unidade (academia única, ADR-007) e de módulos que ainda não existem (troca de plano, transferência)
 * ficam fora da tela até o módulo chegar, para nenhuma opção parecer funcionar sem funcionar.
 */
export const RULE_CATALOG: RuleDefinition[] = [
  { key: 'accessGraceDays', section: 'access', label: 'Dias de tolerância após o vencimento', help: 'Nesse prazo o aluno entra com aviso "em tolerância"; depois fica inadimplente.', control: { type: 'number', min: 0, max: 60, suffix: 'dias' } },
  { key: 'manualOverrideEnabled', section: 'access', label: 'Recepção pode liberar a entrada manualmente', help: 'Sempre com motivo, registrado na auditoria.', control: { type: 'boolean' } },
  { key: 'manualOverrideMaxPer30Days', section: 'access', label: 'Liberações manuais por aluno a cada 30 dias', help: 'Acima disso, só o gerente ou o dono libera.', control: { type: 'number', min: 0, max: 30, suffix: 'vezes' } },
  { key: 'requireValidMedicalCertificate', section: 'access', label: 'Exigir atestado médico válido para entrar', help: 'Atestado vencido ou ausente bloqueia a entrada. O aluno manda pelo app e a equipe aprova; a recepção também pode guardar na ficha.', control: { type: 'boolean' } },
  { key: 'requireSignedContract', section: 'access', label: 'Exigir contrato assinado para entrar', help: 'Contrato pendente bloqueia a entrada. O aluno aceita no app ou assina no papel, na recepção. Diária não precisa.', control: { type: 'boolean' } },

  { key: 'workoutRequiresCheckIn', section: 'access', label: 'Aluno só registra o treino depois do check-in', help: 'No app, a ficha continua visível, mas marcar as séries exige a entrada do dia (recepção ou catraca). O professor registra sempre. Não vale para resultado de WOD.', control: { type: 'boolean' } },
  { key: 'turnstileReentryMinutes', section: 'access', label: 'Catraca: saiu e voltou conta uma entrada só', help: 'Quem passa de novo dentro desse tempo entra, mas não conta outro check-in. Zero conta todas.', control: { type: 'number', min: 0, max: 240, suffix: 'min' } },
  { key: 'turnstileForgetDays', section: 'access', label: 'Catraca: apagar rosto e cartão de quem saiu depois de', help: 'Conta do fim do último plano. Quem sai da equipe perde na hora.', control: { type: 'number', min: 1, max: 730, suffix: 'dias' } },

  { key: 'expirySecondOfDay', section: 'dates', label: 'O vencimento vale até', help: 'Horário do dia de vencimento até quando o aluno ainda entra.', control: { type: 'time' } },
  { key: 'clampBillingDayToMonthEnd', section: 'dates', label: 'Dia 29, 30 ou 31 vira o último dia em mês curto', help: 'Desligado, o vencimento passa para o começo do mês seguinte.', control: { type: 'boolean' } },
  { key: 'subscriptionStartPolicy', section: 'dates', label: 'Início do plano', help: 'Data em que o plano vendido começa a contar.', control: { type: 'enum', options: [{ value: 'SALE_DATE', label: 'No dia da venda' }, { value: 'CUSTOM_DATE', label: 'Recepção escolhe a data' }] } },

  { key: 'receptionMaxDiscountPercent', section: 'sale', label: 'Desconto máximo que a recepção dá sozinha', help: 'Acima disso a venda fica aguardando o gerente ou o dono. Isenção de matrícula conta como desconto.', control: { type: 'percent' } },
  { key: 'defaultSignatureMethod', section: 'sale', label: 'Forma de aceite do contrato', help: 'Registrada no contrato gerado na venda.', control: { type: 'enum', options: [
    { value: 'DIGITAL_ACCEPTANCE', label: 'Aceite digital na recepção' }, { value: 'TYPED_SIGNATURE', label: 'Assinatura digitada' },
    { value: 'DRAWN_SIGNATURE', label: 'Assinatura desenhada' }, { value: 'IN_PERSON_PAPER', label: 'Papel assinado na recepção' },
    { value: 'EXTERNAL_PROVIDER', label: 'Plataforma externa de assinatura' },
  ] } },

  { key: 'freezeMaxDaysPerYear', section: 'freeze', label: 'Dias de congelamento por ano', help: 'Contados a partir do início do plano. Plano com limite próprio usa o do plano.', control: { type: 'number', min: 0, max: 365, suffix: 'dias' } },
  { key: 'freezeMinDaysPerRequest', section: 'freeze', label: 'Mínimo de dias por pedido', help: 'Pedidos menores só com o gerente ou o dono.', control: { type: 'number', min: 1, max: 90, suffix: 'dias' } },
  { key: 'freezeMaxRequestsPerYear', section: 'freeze', label: 'Pedidos de congelamento por ano', help: 'Descongelar antes do início não conta como pedido.', control: { type: 'number', min: 0, max: 12, suffix: 'pedidos' } },

  { key: 'accessUntilEndOfPaidPeriod', section: 'cancel', label: 'Cancelado continua entrando até o fim do período pago', help: 'Desligado, o acesso acaba no dia do cancelamento.', control: { type: 'boolean' } },
  { key: 'cancellationNoticeDays', section: 'cancel', label: 'Aviso prévio do cancelamento', help: 'Dias de acesso garantidos depois do pedido.', control: { type: 'number', min: 0, max: 90, suffix: 'dias' } },
  { key: 'earlyTerminationFeePercent', section: 'cancel', label: 'Multa por quebra de fidelidade', help: 'Percentual sobre o saldo restante do período. 0 = sem multa.', control: { type: 'percent' } },
  { key: 'renewalPricePolicy', section: 'cancel', label: 'Preço da mensalidade na renovação', help: 'A mensalidade seguinte é gerada 7 dias antes do vencimento.', control: { type: 'enum', options: [{ value: 'KEEP_CONTRACTED', label: 'Mantém o valor contratado' }, { value: 'CURRENT_PLAN_PRICE', label: 'Usa o preço atual do plano' }] } },
  { key: 'cancellationReasons', section: 'cancel', label: 'Motivos de cancelamento', help: 'Lista que a recepção escolhe ao cancelar; alimenta os relatórios de evasão.', control: { type: 'reasons' } },

  { key: 'requiredMemberFields', section: 'members', label: 'Campos obrigatórios no cadastro', help: 'O nome é sempre obrigatório.', control: { type: 'fields' } },
  { key: 'suggestPossibleDuplicateMembers', section: 'members', label: 'Perguntar "já existe?" antes de cadastrar', help: 'Procura CPF, telefone e e-mail parecidos. CPF repetido é sempre recusado.', control: { type: 'boolean' } },
  { key: 'requireGuardianForMinors', section: 'members', label: 'Menor de idade precisa de responsável legal', help: 'O contrato do menor é aceito pelo responsável.', control: { type: 'boolean' } },
  { key: 'minorAgeYears', section: 'members', label: 'Idade a partir da qual não precisa de responsável', help: 'Abaixo desta idade o aluno é tratado como menor.', control: { type: 'number', min: 1, max: 25, suffix: 'anos' } },
  { key: 'cashDrawerFloatCents', section: 'cash', label: 'Troco que fica na gaveta', help: 'O dia de cada pessoa começa com esse valor na gaveta; no "Fechar o dia" ele entra na conta do que deveria ter.', control: { type: 'money' } },
  { key: 'cashSessionPerUser', section: 'cash', label: 'Cada pessoa fecha o próprio dia', help: 'Desligado, a recepção inteira divide uma gaveta só e fecha junto.', control: { type: 'boolean' } },
  { key: 'cashDifferenceBlocksClose', section: 'cash', label: 'Dinheiro que não bate impede fechar', help: 'A recepção conta de novo ou chama o gerente; o gerente fecha mesmo com diferença.', control: { type: 'boolean' } },
  { key: 'cashDifferenceAlertsManager', section: 'cash', label: 'Avisar quando faltar ou sobrar dinheiro', help: 'O fechamento aparece em alerta no Financeiro.', control: { type: 'boolean' } },
  { key: 'closedCashReopenRequiresManager', section: 'cash', label: 'Só o gerente ou o dono reabre um dia fechado', help: 'Desligado, cada pessoa reabre o próprio dia, sempre com motivo.', control: { type: 'boolean' } },
  { key: 'dependentsUseHolderPlan', section: 'members', label: 'Dependente treina pelo plano do titular', help: 'Até o número de dependentes incluído no plano.', control: { type: 'boolean' } },
  { key: 'reassessmentIntervalDays', section: 'followup', label: 'Reavaliação física a cada', help: 'Passado esse prazo desde a última avaliação, a ficha do aluno avisa que a reavaliação venceu. Mais de 30 dias de atraso vira alerta grave.', control: { type: 'number', min: 15, max: 365, suffix: 'dias' } },
  { key: 'memberAbsenceAlertDays', section: 'followup', label: 'Aluno some depois de', help: 'Dias sem check-in nem treino registrado. No dobro do prazo o alerta fica grave.', control: { type: 'number', min: 3, max: 90, suffix: 'dias' } },
  { key: 'workoutRenewalDays', section: 'followup', label: 'Trocar o treino depois de', help: 'Tempo de uso do treino atual até a ficha sugerir montar um novo.', control: { type: 'number', min: 14, max: 365, suffix: 'dias' } },
  { key: 'classBookingWindowDays', section: 'agenda', label: 'Aluno reserva aula com até', help: 'Antecedência máxima para reservar a vaga. Mais longe que isso, a recepção não consegue reservar.', control: { type: 'number', min: 1, max: 60, suffix: 'dias' } },
  { key: 'classLateCancelMinutes', section: 'agenda', label: 'Cancelamento em cima da hora', help: 'Cancelar com menos antecedência que isso fica marcado na lista da aula. Zero desliga a marcação.', control: { type: 'number', min: 0, max: 1440, suffix: 'min' } },
  { key: 'classInstructorRequiresCref', section: 'agenda', label: 'Professor precisa de CREF', help: 'Em musculação, força, CrossFit, funcional, ginástica, natação e personal, só quem tem CREF no cadastro pode dar a aula.', control: { type: 'boolean' } },
];

export const MEMBER_FIELD_LABELS: Record<string, string> = {
  fullName: 'Nome', phone: 'Telefone', email: 'E-mail', documentNumber: 'CPF', birthDate: 'Data de nascimento',
};

export function secondsToTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
}

export function timeToSeconds(value: string): number | null {
  const match = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value);
  if (!match) return null;
  const total = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3] ?? 0);
  return total >= 0 && total <= 86399 ? total : null;
}

/** Texto curto de um valor para o padrão de fábrica e o histórico. */
export function describeRuleValue(key: string, value: unknown): string {
  const def = RULE_CATALOG.find((d) => d.key === key);
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não';
  if (!def) return JSON.stringify(value);
  switch (def.control.type) {
    case 'percent': return `${String(value).replace('.', ',')}%`;
    case 'time': return secondsToTime(Number(value));
    case 'number': return `${value}${def.control.suffix ? ` ${def.control.suffix}` : ''}`;
    case 'enum': return def.control.options.find((o) => o.value === value)?.label ?? String(value);
    case 'fields': return (value as string[]).map((f) => MEMBER_FIELD_LABELS[f] ?? f).join(', ');
    case 'reasons': return `${(value as unknown[]).length} motivo(s)`;
    default: return String(value);
  }
}
