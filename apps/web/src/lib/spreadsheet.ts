/**
 * Lê planilha no próprio navegador (.xlsx ou .csv), sem biblioteca: só o texto das células sai daqui.
 * O .xlsx é um zip de XML; interessa a primeira aba visível, e as datas viram AAAA-MM-DD.
 */
export interface SheetRow { /** Número da linha como aparece na planilha. */ line: number; cells: string[] }
export type SpreadsheetProblem = 'old_excel' | 'unsupported' | 'damaged' | 'empty' | 'too_big';
export class SpreadsheetError extends Error {
  constructor(readonly problem: SpreadsheetProblem) { super(problem); this.name = 'SpreadsheetError'; }
}

export const SPREADSHEET_MAX_BYTES = 10 * 1024 * 1024;
/** Teto do que um arquivo pequeno pode virar depois de descompactado. */
const MAX_INFLATED = 80 * 1024 * 1024;

export async function readSpreadsheet(data: ArrayBuffer): Promise<SheetRow[]> {
  if (data.byteLength > SPREADSHEET_MAX_BYTES) throw new SpreadsheetError('too_big');
  const bytes = new Uint8Array(data);
  const starts = (...sig: number[]) => sig.every((b, i) => bytes[i] === b);
  if (starts(0xd0, 0xcf, 0x11, 0xe0)) throw new SpreadsheetError('old_excel');
  if (starts(0x25, 0x50, 0x44, 0x46)) throw new SpreadsheetError('unsupported');
  const rows = starts(0x50, 0x4b) ? await readXlsx(bytes) : readCsv(bytes);
  const filled = rows.map((r) => ({ line: r.line, cells: r.cells.map((c) => c.trim()) })).filter((r) => r.cells.some(Boolean));
  if (filled.length === 0) throw new SpreadsheetError('empty');
  return filled;
}

// --- CSV --------------------------------------------------------------------------------------

function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}

function readCsv(bytes: Uint8Array): SheetRow[] {
  const text = decodeText(bytes).replace(/^\ufeff/, '');
  // Muito sistema antigo exporta ".xls" que por dentro é uma página da internet
  if (/^\s*<(!doctype|html|\?xml|table|meta)/i.test(text)) throw new SpreadsheetError('old_excel');
  if (text.includes('\u0000')) throw new SpreadsheetError('unsupported');
  const hint = /^sep=(.)\r?\n/i.exec(text);
  const body = hint ? text.slice(hint[0].length) : text;
  const delimiter = hint?.[1] ?? guessDelimiter(body);
  const rows: SheetRow[] = [];
  let line = hint ? 2 : 1; let cells: string[] = []; let cell = ''; let quoted = false;
  const endRow = () => { cells.push(cell); rows.push({ line, cells }); line += 1; cells = []; cell = ''; };
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i]!;
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (body[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
    } else if (ch === '"' && cell.trim() === '') { cell = ''; quoted = true; }
    else if (ch === delimiter) { cells.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && body[i + 1] === '\n') i += 1; endRow(); }
    else cell += ch;
  }
  if (cell !== '' || cells.length > 0) endRow();
  return rows;
}

/** O separador que mais aparece, fora das aspas, na primeira linha preenchida. */
function guessDelimiter(text: string): string {
  const first = (text.split(/\r?\n/).find((l) => l.trim()) ?? '').replace(/"[^"]*"/g, '');
  const count = (d: string) => first.split(d).length - 1;
  return [';', '\t', ',', '|'].reduce((best, d) => (count(d) > count(best) ? d : best), ';');
}

// --- XLSX -------------------------------------------------------------------------------------

async function unzip(bytes: Uint8Array): Promise<(name: string) => Promise<string | null>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new SpreadsheetError('damaged');
  const entries = new Map<string, { method: number; size: number; offset: number }>();
  let at = view.getUint32(end + 16, true);
  for (let n = view.getUint16(end + 10, true); n > 0; n -= 1) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new SpreadsheetError('damaged');
    const nameLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength)).replace(/\\/g, '/').replace(/^\//, '');
    entries.set(name.toLowerCase(), { method: view.getUint16(at + 10, true), size: view.getUint32(at + 20, true), offset: view.getUint32(at + 42, true) });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  let inflated = 0;
  return async (name) => {
    const entry = entries.get(name.toLowerCase());
    if (!entry) return null;
    const start = entry.offset + 30 + view.getUint16(entry.offset + 26, true) + view.getUint16(entry.offset + 28, true);
    const packed = bytes.slice(start, start + entry.size);
    if (entry.method === 0) return new TextDecoder().decode(packed);
    if (entry.method !== 8) throw new SpreadsheetError('damaged');
    const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const decoder = new TextDecoder();
    let text = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      inflated += value.byteLength;
      if (inflated > MAX_INFLATED) { void reader.cancel(); throw new SpreadsheetError('too_big'); }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  };
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescapeXml = (text: string) => text
  .replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (_, hex, dec, name) => (name ? ENTITIES[String(name).toLowerCase()]!
    : String.fromCodePoint(Math.min(0x10ffff, hex ? parseInt(hex, 16) : Number(dec)))))
  .replace(/_x([0-9a-f]{4})_/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
/** `<x:row>` vira `<row>`: alguns programas põem prefixo em tudo. */
const noPrefix = (xml: string) => xml.replace(/<(\/?)[\w.-]+:/g, '<$1');
const attr = (attrs: string, name: string) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attrs)?.[1] ?? null;
const tags = (xml: string, name: string) => [...xml.matchAll(new RegExp(`<${name}(?=[\\s/>])([^>]*?)(?:/>|>([\\s\\S]*?)</${name}>)`, 'g'))]
  .map((m) => ({ attrs: m[1] ?? '', inner: m[2] ?? '' }));
