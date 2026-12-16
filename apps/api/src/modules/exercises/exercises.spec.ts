import { EXERCISE_MEDIA_TYPES } from '@shapeiro/contracts';
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LocalStorageService } from '../storage/local-storage.service';
import { sniffMediaType } from '../storage/media-signature';
import { MediaUrlService } from '../storage/media-url.service';
import { readCatalog, searchTextOf } from './exercise-catalog';

const config = (values: Record<string, string>) => ({ get: (key: string) => values[key] }) as never;

describe('Biblioteca de exercícios — utilitários', () => {
  it('reconhece o formato pelos primeiros bytes, não pelo nome', () => {
    const pad = (head: number[] | string) => Buffer.concat([typeof head === 'string' ? Buffer.from(head, 'latin1') : Buffer.from(head), Buffer.alloc(16)]);
    expect(sniffMediaType(pad([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffMediaType(pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('image/png');
    expect(sniffMediaType(pad('GIF89a'))).toBe('image/gif');
    expect(sniffMediaType(pad('RIFF\0\0\0\0WEBP'))).toBe('image/webp');
    expect(sniffMediaType(pad('\0\0\0\x18ftypmp42'))).toBe('video/mp4');
    expect(sniffMediaType(pad([0x1a, 0x45, 0xdf, 0xa3]))).toBe('video/webm');
    expect(sniffMediaType(pad('<svg xmlns='))).toBeNull();
    expect(sniffMediaType(Buffer.from('GIF'))).toBeNull();
    for (const mime of ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'video/mp4', 'video/webm']) {
      expect(EXERCISE_MEDIA_TYPES).toHaveProperty(mime);
    }
  });

  it('URL de mídia assinada: vale até expirar, recusa assinatura trocada ou validade longa demais', () => {
    const urls = new MediaUrlService(config({ JWT_ACCESS_SECRET: 'x'.repeat(40) }));
    const now = 1_800_001_000; // meio da hora: a URL não muda nos próximos minutos
    const params = new URLSearchParams(urls.signedPath('media_1', now).split('?')[1]);
    const exp = Number(params.get('exp'));
    const sig = params.get('sig')!;
    expect(exp % 3600).toBe(0);
    expect(urls.verify('media_1', exp, sig, now)).toBe(true);
    expect(urls.signedPath('media_1', now + 60)).toBe(urls.signedPath('media_1', now)); // estável na mesma hora (cache)
    expect(urls.verify('media_2', exp, sig, now)).toBe(false);
    expect(urls.verify('media_1', exp + 3600, sig, now)).toBe(false);
    // A mesma assinatura não serve para outra finalidade (foto de avaliação), que tem link mais curto
    expect(urls.verify('media_1', exp, sig, now, 'assessment-photo')).toBe(false);
    const photo = new URLSearchParams(urls.signedPath('media_1', now, 'assessment-photo').split('?')[1]);
    expect(Number(photo.get('exp')) - now).toBeLessThanOrEqual(2 * 3600);
    expect(urls.verify('media_1', Number(photo.get('exp')), photo.get('sig')!, now, 'assessment-photo')).toBe(true);
    expect(urls.verify('media_1', exp, sig, exp + 1)).toBe(false);
    expect(urls.verify('media_1', now + 30 * 86400, sig, now)).toBe(false);
    expect(() => new MediaUrlService(config({}))).toThrow();
  });

  it('armazenamento local não deixa a chave sair da pasta', () => {
    const storage = new LocalStorageService(config({ STORAGE_LOCAL_DIR: '/tmp/shapeiro-storage-spec' }));
    expect(storage.pathOf('org/abc/exercises/1.png')).toBe('/tmp/shapeiro-storage-spec/org/abc/exercises/1.png');
    for (const bad of ['../etc/passwd.txt', 'org/../../x.png', '/abs/path.png', 'org/abc', 'org/a b.png']) {
      expect(() => storage.pathOf(bad)).toThrow();
    }
  });

  it('busca ignora acento e maiúsculas', () => {
    expect(searchTextOf('Elevação Pélvica', 'Hip Thrust')).toBe('elevacao pelvica hip thrust');
    expect(searchTextOf(undefined)).toBe('');
  });

  it('o catálogo é válido, sem nome repetido, e todo arquivo de mídia existe com o tamanho registrado', () => {
    const catalog = readCatalog();
    expect(catalog.length).toBeGreaterThan(250);
    expect(new Set(catalog.map((e) => e.name)).size).toBe(catalog.length);
    expect(new Set(catalog.map((e) => e.externalId)).size).toBe(catalog.length);
    const publicDir = resolve(__dirname, '../../../../web/public/exercicios');
    for (const exercise of catalog) {
      expect(exercise.credit.license).toMatch(/^CC/);
      for (const media of exercise.media) {
        const file = resolve(publicDir, media.file);
        expect(existsSync(file), media.file).toBe(true);
        expect(statSync(file).size).toBe(media.sizeBytes);
        expect(media.authors.length).toBeGreaterThan(0);
      }
    }
  });
});
