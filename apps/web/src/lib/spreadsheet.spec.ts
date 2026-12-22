import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';
import { MEMBER_IMPORT_FIELDS } from '@shapeiro/contracts';
import { describe, expect, it } from 'vitest';
import { guessColumns, splitHeader, toImportRows } from './member-import';
import { readSpreadsheet, toCsv } from './spreadsheet';

const buffer = (b: Buffer): ArrayBuffer => new Uint8Array(b).buffer;
const text = (t: string, encoding: BufferEncoding = 'utf8') => buffer(Buffer.from(t, encoding));

/** Zip compactado, como o Excel grava. */
function xlsx(files: Record<string, string>): ArrayBuffer {
  const parts: Buffer[] = []; const central: Buffer[] = []; let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const n = Buffer.from(name); const raw = Buffer.from(content); const data = deflateRawSync(raw);
    const h = Buffer.alloc(26);
    h.writeUInt16LE(20, 0); h.writeUInt16LE(8, 4); h.writeUInt32LE(crc32(raw), 10); h.writeUInt32LE(data.length, 14); h.writeUInt32LE(raw.length, 18); h.writeUInt16LE(n.length, 22);
    parts.push(Buffer.from([0x50, 0x4b, 3, 4]), h, n, data);
    const tail = Buffer.alloc(14); tail.writeUInt32LE(offset, 10);
    central.push(Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), h, tail, n);
    offset += 30 + n.length + data.length;
  }
  const dir = Buffer.concat(central); const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 4, 10); end.writeUInt32LE(offset, 16);
  return buffer(Buffer.concat([...parts, dir, end]));
}
const workbook = (sheets: string) => `<workbook xmlns:r="r"><sheets>${sheets}</sheets></workbook>`;
const rels = '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/></Relationships>';
const styles = '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="dd/mm/yyyy;@"/><numFmt numFmtId="165" formatCode="&quot;R$&quot; #,##0.00"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="165"/></cellXfs></styleSheet>';

