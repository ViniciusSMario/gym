import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, timingSafeEqual } from 'node:crypto';

const HOUR = 3600;

/** Cada finalidade tem a própria rota e validade; a assinatura de uma não vale na outra. */
export const MEDIA_PURPOSES = {
  'exercise-media': { lifetime: 6 * HOUR },
  /** Foto de avaliação física: dado sensível, link mais curto. */
  'assessment-photo': { lifetime: HOUR },
  /** Foto, áudio ou documento que o aluno mandou no WhatsApp (muitas vezes comprovante de Pix). */
  'wa-media': { lifetime: HOUR },
  /** Atestado médico: dado de saúde, link curto. */
  'member-document': { lifetime: HOUR },
} as const;
export type MediaPurpose = keyof typeof MEDIA_PURPOSES;

/**
 * URL assinada e temporária para arquivos enviados pela academia. <img> e <video> não mandam o token
 * de acesso, então a autorização vai na própria URL (HMAC da finalidade + id + validade). A validade é
 * arredondada para a hora cheia para a mesma URL valer por um tempo e o navegador poder guardar em cache.
 */
@Injectable()
export class MediaUrlService {
  private readonly key: Buffer;

  constructor(config: ConfigService) {
    const secret = config.get<string>('JWT_ACCESS_SECRET') ?? '';
    if (secret.length < 16) throw new Error('JWT_ACCESS_SECRET ausente: necessário para assinar URLs de mídia.');
    this.key = createHmac('sha256', secret).update('shapeiro-media-url-v1').digest();
  }

  private sign(purpose: MediaPurpose, mediaId: string, exp: number): string {
    return createHmac('sha256', this.key).update(`${purpose}.${mediaId}.${exp}`).digest('base64url');
  }

  signedPath(mediaId: string, nowSeconds = Math.floor(Date.now() / 1000), purpose: MediaPurpose = 'exercise-media'): string {
    const exp = Math.ceil(nowSeconds / HOUR) * HOUR + MEDIA_PURPOSES[purpose].lifetime;
    return `/${purpose}/${encodeURIComponent(mediaId)}?exp=${exp}&sig=${this.sign(purpose, mediaId, exp)}`;
  }

  verify(mediaId: string, exp: number, sig: string, nowSeconds = Math.floor(Date.now() / 1000),
    purpose: MediaPurpose = 'exercise-media'): boolean {
    if (!Number.isInteger(exp) || exp < nowSeconds || exp > nowSeconds + MEDIA_PURPOSES[purpose].lifetime + HOUR) return false;
    const expected = Buffer.from(this.sign(purpose, mediaId, exp));
    const given = Buffer.from(sig);
    return expected.length === given.length && timingSafeEqual(expected, given);
  }
}
