import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcryptjs';

const MIN_BCRYPT_ROUNDS = 12;

@Injectable()
export class PasswordService {
  private readonly saltRounds: number;
  private dummyHashCache: string | null = null;

  constructor(private readonly configService?: ConfigService) {
    const configured = Number(
      this.configService?.get<string>('BCRYPT_SALT_ROUNDS') ??
        process.env.BCRYPT_SALT_ROUNDS ??
        MIN_BCRYPT_ROUNDS,
    );
    this.saltRounds =
      Number.isInteger(configured) && configured >= MIN_BCRYPT_ROUNDS
        ? configured
        : MIN_BCRYPT_ROUNDS;
  }

  getCostFactor(): number {
    return this.saltRounds;
  }

  async hash(plainPassword: string): Promise<string> {
    return bcrypt.hash(plainPassword, this.saltRounds);
  }

  async verify(plainPassword: string, passwordHash: string): Promise<boolean> {
    if (!plainPassword || !passwordHash) {
      return false;
    }
    return bcrypt.compare(plainPassword, passwordHash);
  }

  /**
   * Executa verificação contra um hash fictício quando o usuário não existe,
   * reduzindo diferença de tempo de resposta (mitigação contra enumeração).
   */
  async verifyDummy(plainPassword: string): Promise<void> {
    if (!this.dummyHashCache) {
      this.dummyHashCache = await bcrypt.hash('shapeiro-dummy-timing-guard', this.saltRounds);
    }
    await bcrypt.compare(plainPassword, this.dummyHashCache);
  }
}
