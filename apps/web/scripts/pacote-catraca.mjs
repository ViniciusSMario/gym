/**
 * Monta public/catraca/supineiro-catraca.zip a partir dos arquivos da pasta.
 *   node scripts/pacote-catraca.mjs           gera
 *   node scripts/pacote-catraca.mjs --confere falha se o zip estiver velho
 * Zip sem compressão, escrito à mão: sem dependência e com a permissão de execução do .command.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { crc32 } from 'node:zlib';

const dir = fileURLToPath(new URL('../public/catraca/', import.meta.url));
const FILES = [['LEIA-ME.txt', 0o644], ['iniciar-catraca.cmd', 0o644], ['iniciar-catraca.command', 0o755], ['supineiro-catraca.mjs', 0o644]];
const DATE = ((2026 - 1980) << 9) | (12 << 5) | 1;
const parts = []; const central = []; let offset = 0;
for (const [file, mode] of FILES) {
  const data = readFileSync(dir + file); const name = Buffer.from(`catraca-supineiro/${file}`);
  const common = Buffer.alloc(26);
  common.writeUInt16LE(20, 0); common.writeUInt16LE(0x0800, 2); common.writeUInt16LE(DATE, 8);
  common.writeUInt32LE(crc32(data), 10); common.writeUInt32LE(data.length, 14); common.writeUInt32LE(data.length, 18); common.writeUInt16LE(name.length, 22);
  const local = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), common, name, data]);
  const tail = Buffer.alloc(14); tail.writeUInt32LE(((0o100000 | mode) << 16) >>> 0, 6); tail.writeUInt32LE(offset, 10);
  central.push(Buffer.concat([Buffer.from('PK\x01\x02\x14\x03', 'latin1'), common, tail, name]));
  parts.push(local); offset += local.length;
}
const dirBytes = Buffer.concat(central); const end = Buffer.alloc(22);
end.write('PK\x05\x06', 'latin1'); end.writeUInt16LE(FILES.length, 8); end.writeUInt16LE(FILES.length, 10); end.writeUInt32LE(dirBytes.length, 12); end.writeUInt32LE(offset, 16);
const zip = Buffer.concat([...parts, dirBytes, end]); const out = `${dir}supineiro-catraca.zip`;
if (process.argv.includes('--confere')) {
  let now = null; try { now = readFileSync(out); } catch { /* ainda não existe */ }
  if (!now?.equals(zip)) { console.error('O pacote da catraca está velho. Rode: npm run pacote:catraca --workspace=@shapeiro/web'); process.exit(1); }
} else { writeFileSync(out, zip); console.log(`supineiro-catraca.zip: ${zip.length} bytes`); }