describe('leitura de planilha', () => {
  it('CSV do Excel brasileiro: ponto e vírgula, aspas, quebra de linha e acento antigo', async () => {
    const rows = await readSpreadsheet(text('Nome;Obs\r\n"Souza; Ana";"disse ""oi""\r\nontem"\r\n\r\nJosé;ok\r\n', 'latin1'));
    expect(rows).toEqual([{ line: 1, cells: ['Nome', 'Obs'] }, { line: 2, cells: ['Souza; Ana', 'disse "oi"\r\nontem'] }, { line: 4, cells: ['José', 'ok'] }]);
    expect((await readSpreadsheet(text('\ufeffNome,Fone\nJosé,"1,2"')))[1]!.cells).toEqual(['José', '1,2']);
    expect((await readSpreadsheet(text('sep=,\nNome,Fone\n'))).map((r) => r.line)).toEqual([2]);
  });

  it('XLSX: datas, números compridos, textos compartilhados, colunas puladas e aba escondida', async () => {
    const rows = await readSpreadsheet(xlsx({
      'xl/workbook.xml': workbook('<sheet name="x" state="hidden" r:id="rId1"/><sheet name="Alunos" r:id="rId2"/>'),
      'xl/_rels/workbook.xml.rels': rels, 'xl/styles.xml': styles,
      'xl/sharedStrings.xml': '<sst><si><t>Ana &amp; Bia</t></si><si><r><t>Zé</t></r><r><t xml:space="preserve"> Lima</t></r></si></sst>',
      'xl/worksheets/sheet1.xml': '<worksheet/>',
      'xl/worksheets/sheet2.xml': '<worksheet><cols><col min="1"/></cols><sheetData><row r="3"><c r="A3" t="s"><v>0</v></c><c r="C3" s="1"><v>46377</v></c><c r="D3"><v>5.538991000001E12</v></c>'
        + '<c r="E3" s="2"><v>46377.5</v></c><c r="F3" s="3"><v>99.900000000000006</v></c></row><row r="4"/><row r="5"><c r="A5" t="s"><v>1</v></c><c r="B5" s="1"/><c r="C5" t="str"><f>A1</f><v>ok</v></c></row></sheetData></worksheet>',
    }));
    expect(rows).toEqual([
      { line: 3, cells: ['Ana & Bia', '', '2026-12-21', '5538991000001', '2026-12-21', '99.9'] },
      { line: 5, cells: ['Zé Lima', '', 'ok'] },
    ]);
  });

  it('XLSX com prefixo em todas as marcas', async () => {
    const rows = await readSpreadsheet(xlsx({
      'xl/workbook.xml': '<x:workbook xmlns:r="r"><x:sheets><x:sheet name="A" r:id="rId1"/></x:sheets></x:workbook>', 'xl/_rels/workbook.xml.rels': rels,
      'xl/worksheets/sheet1.xml': '<x:worksheet><x:sheetData><x:row><x:c t="inlineStr"><x:is><x:t>Ana</x:t></x:is></x:c><x:c><x:v>7</x:v></x:c></x:row></x:sheetData></x:worksheet>',
    }));
    expect(rows).toEqual([{ line: 1, cells: ['Ana', '7'] }]);
  });

  it('explica o que não dá para ler', async () => {
    const problem = (data: ArrayBuffer) => readSpreadsheet(data).then(() => null, (e) => e.problem);
    expect(await problem(buffer(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 1])))).toBe('old_excel');
    expect(await problem(text('<html><table></table></html>'))).toBe('old_excel');
    expect(await problem(text('%PDF-1.7'))).toBe('unsupported');
    expect(await problem(text('PK quebrado'))).toBe('damaged');
    expect(await problem(text(' \n\n'))).toBe('empty');
    expect(await problem(new ArrayBuffer(11 * 1024 * 1024))).toBe('too_big');
  });

  it('CSV de volta para o Excel, sem virar fórmula', () => {
    expect(toCsv([['Nome', 'Obs'], ['=1+1', 'a;"b"']])).toBe('\ufeffNome;Obs\r\n\'=1+1;"a;""b"""\r\n');
  });
});

describe('colunas da planilha', () => {
  it('reconhece os títulos de outros sistemas', () => {
    const map = guessColumns(['Cód.', 'Nome do Cliente', 'Telefone do Responsável', 'Celular', 'Telefone', 'CPF/CNPJ', 'Data de Nascimento', 'Nome do Plano', 'Próximo Vencimento', 'Valor (R$)', 'Status', 'Nome da mãe']);
    expect(map).toEqual({ registrationCode: 0, fullName: 1, legalGuardianPhone: 2, phone: 4, documentNumber: 5, birthDate: 6, planName: 7, dueDate: 8, price: 9, situation: 10 });
  });

  it('acha o cabeçalho abaixo do título do relatório e ignora linha sem dado de aluno', () => {
    const sheet = [['Academia Exemplo'], ['Relatório de alunos'], ['#', 'Aluno', 'Fone'], ['1', 'Ana', '38991000001'], ['Total: 1']].map((cells, i) => ({ line: i + 1, cells }));
    const { headers, rows } = splitHeader(sheet);
    expect(headers).toEqual(['#', 'Aluno', 'Fone']);
    expect(toImportRows(rows, guessColumns(headers))).toEqual([{ line: 4, cells: { fullName: 'Ana', phone: '38991000001' } }]);
  });

  it('o modelo que a tela oferece é reconhecido por inteiro', async () => {
    const file = readFileSync(join(__dirname, '../../public/modelos/alunos.xlsx'));
    const { headers, rows } = splitHeader(await readSpreadsheet(buffer(file)));
    const map = guessColumns(headers);
    expect(Object.keys(map).sort()).toEqual([...MEMBER_IMPORT_FIELDS].sort());
    expect(rows).toEqual([]);
  });
});
