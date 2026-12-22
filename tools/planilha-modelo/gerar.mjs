/**
 * Gera a planilha modelo da importação de alunos (apps/web/public/modelos/alunos.xlsx).
 * Uso: node tools/planilha-modelo/gerar.mjs
 * Todas as colunas saem como TEXTO, para o Excel não tirar o zero do CPF nem trocar dia por mês.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32 } from 'node:zlib';

const COLUMNS = [
  ['Nome completo', 30, 'Sim', 'Nome do aluno.', 'Ana Souza'],
  ['Telefone', 18, 'Sim', 'Com DDD. É por ele que saem os avisos do WhatsApp.', '(38) 99100-0001'],
  ['E-mail', 28, 'Não', '', 'ana@exemplo.com'],
  ['CPF', 17, 'Não', 'Ajuda a não cadastrar a mesma pessoa duas vezes.', '529.982.247-25'],
  ['Nascimento', 14, 'Não', 'Dia/mês/ano. Menor de idade precisa de responsável.', '05/03/1990'],
  ['Sexo', 8, 'Não', 'F ou M.', 'F'],
  ['Código', 10, 'Não', 'Número de matrícula no sistema antigo.', '101'],
  ['Aluno desde', 14, 'Não', 'Dia/mês/ano da primeira matrícula.', '10/02/2024'],
  ['Plano', 24, 'Não', 'O nome do plano. Na tela você diz a qual plano do sistema ele corresponde.', 'Mensal'],
  ['Vencimento', 14, 'Não', 'Data da próxima mensalidade, ou só o dia (10 = próximo dia 10). Sem ela, o aluno entra sem plano.', '10/01/2027'],
  ['Valor', 12, 'Não', 'Quanto o aluno paga. Em branco, vale o preço do plano.', '99,90'],
  ['Situação', 12, 'Não', 'Inativo, cancelado ou trancado entra só com o cadastro, sem plano.', 'Ativo'],
  ['Responsável', 26, 'Se for menor', 'Nome do responsável legal.', ''],
  ['Telefone do responsável', 24, 'Não', 'Os avisos do menor vão para este número.', ''],
  ['Contato de emergência', 24, 'Não', 'Nome.', ''],
  ['Telefone de emergência', 24, 'Não', '', ''],
  ['Endereço', 30, 'Não', 'Rua e número.', ''],
  ['Bairro', 18, 'Não', '', ''],
  ['Cidade', 18, 'Não', '', ''],
  ['Estado', 9, 'Não', '', ''],
  ['CEP', 12, 'Não', '', ''],
  ['Observações', 30, 'Não', 'Não coloque informação de saúde aqui: ela pede autorização do aluno.', ''],
];

const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const col = (i) => (i < 26 ? String.fromCharCode(65 + i) : `A${String.fromCharCode(65 + i - 26)}`);
const row = (r, values, style) => `<row r="${r}">${values.map((v, i) => `<c r="${col(i)}${r}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`).join('')}</row>`;
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const sheet = (cols, rows) => `${HEAD}<worksheet ${NS}><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols}</cols><sheetData>${rows}</sheetData></worksheet>`;

const files = {
  '[Content_Types].xml': `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
  '_rels/.rels': `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  'xl/workbook.xml': `${HEAD}<workbook ${NS} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Alunos" sheetId="1" r:id="rId1"/><sheet name="Como preencher" sheetId="2" r:id="rId2"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
  // 0 = comum, 1 = texto, 2 = título (texto, negrito, fundo escuro), 3 = texto com quebra de linha
  'xl/styles.xml': `${HEAD}<styleSheet ${NS}><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF262626"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="49" fontId="1" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs></styleSheet>`,
  'xl/worksheets/sheet1.xml': sheet(COLUMNS.map(([, w], i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" style="1" customWidth="1"/>`).join(''), row(1, COLUMNS.map((c) => c[0]), 2)),
  'xl/worksheets/sheet2.xml': sheet([26, 14, 70, 22].map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join(''),
    row(1, ['Coluna', 'Obrigatória?', 'Como preencher', 'Exemplo'], 2) + COLUMNS.map(([name, , need, how, example], i) => row(i + 2, [name, need, how, example], 3)).join('')
    + row(COLUMNS.length + 3, ['Preencha a aba "Alunos", uma pessoa por linha. Pode apagar as colunas que não usar.', '', '', ''], 1)),
};

/** Zip sem compressão e com data fixa: o mesmo conteúdo gera sempre o mesmo arquivo. */
function zip(entries) {
  const parts = []; const central = []; let offset = 0;
  for (const [name, text] of Object.entries(entries)) {
    const n = Buffer.from(name); const data = Buffer.from(text);
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0); common.writeUInt16LE(0x0800, 2); common.writeUInt16LE(0, 4); common.writeUInt16LE(0, 6);
    common.writeUInt16LE(((2026 - 1980) << 9) | (12 << 5) | 22, 8);
    common.writeUInt32LE(crc32(data), 10); common.writeUInt32LE(data.length, 14); common.writeUInt32LE(data.length, 18); common.writeUInt16LE(n.length, 22);
    parts.push(Buffer.from([0x50, 0x4b, 3, 4]), common, n, data);
    const tail = Buffer.alloc(14); tail.writeUInt32LE(offset, 10);
    central.push(Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), common, tail, n);
    offset += 30 + n.length + data.length;
  }
  const dir = Buffer.concat(central); const end = Buffer.alloc(22);
  const count = Object.keys(entries).length;
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}

const out = join(dirname(fileURLToPath(import.meta.url)), '../../apps/web/public/modelos/alunos.xlsx');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, zip(files));
console.log(`Modelo gerado: ${out}`);
