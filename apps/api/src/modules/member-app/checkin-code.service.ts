import { createHmac, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { CHECKIN_CODE_TTL_SECONDS } from '@shapeiro/contracts';
import { TokenService } from '../auth/token.service';

const PREFIX = 'PFC1';

/**
 * QR de check-in do app: `PFC1.<aluno>.<expira>.<assinatura>`. Vale 60 s e só na academia do
 * aluno (a assinatura inclui a academia). A recepção lê e segue o fluxo normal de check-in.
 */
@Injectable()
export class CheckinCodeService {
  constructor(private readonly tokens: TokenService) {}

  private sign(organizationId: string, memberId: string, exp: number): string {
    return createHmac('sha256', this.tokens.derivedSecret('checkin-code')).update(`${organizationId}.${memberId}.${exp}`)
      .digest('base64url').slice(0, 32);
  }

  issue(organizationId: string, memberId: string, now = Date.now()): { code: string; expiresAt: Date } {
    const exp = Math.floor(now / 1000) + CHECKIN_CODE_TTL_SECONDS;
    return { code: `${PREFIX}.${memberId}.${exp}.${this.sign(organizationId, memberId, exp)}`, expiresAt: new Date(exp * 1000) };
  }

  /** Devolve o aluno se o código for desta academia e estiver no prazo; senão null. */
  verify(organizationId: string, code: string, now = Date.now()): string | null {
    const parts = code.trim().split('.');
    if (parts.length !== 4 || parts[0] !== PREFIX) return null;
    const [, memberId, expText, sig] = parts as [string, string, string, string];
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(memberId) || !/^\d{10}$/.test(expText)) return null;
    const exp = Number(expText);
    const nowSec = Math.floor(now / 1000);
    if (exp < nowSec || exp > nowSec + CHECKIN_CODE_TTL_SECONDS + 5) return null;
    const expected = Buffer.from(this.sign(organizationId, memberId, exp));
    const given = Buffer.from(sig);
    return expected.length === given.length && timingSafeEqual(expected, given) ? memberId : null;
  }
}
