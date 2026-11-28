import {
  DailyLogEntry,
  FieldWorkspaceState,
  PlannedCurvePoint,
  RncRecord,
  ServiceItem,
} from '../types/field';

export type AdditiveAlertLevel = 'normal' | 'atencao' | 'excedido';

export interface ServiceMeasurementSummary {
  service: ServiceItem;
  qtdAnterior: number;
  qtdPeriodo: number;
  qtdAcumulada: number;
  saldo: number;
  percentualAvanco: number;
  percentualReal: number;
  alertaAditivo: AdditiveAlertLevel;
  valorContratado: number;
  valorAnterior: number;
  valorPeriodo: number;
  valorMedido: number;
  logsCount: number;
  logsPeriodoCount: number;
}

export interface NucleoProgressSummary {
  nucleo: string;
  valorContratado: number;
  valorMedido: number;
  percentualAvanco: number;
  servicosCount: number;
  apontamentosCount: number;
  rncsAbertas: number;
}

export interface CurveSDataPoint {
  semana: string;
  dataLimite: string;
  previstoPct: number;
  realizadoPct: number | null;
  valorAcumulado: number;
}

export interface DailyProductionEntryDetail {
  logId: string;
  nucleo: string;
  equipe: string;
  servicoCodigo: string;
  servicoDescricao: string;
  unidade: string;
  quantidade: number;
  valor: number;
  efetivo: number;
  clima: string;
  statusConferencia: 'Conferido' | 'Pendente';
}

export interface DailyProductionPoint {
  dateIso: string;
  label: string;
  valorConferido: number;
  valorPendente: number;
  valorTotal: number;
  qtdConferida: number;
  qtdPendente: number;
  qtdTotal: number;
  efetivoTotal: number;
  apontamentosCount: number;
  entries: DailyProductionEntryDetail[];
}

export interface DailyProduction30dResult {
  points: DailyProductionPoint[];
  startDateIso: string;
  endDateIso: string;
  totalValor: number;
  totalQtd: number;
  activeDays: number;
  averageActiveDayValor: number;
  averageActiveDayQtd: number;
  peakDay: DailyProductionPoint | null;
}

export function formatCurrencyBRL(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
  }).format(value);
}