const textOf = (xml: string) => tags(xml.replace(/<rPh[\s\S]*?<\/rPh>/g, ''), 't').map((t) => unescapeXml(t.inner)).join('');

const DATE_FORMATS = new Set([14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 36, 50, 51, 52, 53, 54, 55, 56, 57, 58]);
const isDateFormat = (code: string) => /[dy]/i.test(code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''));

function columnIndex(ref: string | null): number | null {
  const letters = /^[A-Z]+/i.exec(ref ?? '')?.[0];
  return letters ? [...letters.toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 : null;
}

function numberText(raw: string, date: boolean, epochShift: number): string {
  const n = Number(raw);
  if (!Number.isFinite(n)) return raw;
  if (date && n >= 1 && n < 2_958_466) return new Date(Date.UTC(1899, 11, 30) + (Math.floor(n) + epochShift) * 86_400_000).toISOString().slice(0, 10);
  // Telefone e CPF guardados como número saem inteiros, sem "E+12"
  return Number.isInteger(n) && Math.abs(n) < 1e21 ? n.toFixed(0) : String(n);
}

async function readXlsx(bytes: Uint8Array): Promise<SheetRow[]> {
  try {
    const file = await unzip(bytes);
    const workbook = noPrefix(await file('xl/workbook.xml') ?? '');
    if (!workbook) throw new SpreadsheetError('unsupported');
    const sheets = tags(workbook, 'sheet');
    const sheet = sheets.find((s) => !/hidden/i.test(attr(s.attrs, 'state') ?? '')) ?? sheets[0];
    const relId = sheet ? /(?:^|\s)[\w.-]+:id="([^"]*)"/.exec(sheet.attrs)?.[1] : null;
    const target = tags(noPrefix(await file('xl/_rels/workbook.xml.rels') ?? ''), 'Relationship').find((r) => attr(r.attrs, 'Id') === relId);
    const path = target ? attr(target.attrs, 'Target')! : 'worksheets/sheet1.xml';
    const xml = await file(path.startsWith('/') ? path.slice(1) : `xl/${path.replace(/^\.\//, '')}`);
    if (!xml) throw new SpreadsheetError('damaged');

    const shared = tags(noPrefix(await file('xl/sharedStrings.xml') ?? ''), 'si').map((s) => textOf(s.inner));
    const styles = noPrefix(await file('xl/styles.xml') ?? '');
    const custom = new Map(tags(styles, 'numFmt').map((f) => [Number(attr(f.attrs, 'numFmtId')), unescapeXml(attr(f.attrs, 'formatCode') ?? '')]));
    const dateStyle = tags(tags(styles, 'cellXfs')[0]?.inner ?? '', 'xf').map((x) => {
      const id = Number(attr(x.attrs, 'numFmtId') ?? 0);
      return custom.has(id) ? isDateFormat(custom.get(id)!) : DATE_FORMATS.has(id);
    });
    const epochShift = /date1904="(1|true)"/.test(workbook) ? 1462 : 0;

    let previous = 0;
    return tags(noPrefix(xml), 'row').map((row) => {
      const line = Number(attr(row.attrs, 'r')) || previous + 1;
      previous = line;
      const cells: string[] = [];
      for (const c of tags(row.inner, 'c')) {
        const index = columnIndex(attr(c.attrs, 'r')) ?? cells.length;
        if (index > 500) continue;
        while (cells.length < index) cells.push('');
        const type = attr(c.attrs, 't');
        const value = unescapeXml(tags(c.inner, 'v')[0]?.inner ?? '');
        cells[index] = type === 's' ? shared[Number(value)] ?? ''
          : type === 'inlineStr' ? textOf(c.inner)
            : type === 'str' ? value
              : type === 'd' ? value.slice(0, 10)
                : type === 'e' || value === '' ? ''
                  : type === 'b' ? (value === '1' ? 'sim' : 'não')
                    : numberText(value, dateStyle[Number(attr(c.attrs, 's') ?? 0)] ?? false, epochShift);
      }
      return { line, cells };
    });
  } catch (error) {
    if (error instanceof SpreadsheetError) throw error;
    throw new SpreadsheetError('damaged');
  }
}

/** Texto CSV que o Excel brasileiro abre direto: ponto e vírgula e acento certo. */
export function toCsv(rows: string[][]): string {
  const cell = (value: string) => {
    // Texto que começa com = + - @ viraria fórmula no Excel
    const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return /[";\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return `\ufeff${rows.map((r) => r.map(cell).join(';')).join('\r\n')}\r\n`;
}
