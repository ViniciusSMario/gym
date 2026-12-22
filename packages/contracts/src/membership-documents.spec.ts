import { describe, expect, it } from 'vitest';
import { certificateSituation } from './medical-certificate';
import {
  CONTRACT_VARIABLES, contractBlocks, contractGaps, DEFAULT_CONTRACT_BODY, DEFAULT_CONTRACT_TITLE, PaperContractSchema, SaveContractModelSchema, SignMemberContractSchema,
} from './membership-contract';
import { renderTemplate, unknownVariables } from './whatsapp';

describe('contrato de adesão', () => {
  it('o modelo de partida usa só campos que existem e, preenchido, não sobra nenhuma chave', () => {
    expect(unknownVariables(DEFAULT_CONTRACT_BODY, CONTRACT_VARIABLES)).toEqual([]);
    const values = Object.fromEntries(CONTRACT_VARIABLES.map((v) => [v, 'x']));
    expect(renderTemplate(DEFAULT_CONTRACT_BODY, values)).not.toMatch(/[{}]/);
    expect(SaveContractModelSchema.safeParse({ title: DEFAULT_CONTRACT_TITLE, body: DEFAULT_CONTRACT_BODY }).success).toBe(true);
  });

  it('avisa os trechos que a academia ainda precisa escrever e recusa campo que não existe', () => {
    expect(contractGaps(DEFAULT_CONTRACT_BODY)).toHaveLength(2);
    expect(contractGaps('Art. 5º [ver] e nada mais')).toEqual([]);
    const wrong = SaveContractModelSchema.safeParse({ title: 'Contrato', body: `${'texto '.repeat(30)} {nome}` });
    expect(wrong.success ? '' : wrong.error.issues[0]!.message).toContain('{nome}');
  });

  it('separa títulos e parágrafos', () => {
    expect(contractBlocks('Início\nsegue\n\n# 1. Valor\r\nR$ 10\n\n\nFim')).toEqual([
      { kind: 'text', text: 'Início\nsegue' }, { kind: 'title', text: '1. Valor' }, { kind: 'text', text: 'R$ 10' }, { kind: 'text', text: 'Fim' },
    ]);
  });

  it('aceite exige a marcação, CPF de verdade e nome completo', () => {
    const hash = 'a'.repeat(64);
    expect(SignMemberContractSchema.parse({ hash, accepted: true, document: '529.982.247-25' }).document).toBe('52998224725');
    expect(SignMemberContractSchema.safeParse({ hash, accepted: false }).success).toBe(false);
    expect(SignMemberContractSchema.safeParse({ hash, accepted: true, document: '111.111.111-11' }).success).toBe(false);
    expect(PaperContractSchema.safeParse({ signedByName: 'Maria' }).success).toBe(false);
  });
});

describe('situação do atestado', () => {
  const today = '2026-12-22';
  const item = (status: 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED', expiresOn: string | null, sentAt = '2026-12-01T10:00:00.000Z') => ({ status, expiresOn, sentAt });
  it('aprovado em vigor manda; perto do fim avisa, a não ser que o próximo já esteja em conferência', () => {
    expect(certificateSituation([], today)).toEqual({ situation: 'MISSING', validUntil: null });
    expect(certificateSituation([item('APPROVED', '2027-06-01')], today)).toEqual({ situation: 'VALID', validUntil: '2027-06-01' });
    expect(certificateSituation([item('APPROVED', today)], today).situation).toBe('EXPIRING');
    expect(certificateSituation([item('APPROVED', '2027-01-10'), item('PENDING_REVIEW', null, '2026-12-20T10:00:00.000Z')], today).situation).toBe('VALID');
    expect(certificateSituation([item('APPROVED', '2027-06-01'), item('REJECTED', null, '2026-12-20T10:00:00.000Z')], today).situation).toBe('VALID');
  });
  it('sem aprovado em vigor, vale o último envio', () => {
    expect(certificateSituation([item('APPROVED', '2026-12-21')], today)).toEqual({ situation: 'EXPIRED', validUntil: '2026-12-21' });
    expect(certificateSituation([item('REJECTED', null), item('PENDING_REVIEW', null, '2026-12-20T10:00:00.000Z')], today).situation).toBe('PENDING');
    expect(certificateSituation([item('PENDING_REVIEW', null), item('REJECTED', null, '2026-12-20T10:00:00.000Z')], today).situation).toBe('REJECTED');
  });
});
