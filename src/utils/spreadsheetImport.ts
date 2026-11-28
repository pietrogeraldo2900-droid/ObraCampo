import { readSheet } from 'read-excel-file/browser';
import { ServiceItem } from '../types/field';

export interface ParsedServiceImportRow {
  lineNumber: number;
  codigo: string;
  descricao: string;
  unidade: string;
  qtdContratada: number;
  precoUnitario: number;
  nucleo: string;
  categoria: string;
  valid: boolean;
  error?: string;
}

export interface ParsedSpreadsheetResult {
  rows: ParsedServiceImportRow[];
  validCount: number;
  invalidCount: number;
}

function normalizeHeader(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function parseFlexibleNumberBR(raw: unknown): number {
  if (typeof raw === 'number') return raw;
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/R\$/gi, '')
    .replace(/\s+/g, '');
  if (!cleaned) return NaN;

  // Handle Brazilian 1.234,56 vs US 1,234.56
  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');
  if (hasComma && hasDot) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      return Number(cleaned.replace(/\./g, '').replace(',', '.'));
    }
    return Number(cleaned.replace(/,/g, ''));
  }
  if (hasComma) {
    return Number(cleaned.replace(',', '.'));
  }
  return Number(cleaned);
}

function parseCsvLines(text: string): string[][] {
  const cleanText = text.replace(/^\uFEFF/, '');
  const firstLine = cleanText.split(/\r?\n/).find((l) => l.trim().length > 0) || '';
  const semicolonCount = (firstLine.match(/;/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const delimiter =
    tabCount >= semicolonCount && tabCount > commaCount
      ? '\t'
      : semicolonCount >= commaCount
      ? ';'
      : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i++) {
    const ch = cleanText[i];
    const next = cleanText[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell.trim());
      if (row.some((v) => v.length > 0)) rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell.trim());
      if (row.some((v) => v.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  row.push(cell.trim());
  if (row.some((v) => v.length > 0)) rows.push(row);
  return rows;
}

function detectColumns(headerRow: unknown[]): {
  hasHeader: boolean;
  codigoIdx: number;
  descricaoIdx: number;
  unidadeIdx: number;
  qtdIdx: number;
  precoIdx: number;
  nucleoIdx: number;
  categoriaIdx: number;
} {
  const normalized = headerRow.map(normalizeHeader);
  const findIdx = (patterns: RegExp[]): number =>
    normalized.findIndex((h) => patterns.some((p) => p.test(h)));

  const codigoIdx = findIdx([/^cod/, /^item$/, /^codigo/, /^sinapi/, /^ref/]);
  const descricaoIdx = findIdx([/descric/, /servic/, /discriminac/, /especific/, /^nome$/]);
  const unidadeIdx = findIdx([/^un/, /unid/]);
  const qtdIdx = findIdx([/qtd/, /quant/, /vol/, /contrat/]);
  const precoIdx = findIdx([/preco/, /unit/, /valor unit/, /^pu$/, /^p u$/]);
  const nucleoIdx = findIdx([/nucleo/, /frente/, /setor/, /local/, /bloco/]);
  const categoriaIdx = findIdx([/categ/, /disciplin/, /grupo/, /etapa/]);

  const matchedCount = [codigoIdx, descricaoIdx, unidadeIdx, qtdIdx, precoIdx].filter(
    (i) => i >= 0
  ).length;

  if (matchedCount >= 2) {
    return {
      hasHeader: true,
      codigoIdx,
      descricaoIdx,
      unidadeIdx,
      qtdIdx,
      precoIdx,
      nucleoIdx,
      categoriaIdx,
    };
  }

  // Fallback positional order: Código | Descrição | Unidade | Qtd | Preço Unit | Núcleo | Categoria
  return {
    hasHeader: false,
    codigoIdx: 0,
    descricaoIdx: 1,
    unidadeIdx: 2,
    qtdIdx: 3,
    precoIdx: 4,
    nucleoIdx: 5,
    categoriaIdx: 6,
  };
}

export async function parseServicesSpreadsheet(
  file: File,
  defaults: { nucleo: string; categoria: string; unidade: string; startCodeNumber: number }
): Promise<ParsedSpreadsheetResult> {
  const ext = file.name.toLowerCase().split('.').pop() || '';
  let rawMatrix: unknown[][];

  if (ext === 'xlsx') {
    rawMatrix = await readSheet(file);
  } else if (ext === 'csv' || ext === 'txt' || ext === 'tsv') {
    const buffer = await file.arrayBuffer();
    let text = new TextDecoder('utf-8', { fatal: false }).decode(buffer);
    if (text.includes('\uFFFD')) {
      text = new TextDecoder('iso-8859-1').decode(buffer);
    }
    rawMatrix = parseCsvLines(text);
  } else {
    throw new Error('Formato não suportado. Envie uma planilha .xlsx ou .csv.');
  }

  const nonEmptyRows = rawMatrix.filter(
    (r) => Array.isArray(r) && r.some((cell) => String(cell ?? '').trim().length > 0)
  );
  if (nonEmptyRows.length === 0) {
    throw new Error('A planilha enviada está vazia.');
  }

  const mapping = detectColumns(nonEmptyRows[0]);
  const dataRows = mapping.hasHeader ? nonEmptyRows.slice(1) : nonEmptyRows;

  if (dataRows.length === 0) {
    throw new Error('Nenhum item de serviço encontrado abaixo do cabeçalho.');
  }

  const parsedRows: ParsedServiceImportRow[] = [];
  let seq = defaults.startCodeNumber;

  for (let i = 0; i < dataRows.length; i++) {
    const row = dataRows[i];
    const getCell = (idx: number): unknown => (idx >= 0 && idx < row.length ? row[idx] : '');

    const rawCodigo = String(getCell(mapping.codigoIdx) ?? '').trim();
    const descricao = String(getCell(mapping.descricaoIdx) ?? '').trim();
    const unidade = String(getCell(mapping.unidadeIdx) ?? '').trim() || defaults.unidade;
    const qtd = parseFlexibleNumberBR(getCell(mapping.qtdIdx));
    const preco = parseFlexibleNumberBR(getCell(mapping.precoIdx));
    const nucleo = String(getCell(mapping.nucleoIdx) ?? '').trim() || defaults.nucleo;
    const categoria = String(getCell(mapping.categoriaIdx) ?? '').trim() || defaults.categoria;

    // Skip subtotal / total summary rows automatically
    const descNorm = normalizeHeader(descricao);
    if (!descricao && !rawCodigo) continue;
    if (/^(total|subtotal)\b/.test(descNorm) && (!Number.isFinite(qtd) || qtd <= 0)) continue;

    const codigo = rawCodigo ? rawCodigo.toUpperCase().slice(0, 40) : `SRV-${String(seq).padStart(2, '0')}`;
    seq += 1;

    const errors: string[] = [];
    if (!descricao) errors.push('descrição vazia');
    if (!Number.isFinite(qtd) || qtd <= 0) errors.push('qtd. inválida');
    if (!Number.isFinite(preco) || preco <= 0) errors.push('preço unit. inválido');

    parsedRows.push({
      lineNumber: mapping.hasHeader ? i + 2 : i + 1,
      codigo,
      descricao: descricao.slice(0, 300),
      unidade: unidade.slice(0, 24),
      qtdContratada: Number.isFinite(qtd) && qtd > 0 ? Number(qtd.toFixed(4)) : 0,
      precoUnitario: Number.isFinite(preco) && preco > 0 ? Number(preco.toFixed(2)) : 0,
      nucleo: nucleo.slice(0, 120),
      categoria: categoria.slice(0, 80),
      valid: errors.length === 0,
      error: errors.length > 0 ? errors.join(', ') : undefined,
    });
  }

  return {
    rows: parsedRows.slice(0, 300),
    validCount: parsedRows.filter((r) => r.valid).length,
    invalidCount: parsedRows.filter((r) => !r.valid).length,
  };
}

export function toServicePayloads(rows: ParsedServiceImportRow[]): Array<Omit<ServiceItem, 'id'>> {
  return rows
    .filter((r) => r.valid)
    .map((r) => ({
      codigo: r.codigo,
      descricao: r.descricao,
      unidade: r.unidade,
      qtdContratada: r.qtdContratada,
      precoUnitario: r.precoUnitario,
      nucleo: r.nucleo,
      categoria: r.categoria,
    }));
}

export function downloadServicesImportTemplateCsv(): void {
  const lines = [
    'Código;Descrição do Serviço;Unidade;Qtd. Contratada;Preço Unitário (R$);Núcleo;Categoria',
    'SRV-01;Escavação mecanizada de vala até 1,50m;m³;450,00;48,50;Frente Principal;Terraplenagem',
    'SRV-02;Assentamento de tubulação PVC esgoto DN 150;m;620,00;135,90;Frente Principal;Saneamento',
    'SRV-03;Reaterro compactado com controle de grau;m³;380,00;62,00;Frente Principal;Terraplenagem',
  ];
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'obracampo_modelo_planilha_orcamentaria.csv';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