export function formatNumberBR(value: number, decimals = 2): string {
  return new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

export function formatDateBR(isoDate?: string): string {
  if (!isoDate) return '—';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function suggestNextBulletinLabel(currentLabel: string, closedCount: number): string {
  const match = /BM-(\d+)/i.exec(currentLabel);
  const nextNumber = match ? Number(match[1]) + 1 : closedCount + 2;
  const padded = String(nextNumber).padStart(2, '0');
  const now = new Date();
  const months = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  return `BM-${padded} · ${months[now.getMonth()]}/${now.getFullYear()}`;
}

export function extractBulletinCode(label: string, fallbackIndex: number): string {
  const match = /(BM-\d+)/i.exec(label);
  if (match) return match[1].toUpperCase();
  return `BM-${String(fallbackIndex).padStart(2, '0')}`;
}

export function generatePlannedCurve(
  dataInicio?: string,
  dataPrevistaFim?: string
): PlannedCurvePoint[] {
  const parseIso = (iso?: string): Date | null => {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
    const d = new Date(`${iso}T12:00:00Z`);
    return Number.isNaN(d.getTime()) ? null : d;
  };

  const startDate = parseIso(dataInicio) ?? new Date();
  let endDate = parseIso(dataPrevistaFim);
  const minSpanMs = 30 * 86400000;

  if (!endDate || endDate.getTime() <= startDate.getTime() + 6 * 86400000) {
    endDate = new Date(startDate.getTime() + Math.max(minSpanMs, 180 * 86400000));
  }

  const totalSpanMs = endDate.getTime() - startDate.getTime();
  const milestones: Array<{ label: string; fraction: number; previstoPct: number }> = [
    { label: 'Marco 1', fraction: 1 / 6, previstoPct: 10 },
    { label: 'Marco 2', fraction: 2 / 6, previstoPct: 26 },
    { label: 'Marco 3', fraction: 3 / 6, previstoPct: 48 },
    { label: 'Marco 4', fraction: 4 / 6, previstoPct: 72 },
    { label: 'Marco 5', fraction: 5 / 6, previstoPct: 90 },
    { label: 'Conclusão', fraction: 1, previstoPct: 100 },
  ];

  const monthsShort = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

  return milestones.map((m, idx) => {
    const dt = new Date(startDate.getTime() + Math.round(totalSpanMs * m.fraction));
    const iso = dt.toISOString().slice(0, 10);
    const label =
      idx === milestones.length - 1
        ? `Conclusão (${monthsShort[dt.getUTCMonth()]}/${String(dt.getUTCFullYear()).slice(-2)})`
        : `${monthsShort[dt.getUTCMonth()]}/${String(dt.getUTCFullYear()).slice(-2)}`;
    return {
      semana: label,
      dataLimite: iso,
      previstoPct: m.previstoPct,
    };
  });
}

export function generateNextServiceCode(services: ServiceItem[]): string {
  let maxNum = 0;
  for (const srv of services) {
    const match = /^SRV-(\d+)$/i.exec(srv.codigo.trim());
    if (match) {
      const parsed = Number(match[1]);
      if (Number.isFinite(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
    }
  }
  const next = Math.max(maxNum + 1, services.length + 1);
  return `SRV-${String(next).padStart(2, '0')}`;
}

export function generateNextRncCode(rncs: RncRecord[], year = new Date().getFullYear()): string {
  let maxNum = 0;
  const regex = new RegExp(`^RNC-${year}-(\\d+)$`, 'i');
  for (const rnc of rncs) {
    const match = regex.exec(rnc.codigo.trim());
    if (match) {
      const parsed = Number(match[1]);
      if (Number.isFinite(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
    }
  }
  return `RNC-${year}-${String(maxNum + 1).padStart(3, '0')}`;
}

export function computeServiceMeasurements(
  services: ServiceItem[],
  logs: DailyLogEntry[]
): ServiceMeasurementSummary[] {
  return services.map((service) => {
    const relatedLogs = logs.filter((l) => l.servicoId === service.id);
    const anteriorLogs = relatedLogs.filter((l) => Boolean(l.boletimFechadoId));
    const periodoLogs = relatedLogs.filter((l) => !l.boletimFechadoId);

    const qtdAnterior = anteriorLogs.reduce((acc, item) => acc + item.quantidadeExecutada, 0);
    const qtdPeriodo = periodoLogs.reduce((acc, item) => acc + item.quantidadeExecutada, 0);
    const qtdAcumulada = qtdAnterior + qtdPeriodo;
    const saldo = Math.max(0, service.qtdContratada - qtdAcumulada);
    const valorContratado = service.qtdContratada * service.precoUnitario;
    const valorAnterior = qtdAnterior * service.precoUnitario;
    const valorPeriodo = qtdPeriodo * service.precoUnitario;
    const valorMedido = qtdAcumulada * service.precoUnitario;

    const percentualReal =
      service.qtdContratada > 0 ? (qtdAcumulada / service.qtdContratada) * 100 : 0;
    const percentualAvanco = Math.min(100, percentualReal);

    let alertaAditivo: AdditiveAlertLevel = 'normal';
    if (percentualReal > 100.001) {
      alertaAditivo = 'excedido';
    } else if (percentualReal >= 90) {
      alertaAditivo = 'atencao';
    }

    return {
      service,
      qtdAnterior,
      qtdPeriodo,
      qtdAcumulada,
      saldo,
      percentualAvanco,
      percentualReal,
      alertaAditivo,
      valorContratado,
      valorAnterior,
      valorPeriodo,
      valorMedido,
      logsCount: relatedLogs.length,
      logsPeriodoCount: periodoLogs.length,
    };
  });
}

export function computeGlobalMetrics(state: FieldWorkspaceState) {
  const serviceSummaries = computeServiceMeasurements(state.services, state.logs);
  const valorTotalContrato = serviceSummaries.reduce((acc, s) => acc + s.valorContratado, 0);
  const valorTotalMedido = serviceSummaries.reduce((acc, s) => acc + s.valorMedido, 0);
  const avancoFisicoGlobal =
    valorTotalContrato > 0 ? Math.min(100, (valorTotalMedido / valorTotalContrato) * 100) : 0;

  // Determine planned % at the latest logged date (or current milestone)
  const sortedLogs = [...state.logs].sort((a, b) => a.data.localeCompare(b.data));
  const latestLogDate = sortedLogs.length > 0 ? sortedLogs[sortedLogs.length - 1].data : '';
  let previstoAtual = 0;
  for (const point of state.plannedCurve) {
    if (!latestLogDate || point.dataLimite <= latestLogDate) {
      previstoAtual = point.previstoPct;
    }
  }
  if (previstoAtual === 0 && state.plannedCurve.length > 0) {
    previstoAtual = state.plannedCurve[0].previstoPct;
  }

  const desvioCurvaS = avancoFisicoGlobal - previstoAtual;

  const rncsAbertas = state.rncs.filter((r) => r.status !== 'Encerrada').length;
  const rncsCriticasAbertas = state.rncs.filter(
    (r) => r.status !== 'Encerrada' && (r.severidade === 'Crítica' || r.severidade === 'Alta')
  ).length;
  const apontamentosPendentes = state.logs.filter((l) => l.statusConferencia === 'Pendente').length;

  // Group by Núcleo
  const nucleoNames = Array.from(
    new Set([
      ...state.services.map((s) => s.nucleo),
      ...state.logs.map((l) => l.nucleo),
    ])
  );

  const nucleoSummaries: NucleoProgressSummary[] = nucleoNames.map((nucleo) => {
    const items = serviceSummaries.filter((s) => s.service.nucleo === nucleo);
    const valorContratado = items.reduce((acc, i) => acc + i.valorContratado, 0);
    const valorMedido = items.reduce((acc, i) => acc + i.valorMedido, 0);
    const percentualAvanco =
      valorContratado > 0 ? Math.min(100, (valorMedido / valorContratado) * 100) : 0;
    const apontamentosCount = state.logs.filter((l) => l.nucleo === nucleo).length;
    const nucleoRncsAbertas = state.rncs.filter(
      (r) => r.nucleo === nucleo && r.status !== 'Encerrada'
    ).length;

    return {
      nucleo,
      valorContratado,
      valorMedido,
      percentualAvanco,
      servicosCount: items.length,
      apontamentosCount,
      rncsAbertas: nucleoRncsAbertas,
    };
  });

  // Curva S series
  const serviceMap = new Map(state.services.map((s) => [s.id, s]));
  const curveS: CurveSDataPoint[] = state.plannedCurve.map((point, index) => {
    // Only plot Realizado up to the week containing or immediately following the latest log
    const isFutureBeyondLatest =
      latestLogDate &&
      index > 0 &&
      state.plannedCurve[index - 1].dataLimite > latestLogDate;

    const logsUpToPoint = state.logs.filter((l) => l.data <= point.dataLimite);
    const valorAcumulado = logsUpToPoint.reduce((acc, log) => {
      const srv = serviceMap.get(log.servicoId);
      return acc + (srv ? log.quantidadeExecutada * srv.precoUnitario : 0);
    }, 0);

    const realizadoPct =
      valorTotalContrato > 0
        ? Number(Math.min(100, (valorAcumulado / valorTotalContrato) * 100).toFixed(1))
        : 0;

    return {
      semana: point.semana,
      dataLimite: point.dataLimite,
      previstoPct: point.previstoPct,
      realizadoPct: isFutureBeyondLatest ? null : realizadoPct,
      valorAcumulado,
    };
  });

  return {
    serviceSummaries,
    nucleoSummaries,
    curveS,
    valorTotalContrato,
    valorTotalMedido,
    avancoFisicoGlobal,
    previstoAtual,
    desvioCurvaS,
    rncsAbertas,
    rncsCriticasAbertas,
    apontamentosPendentes,
    latestLogDate,
  };
}

function parseIsoDateUTC(isoDate: string): Date | null {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
}

function toIsoDateUTC(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function computeDailyProductionLast30Days(
  logs: DailyLogEntry[],
  services: ServiceItem[],
  nucleoFilter = 'ALL'
): DailyProduction30dResult {
  const filteredLogs =
    nucleoFilter === 'ALL' ? logs : logs.filter((l) => l.nucleo === nucleoFilter);

  const serviceMap = new Map(services.map((s) => [s.id, s]));

  // Anchor the 30-day window to the latest logged date across the project (so historical/active works show real production immediately), falling back to today when empty
  const validDates = logs
    .map((l) => l.data)
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  const anchorIso =
    validDates.length > 0
      ? validDates[validDates.length - 1]
      : new Date().toISOString().slice(0, 10);

  const anchorDate = parseIsoDateUTC(anchorIso) ?? new Date();
  const pointsMap = new Map<string, DailyProductionPoint>();
  const orderedDates: string[] = [];

  for (let offset = 29; offset >= 0; offset--) {
    const dt = new Date(anchorDate.getTime() - offset * 86400000);
    const iso = toIsoDateUTC(dt);
    orderedDates.push(iso);
    const [, mm, dd] = iso.split('-');
    pointsMap.set(iso, {
      dateIso: iso,
      label: `${dd}/${mm}`,
      valorConferido: 0,
      valorPendente: 0,
      valorTotal: 0,
      qtdConferida: 0,
      qtdPendente: 0,
      qtdTotal: 0,
      efetivoTotal: 0,
      apontamentosCount: 0,
      entries: [],
    });
  }

  for (const log of filteredLogs) {
    const bucket = pointsMap.get(log.data);
    if (!bucket) continue;

    const srv = serviceMap.get(log.servicoId);
    const valor = srv ? log.quantidadeExecutada * srv.precoUnitario : 0;

    if (log.statusConferencia === 'Conferido') {
      bucket.valorConferido += valor;
      bucket.qtdConferida += log.quantidadeExecutada;
    } else {
      bucket.valorPendente += valor;
      bucket.qtdPendente += log.quantidadeExecutada;
    }

    bucket.valorTotal += valor;
    bucket.qtdTotal += log.quantidadeExecutada;
    bucket.efetivoTotal += log.efetivo;
    bucket.apontamentosCount += 1;
    bucket.entries.push({
      logId: log.id,
      nucleo: log.nucleo,
      equipe: log.equipe,
      servicoCodigo: srv?.codigo ?? '—',
      servicoDescricao: srv?.descricao ?? 'Serviço não encontrado',
      unidade: srv?.unidade ?? '',
      quantidade: log.quantidadeExecutada,
      valor,
      efetivo: log.efetivo,
      clima: log.clima,
      statusConferencia: log.statusConferencia,
    });
  }

  const points = orderedDates.map((iso) => {
    const p = pointsMap.get(iso)!;
    return {
      ...p,
      valorConferido: Number(p.valorConferido.toFixed(2)),
      valorPendente: Number(p.valorPendente.toFixed(2)),
      valorTotal: Number(p.valorTotal.toFixed(2)),
      qtdConferida: Number(p.qtdConferida.toFixed(2)),
      qtdPendente: Number(p.qtdPendente.toFixed(2)),
      qtdTotal: Number(p.qtdTotal.toFixed(2)),
    };
  });

  const activePoints = points.filter((p) => p.apontamentosCount > 0);
  const totalValor = points.reduce((acc, p) => acc + p.valorTotal, 0);
  const totalQtd = points.reduce((acc, p) => acc + p.qtdTotal, 0);
  const activeDays = activePoints.length;
  const averageActiveDayValor = activeDays > 0 ? totalValor / activeDays : 0;
  const averageActiveDayQtd = activeDays > 0 ? totalQtd / activeDays : 0;

  let peakDay: DailyProductionPoint | null = null;
  for (const p of activePoints) {
    if (!peakDay || p.valorTotal > peakDay.valorTotal) {
      peakDay = p;
    }
  }

  return {
    points,
    startDateIso: orderedDates[0],
    endDateIso: orderedDates[orderedDates.length - 1],
    totalValor,
    totalQtd,
    activeDays,
    averageActiveDayValor,
    averageActiveDayQtd,
    peakDay,
  };
}

function escapeCsvCell(value: string | number | undefined): string {
  const str = String(value ?? '');
  if (str.includes(';') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadCsvFile(filename: string, headers: string[], rows: (string | number | undefined)[][]) {
  const csvLines = [
    headers.map(escapeCsvCell).join(';'),
    ...rows.map((row) => row.map(escapeCsvCell).join(';')),
  ];
  // UTF-8 BOM for direct PT-BR Excel compatibility
  const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportDailyLogsToExcelCsv(logs: DailyLogEntry[], services: ServiceItem[]) {
  const serviceMap = new Map(services.map((s) => [s.id, s]));
  const headers = [
    'Data',
    'Núcleo / Frente',
    'Equipe',
    'Código Serviço',
    'Descrição do Serviço',
    'Unidade',
    'Qtd. Executada',
    'Preço Unitário (R$)',
    'Valor Medido (R$)',
    'Efetivo',
    'Clima',
    'Status Conferência',
    'Observações Técnicas',
  ];

  const rows = [...logs]
    .sort((a, b) => b.data.localeCompare(a.data))
    .map((log) => {
      const srv = serviceMap.get(log.servicoId);
      const valor = srv ? log.quantidadeExecutada * srv.precoUnitario : 0;
      return [
        formatDateBR(log.data),
        log.nucleo,
        log.equipe,
        srv?.codigo ?? '—',
        srv?.descricao ?? 'Serviço removido',
        srv?.unidade ?? '—',
        formatNumberBR(log.quantidadeExecutada, 2),
        srv ? formatNumberBR(srv.precoUnitario, 2) : '0,00',
        formatNumberBR(valor, 2),
        log.efetivo,
        log.clima,
        log.statusConferencia,
        log.observacoes,
      ];
    });

  downloadCsvFile(`obracampo_diario_consolidado_${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
}

export function exportMeasurementsToExcelCsv(summaries: ServiceMeasurementSummary[], boletim: string) {
  const headers = [
    'Código',
    'Núcleo',
    'Categoria',
    'Descrição do Serviço',
    'Unidade',
    'Qtd. Contratada',
    'Qtd. Anterior',
    'Qtd. Período',
    'Qtd. Acumulada',
    'Saldo',
    'Avanço Real (%)',
    'Alerta Aditivo',
    'Preço Unitário (R$)',
    'Valor Contratado (R$)',
    'Valor Período (R$)',
    'Valor Acumulado (R$)',
  ];

  const rows = summaries.map((item) => [
    item.service.codigo,
    item.service.nucleo,
    item.service.categoria,
    item.service.descricao,
    item.service.unidade,
    formatNumberBR(item.service.qtdContratada, 2),
    formatNumberBR(item.qtdAnterior, 2),
    formatNumberBR(item.qtdPeriodo, 2),
    formatNumberBR(item.qtdAcumulada, 2),
    formatNumberBR(item.saldo, 2),
    formatNumberBR(item.percentualReal, 1),
    item.alertaAditivo === 'excedido'
      ? 'ADITIVO NECESSÁRIO (>100%)'
      : item.alertaAditivo === 'atencao'
      ? 'ATENÇÃO (>=90%)'
      : 'Normal',
    formatNumberBR(item.service.precoUnitario, 2),
    formatNumberBR(item.valorContratado, 2),
    formatNumberBR(item.valorPeriodo, 2),
    formatNumberBR(item.valorMedido, 2),
  ]);

  const slug = boletim.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  downloadCsvFile(`obracampo_medicao_${slug}_${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
}

export function exportRncsToExcelCsv(rncs: RncRecord[]) {
  const headers = [
    'Código RNC',
    'Data Registro',
    'Núcleo',
    'Local Exato',
    'Equipe Responsável',
    'Categoria',
    'Norma de Referência',
    'Severidade',
    'Status',
    'Descrição da Não Conformidade',
    'Ação Corretiva',
    'Responsável pela Tratativa',
    'Prazo',
    'Data Encerramento',
  ];

  const rows = rncs.map((r) => [
    r.codigo,
    formatDateBR(r.dataRegistro),
    r.nucleo,
    r.localExato,
    r.equipeResponsavel,
    r.categoria,
    r.normaReferencia,
    r.severidade,
    r.status,
    r.descricao,
    r.acaoCorretiva,
    r.responsavelAcao,
    formatDateBR(r.prazo),
    r.dataEncerramento ? formatDateBR(r.dataEncerramento) : '',
  ]);

  downloadCsvFile(`obracampo_rncs_${new Date().toISOString().slice(0, 10)}.csv`, headers, rows);
}

export function compressImageToDataUrl(file: File, maxDimension = 1080): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler arquivo de imagem.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Arquivo de imagem inválido.'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          const ratio = Math.min(maxDimension / width, maxDimension / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(reader.result as string);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}
