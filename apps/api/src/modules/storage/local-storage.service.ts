import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, resolve, sep } from 'node:path';

const KEY_PATTERN = /^[a-z0-9][a-z0-9/_-]*\.[a-z0-9]{2,5}$/i;

/**
 * Armazenamento em disco (STORAGE_DRIVER=local). As chaves são geradas pelo servidor;
 * qualquer chave fora do padrão ou que escape da pasta raiz é recusada.
 */
@Injectable()
export class LocalStorageService {
  private readonly logger = new Logger(LocalStorageService.name);
  readonly root: string;

  constructor(config: ConfigService) {
    const dir = config.get<string>('STORAGE_LOCAL_DIR') || './uploads';
    this.root = isAbsolute(dir) ? dir : resolve(process.cwd(), dir);
    const driver = (config.get<string>('STORAGE_DRIVER') || 'local').toLowerCase();
    if (driver !== 'local') {
      this.logger.warn(`STORAGE_DRIVER=${driver} ainda não é suportado; os arquivos vão para ${this.root}.`);
    }
  }

  /** Caminho absoluto de uma chave, garantindo que fica dentro da raiz. */
  pathOf(key: string): string {
    if (!KEY_PATTERN.test(key) || key.includes('..')) throw new Error('Chave de armazenamento inválida.');
    const full = resolve(this.root, key);
    if (!full.startsWith(this.root + sep)) throw new Error('Chave de armazenamento fora da pasta.');
    return full;
  }

  async put(key: string, data: Buffer): Promise<void> {
    const full = this.pathOf(key);
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, data, { flag: 'wx' });
  }

  async remove(key: string): Promise<void> {
    await rm(this.pathOf(key), { force: true });
  }
}
