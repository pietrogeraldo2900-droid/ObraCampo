import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { FieldWorkspaceState } from '../types/field';
import {
  computeGlobalMetrics,
  formatCurrencyBRL,
  formatDateBR,
  formatNumberBR,
} from './calculations';

export interface PdfReportOptions {
  includeMeasurement: boolean;
  includeDailyLogs: boolean;
  includeRncs: boolean;
  includeSignatures: boolean;
  selectedBulletinId?: string;
  selectedNucleo?: string;
  selectedResponsavel?: string;
}

export function buildFilteredReportState(
  state: FieldWorkspaceState,
  options: PdfReportOptions
): FieldWorkspaceState {
  const bulletinFilter = options.selectedBulletinId || 'todos';
  const nucleoFilter = options.selectedNucleo || 'Todos';
  const responsavelFilter = options.selectedResponsavel?.trim() || state.config.responsavelTecnico;

  let filteredLogs = state.logs;
  let boletimLabel = state.config.boletimAtual;

  if (bulletinFilter === 'aberto') {
    filteredLogs = state.logs.filter((l) => !l.boletimFechadoId);
    boletimLabel = `${state.config.boletimAtual} (Período em aberto)`;
  } else if (bulletinFilter !== 'todos') {
    const matched = state.bulletins.find((b) => b.id === bulletinFilter);
    if (matched) {
      filteredLogs = state.logs.filter((l) => l.boletimFechadoId === matched.id);
      boletimLabel = matched.periodoLabel
        ? `${matched.codigo} · ${matched.periodoLabel}`
        : matched.codigo;
    }
  }

  let filteredServices = state.services;
  let filteredRncs = state.rncs;
  let localizacaoLabel = state.config.localizacao;

  if (nucleoFilter !== 'Todos') {
    filteredServices = state.services.filter((s) => s.nucleo === nucleoFilter);
    filteredLogs = filteredLogs.filter((l) => l.nucleo === nucleoFilter);
    filteredRncs = state.rncs.filter((r) => r.nucleo === nucleoFilter);
    localizacaoLabel = `${state.config.localizacao} · ${nucleoFilter}`;
  }

  return {
    ...state,
    config: {
      ...state.config,
      boletimAtual: boletimLabel,
      localizacao: localizacaoLabel,
      responsavelTecnico: responsavelFilter,
    },
    services: filteredServices,
    logs: filteredLogs,
    rncs: filteredRncs,
  };
}

export interface ReportMeasurementRow {
  id: string;
  codigo: string;
  descricao: string;
  nucleo: string;
  unidade: string;
  qtdContratada: number;
  qtdAcumulada: number;
  percentualReal: number;
  valorMedido: number;
}

export interface ReportMeasurementSummary {
  rows: ReportMeasurementRow[];
  totalMedido: number;
  totalContrato: number;
  avancoFisicoGlobal: number;
  isFrozenSnapshot: boolean;
}

export function computeReportMeasurementView(
  rawState: FieldWorkspaceState,
  filteredState: FieldWorkspaceState,
  options: PdfReportOptions
): ReportMeasurementSummary {
  const bulletinFilter = options.selectedBulletinId || 'todos';
  const nucleoFilter = options.selectedNucleo || 'Todos';
  const liveMetrics = computeGlobalMetrics(filteredState);

  if (bulletinFilter !== 'todos' && bulletinFilter !== 'aberto') {
    const matched = rawState.bulletins.find((b) => b.id === bulletinFilter);
    if (matched && Array.isArray(matched.itensSnapshot) && matched.itensSnapshot.length > 0) {
      const rawServiceMap = new Map(rawState.services.map((s) => [s.id, s]));
      const rows: ReportMeasurementRow[] = [];
      let totalContrato = 0;

      for (const snap of matched.itensSnapshot) {
        const refService = rawServiceMap.get(snap.servicoId);
        const itemNucleo = snap.nucleo || refService?.nucleo || 'Frente Principal';
        if (nucleoFilter !== 'Todos' && itemNucleo !== nucleoFilter) {
          continue;
        }
        const qtdContratada = snap.qtdContratada ?? refService?.qtdContratada ?? 0;
        const precoUnitario =
          snap.precoUnitario ??
          refService?.precoUnitario ??
          (snap.qtdAcumulada > 0 ? snap.valorAcumulado / snap.qtdAcumulada : 0);
        const valorContratado = qtdContratada * precoUnitario;
        totalContrato += valorContratado;

        const percentualReal =
          qtdContratada > 0 ? (snap.qtdAcumulada / qtdContratada) * 100 : 0;

        rows.push({
          id: snap.servicoId,
          codigo: snap.codigo,
          descricao: snap.descricao,
          nucleo: itemNucleo,
          unidade: snap.unidade,
          qtdContratada,
          qtdAcumulada: snap.qtdAcumulada,
          percentualReal,
          valorMedido: snap.valorAcumulado,
        });
      }

      const totalMedido = rows.reduce((acc, r) => acc + r.valorMedido, 0);
      const effectiveContrato = totalContrato > 0 ? totalContrato : liveMetrics.valorTotalContrato;
      const avancoFisicoGlobal =
        effectiveContrato > 0 ? (totalMedido / effectiveContrato) * 100 : 0;

      return {
        rows,
        totalMedido,
        totalContrato: effectiveContrato,
        avancoFisicoGlobal,
        isFrozenSnapshot: true,
      };
    }
  }

  return {
    rows: liveMetrics.serviceSummaries.map((row) => ({
      id: row.service.id,
      codigo: row.service.codigo,
      descricao: row.service.descricao,
      nucleo: row.service.nucleo,
      unidade: row.service.unidade,
      qtdContratada: row.service.qtdContratada,
      qtdAcumulada: row.qtdAcumulada,
      percentualReal: row.percentualReal,
      valorMedido: row.valorMedido,
    })),
    totalMedido: liveMetrics.valorTotalMedido,
    totalContrato: liveMetrics.valorTotalContrato,
    avancoFisicoGlobal: liveMetrics.avancoFisicoGlobal,
    isFrozenSnapshot: false,
  };
}

interface LoadedImage {
  dataUrl: string;
  width: number;
  height: number;
}

function loadImageAsJpegDataUrl(src: string): Promise<LoadedImage | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const maxSide = 900;
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;
        if (width > maxSide || height > maxSide) {
          const ratio = Math.min(maxSide / width, maxSide / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve({
          dataUrl: canvas.toDataURL('image/jpeg', 0.82),
          width,
          height,
        });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function getLastTableY(doc: jsPDF, fallbackY: number): number {
  const internal = doc as unknown as { lastAutoTable?: { finalY?: number } };
  return internal.lastAutoTable?.finalY ?? fallbackY;
}

export async function generateTechnicalPdfReport(
  rawState: FieldWorkspaceState,
  options: PdfReportOptions
): Promise<string> {
  const state = buildFilteredReportState(rawState, options);
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 14;
  const contentWidth = pageWidth - marginX * 2;
  const bottomLimit = pageHeight - 18;

  const metrics = computeGlobalMetrics(state);
  const measurementView = computeReportMeasurementView(rawState, state, options);
  const serviceMap = new Map(state.services.map((s) => [s.id, s]));
  const emissionDate = formatDateBR(new Date().toISOString().slice(0, 10));

  let cursorY = 15;

  const ensureSpace = (neededHeight: number) => {
    if (cursorY + neededHeight > bottomLimit) {
      doc.addPage();
      cursorY = 16;
    }
  };

  // --- Header Block ---
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 76, 129); // #0F4C81
  doc.text('OBRACAMPO  |  RELATÓRIO TÉCNICO DE FISCALIZAÇÃO E MEDIÇÃO', marginX, cursorY);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `${state.config.boletimAtual}   |   Emissão: ${emissionDate}`,
    pageWidth - marginX,
    cursorY,
    { align: 'right' }
  );

  cursorY += 5.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  const titleLines = doc.splitTextToSize(state.config.nomeObra, contentWidth);
  doc.text(titleLines, marginX, cursorY);
  cursorY += titleLines.length * 6 + 1;

  // Solid header divider
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.6);
  doc.line(marginX, cursorY, pageWidth - marginX, cursorY);
  cursorY += 5;

  // Contract metadata grid (4 columns)
  const metaCols = [
    { label: 'CONTRATO', value: state.config.numeroContrato },
    { label: 'CONTRATANTE', value: state.config.contratante },
    { label: 'LOCALIZAÇÃO', value: state.config.localizacao },
    { label: 'FISCALIZAÇÃO TÉCNICA', value: state.config.responsavelTecnico },
  ];
  const colW = contentWidth / 4;
  let maxMetaLines = 1;
  metaCols.forEach((col, i) => {
    const x = marginX + i * colW;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(col.label, x, cursorY);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    const valLines = doc.splitTextToSize(col.value || '-', colW - 3);
    maxMetaLines = Math.max(maxMetaLines, valLines.length);
    doc.text(valLines, x, cursorY + 4);
  });
  cursorY += 4 + maxMetaLines * 4 + 4;

  // Executive Summary Strip (4 bordered boxes)
  const kpiHeight = 16;
  const kpiData = [
    {
      label: 'Avanço Físico Global',
      value: `${formatNumberBR(measurementView.avancoFisicoGlobal, 1)}%`,
      accent: false,
    },
    {
      label: measurementView.isFrozenSnapshot
        ? 'Acumulado no Fechamento'
        : 'Valor Medido Acumulado',
      value: formatCurrencyBRL(measurementView.totalMedido),
      accent: true,
    },
    {
      label: 'Valor Total do Contrato',
      value: formatCurrencyBRL(measurementView.totalContrato),
      accent: false,
    },
    {
      label: 'RNCs Abertas / Total',
      value: `${metrics.rncsAbertas} / ${state.rncs.length}`,
      accent: false,
    },
  ];

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.rect(marginX, cursorY, contentWidth, kpiHeight);

  kpiData.forEach((kpi, idx) => {
    const x = marginX + idx * colW;
    if (idx > 0) {
      doc.line(x, cursorY, x, cursorY + kpiHeight);
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(kpi.label, x + 3, cursorY + 5.5);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    if (kpi.accent) {
      doc.setTextColor(15, 76, 129);
    } else {
      doc.setTextColor(15, 23, 42);
    }
    doc.text(kpi.value, x + 3, cursorY + 12.2);
  });

  cursorY += kpiHeight + 8;

  let sectionIndex = 1;

  const drawSectionHeading = (title: string) => {
    ensureSpace(16);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text(`${sectionIndex}. ${title}`, marginX, cursorY);
    sectionIndex += 1;
    cursorY += 2;
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.line(marginX, cursorY, pageWidth - marginX, cursorY);
    cursorY += 4;
  };

  // --- Section 1: Boletim de Medição ---
  if (options.includeMeasurement) {
    drawSectionHeading(
      measurementView.isFrozenSnapshot
        ? 'Boletim de Medição Consolidado (Memória Congelada do Fechamento)'
        : 'Boletim de Medição Consolidado por Serviço'
    );

    const bodyRows = measurementView.rows.map((row) => [
      row.codigo,
      `${row.descricao}\n${row.nucleo}`,
      `${formatNumberBR(row.qtdContratada, 1)} ${row.unidade}`,
      `${formatNumberBR(row.qtdAcumulada, 1)} ${row.unidade}`,
      `${formatNumberBR(row.percentualReal, 1)}%`,
      formatCurrencyBRL(row.valorMedido),
    ]);

    autoTable(doc, {
      startY: cursorY,
      margin: { left: marginX, right: marginX },
      head: [['Código', 'Serviço / Núcleo', 'Contrat.', 'Acum.', '% Av.', 'Medido (R$)']],
      body: bodyRows,
      foot: [
        [
          { content: 'Total Medido Acumulado', colSpan: 5, styles: { halign: 'left' } },
          { content: formatCurrencyBRL(measurementView.totalMedido), styles: { halign: 'right' } },
        ],
      ],
      styles: {
        font: 'helvetica',
        fontSize: 8,
        cellPadding: 2.5,
        textColor: [30, 41, 59],
        lineColor: [226, 232, 240],
        lineWidth: 0.2,
      },
      headStyles: {
        fillColor: [15, 76, 129],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      footStyles: {
        fillColor: [241, 245, 249],
        textColor: [15, 76, 129],
        fontStyle: 'bold',
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
      columnStyles: {
        0: { cellWidth: 18, fontStyle: 'bold' },
        1: { cellWidth: 'auto' },
        2: { halign: 'right', cellWidth: 22 },
        3: { halign: 'right', cellWidth: 22 },
        4: { halign: 'right', cellWidth: 16 },
        5: { halign: 'right', cellWidth: 28, fontStyle: 'bold' },
      },
    });

    cursorY = getLastTableY(doc, cursorY + 30) + 8;
  }

  // --- Section 2: Diário Consolidado ---
  if (options.includeDailyLogs) {
    drawSectionHeading(`Registros Diários de Execução em Campo (${state.logs.length} apontamentos)`);

    const sortedLogs = [...state.logs].sort((a, b) => b.data.localeCompare(a.data));
    const logRows = sortedLogs.map((log) => {
      const srv = serviceMap.get(log.servicoId);
      const extras: string[] = [];
      if (log.fotoUrl) extras.push('Foto anexada');
      if (typeof log.latitude === 'number' && typeof log.longitude === 'number') {
        extras.push(`GPS: ${log.latitude.toFixed(4)}, ${log.longitude.toFixed(4)}`);
      }
      const extraSuffix = extras.length > 0 ? `\n[${extras.join(' | ')}]` : '';
      return [
        formatDateBR(log.data),
        `${log.nucleo}\n${log.equipe}`,
        `${srv?.codigo ?? '-'} — ${srv?.descricao ?? 'Serviço removido'}\n${log.observacoes}${extraSuffix}`,
        `${formatNumberBR(log.quantidadeExecutada, 1)} ${srv?.unidade ?? ''}`,
        log.statusConferencia,
      ];
    });

    autoTable(doc, {
      startY: cursorY,
      margin: { left: marginX, right: marginX },
      head: [['Data', 'Núcleo / Equipe', 'Serviço e Observações', 'Qtd.', 'Status']],
      body: logRows.length > 0 ? logRows : [['-', '-', 'Nenhum apontamento registrado', '-', '-']],
      styles: {
        font: 'helvetica',
        fontSize: 7.8,
        cellPadding: 2.4,
        textColor: [30, 41, 59],
        lineColor: [226, 232, 240],
        lineWidth: 0.2,
      },
      headStyles: {
        fillColor: [15, 76, 129],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
      columnStyles: {
        0: { cellWidth: 20 },
        1: { cellWidth: 38 },
        2: { cellWidth: 'auto' },
        3: { halign: 'right', cellWidth: 22, fontStyle: 'bold' },
        4: { halign: 'right', cellWidth: 20 },
      },
    });

    cursorY = getLastTableY(doc, cursorY + 30) + 8;
  }

  // --- Section 3: Fichas Fotográficas de RNC ---
  if (options.includeRncs) {
    drawSectionHeading(
      `Relatório Fotográfico de Não Conformidades e Segurança (${state.rncs.length} registros)`
    );

    if (state.rncs.length === 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      doc.text('Nenhuma não conformidade registrada neste boletim.', marginX, cursorY + 3);
      cursorY += 10;
    } else {
      for (const rnc of state.rncs) {
        const loadedBefore = rnc.fotoUrl ? await loadImageAsJpegDataUrl(rnc.fotoUrl) : null;
        const loadedAfter = rnc.fotoCorrecaoUrl
          ? await loadImageAsJpegDataUrl(rnc.fotoCorrecaoUrl)
          : null;

        const hasBefore = Boolean(loadedBefore);
        const hasAfter = Boolean(loadedAfter);
        const hasAnyPhoto = hasBefore || hasAfter;
        const hasBothPhotos = hasBefore && hasAfter;
        const photoZoneWidth = hasBothPhotos ? 76 : hasAnyPhoto ? 56 : 0;
        const textColWidth = hasAnyPhoto ? contentWidth - photoZoneWidth - 6 : contentWidth - 8;

        doc.setFontSize(8);
        const localLines = doc.splitTextToSize(rnc.localExato, textColWidth);
        const normaLines = doc.splitTextToSize(rnc.normaReferencia, textColWidth);
        const descLines = doc.splitTextToSize(`Constatação: ${rnc.descricao}`, textColWidth);
        const actionLines = doc.splitTextToSize(`Ação corretiva: ${rnc.acaoCorretiva}`, textColWidth);
        const respLines = doc.splitTextToSize(
          `Responsável: ${rnc.responsavelAcao}  |  Prazo: ${formatDateBR(rnc.prazo)}${
            rnc.dataEncerramento ? `  |  Encerrada: ${formatDateBR(rnc.dataEncerramento)}` : ''
          }`,
          textColWidth
        );

        const textBlockHeight =
          10 +
          localLines.length * 3.8 +
          normaLines.length * 3.6 +
          descLines.length * 3.6 +
          actionLines.length * 3.6 +
          respLines.length * 3.6 +
          10;

        const cardHeight = Math.max(textBlockHeight, hasAnyPhoto ? 50 : 34);
        ensureSpace(cardHeight + 4);

        const cardTop = cursorY;
        doc.setDrawColor(203, 213, 225);
        doc.setLineWidth(0.3);
        doc.rect(marginX, cardTop, contentWidth, cardHeight);

        // Card header row
        const innerX = marginX + 4;
        let innerY = cardTop + 5.5;

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(15, 23, 42);
        doc.text(
          `${rnc.codigo}  |  ${formatDateBR(rnc.dataRegistro)}  |  ${rnc.nucleo}`,
          innerX,
          innerY
        );

        const statusStr = `${rnc.severidade} / ${rnc.status}`;
        if (rnc.severidade === 'Crítica' || rnc.status === 'Aberta') {
          doc.setTextColor(185, 28, 28);
        } else if (rnc.status === 'Encerrada') {
          doc.setTextColor(21, 128, 61);
        } else {
          doc.setTextColor(180, 83, 9);
        }
        doc.text(statusStr, marginX + textColWidth + 3, innerY, { align: 'right' });

        innerY += 2.2;
        doc.setDrawColor(226, 232, 240);
        doc.line(innerX, innerY, marginX + textColWidth + 3, innerY);
        innerY += 4.2;

        // Local
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.2);
        doc.setTextColor(15, 23, 42);
        doc.text(localLines, innerX, innerY);
        innerY += localLines.length * 3.8 + 1;

        // Norma
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.6);
        doc.setTextColor(15, 76, 129);
        doc.text(normaLines, innerX, innerY);
        innerY += normaLines.length * 3.6 + 1.5;

        // Description
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.8);
        doc.setTextColor(51, 65, 85);
        doc.text(descLines, innerX, innerY);
        innerY += descLines.length * 3.6 + 1.5;

        // Action
        doc.text(actionLines, innerX, innerY);
        innerY += actionLines.length * 3.6 + 2;

        // Responsibility & Deadline
        doc.setFontSize(7.4);
        doc.setTextColor(100, 116, 139);
        doc.text(respLines, innerX, innerY);

        // Embedded Photographic Evidence on right (Antes × Depois)
        if (hasBothPhotos && loadedBefore && loadedAfter) {
          const singleW = 34;
          const singleH = 28;
          const gap = 3;
          const rightStartX = marginX + contentWidth - (singleW * 2 + gap + 3);
          const boxY = cardTop + 7.5;

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(6.5);
          doc.setTextColor(185, 28, 28);
          doc.text('ANTES (OCORRÊNCIA)', rightStartX, cardTop + 5.5);
          doc.addImage(loadedBefore.dataUrl, 'JPEG', rightStartX, boxY, singleW, singleH);
          doc.setDrawColor(203, 213, 225);
          doc.rect(rightStartX, boxY, singleW, singleH);
          if (rnc.fotoLegenda) {
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(6);
            doc.setTextColor(100, 116, 139);
            const capLines = doc.splitTextToSize(rnc.fotoLegenda, singleW).slice(0, 2);
            doc.text(capLines, rightStartX, boxY + singleH + 3);
          }

          const afterX = rightStartX + singleW + gap;
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(6.5);
          doc.setTextColor(21, 128, 61);
          doc.text('DEPOIS (CORREÇÃO)', afterX, cardTop + 5.5);
          doc.addImage(loadedAfter.dataUrl, 'JPEG', afterX, boxY, singleW, singleH);
          doc.setDrawColor(203, 213, 225);
          doc.rect(afterX, boxY, singleW, singleH);
          if (rnc.fotoCorrecaoLegenda) {
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(6);
            doc.setTextColor(100, 116, 139);
            const capLines = doc.splitTextToSize(rnc.fotoCorrecaoLegenda, singleW).slice(0, 2);
            doc.text(capLines, afterX, boxY + singleH + 3);
          }
        } else if (loadedBefore || loadedAfter) {
          const photo = loadedBefore ?? loadedAfter!;
          const caption = loadedBefore ? rnc.fotoLegenda : rnc.fotoCorrecaoLegenda;
          const boxX = marginX + contentWidth - 54;
          const boxY = cardTop + 4;
          const boxW = 50;
          const boxH = 37.5;
          doc.addImage(photo.dataUrl, 'JPEG', boxX, boxY, boxW, boxH);
          doc.setDrawColor(203, 213, 225);
          doc.rect(boxX, boxY, boxW, boxH);

          if (caption) {
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(6.5);
            doc.setTextColor(100, 116, 139);
            const capLines = doc.splitTextToSize(caption, boxW).slice(0, 2);
            doc.text(capLines, boxX, boxY + boxH + 3.2);
          }
        }

        cursorY = cardTop + cardHeight + 4;
      }
      cursorY += 4;
    }
  }

  // --- Section 4: Quadro de Assinaturas ---
  if (options.includeSignatures) {
    ensureSpace(34);
    cursorY += 8;
    const sigWidth = (contentWidth - 16) / 3;
    const sigBlocks = [
      {
        name: state.config.responsavelTecnico,
        role: state.config.cargoResponsavel,
        sub: state.config.registroConselho,
      },
      {
        name: 'Engenharia / Coordenação',
        role: state.config.contratante,
        sub: 'Aprovação Técnica',
      },
      {
        name: 'Preposto da Contratada',
        role: 'Ciência de Medição e RNCs',
        sub: `Data: ____/____/${new Date().getFullYear()}`,
      },
    ];

    sigBlocks.forEach((sig, i) => {
      const x = marginX + i * (sigWidth + 8);
      const centerX = x + sigWidth / 2;

      doc.setDrawColor(100, 116, 139);
      doc.setLineWidth(0.35);
      doc.line(x, cursorY + 12, x + sigWidth, cursorY + 12);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(15, 23, 42);
      doc.text(sig.name, centerX, cursorY + 16.5, { align: 'center', maxWidth: sigWidth });

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.4);
      doc.setTextColor(100, 116, 139);
      doc.text(sig.role, centerX, cursorY + 20.5, { align: 'center', maxWidth: sigWidth });
      doc.text(sig.sub, centerX, cursorY + 24.5, { align: 'center', maxWidth: sigWidth });
    });
  }

  // --- Running Footer on All Pages ---
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageHeight - 12, pageWidth - marginX, pageHeight - 12);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `ObraCampo  |  ${state.config.numeroContrato}  |  Emitido em ${emissionDate}`,
      marginX,
      pageHeight - 7.5
    );
    doc.text(`Página ${p} de ${totalPages}`, pageWidth - marginX, pageHeight - 7.5, {
      align: 'right',
    });
  }

  const slug = state.config.boletimAtual
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  const filename = `obracampo_relatorio_${slug || 'tecnico'}_${new Date()
    .toISOString()
    .slice(0, 10)}.pdf`;

  // Use Blob download via anchor to guarantee reliable download even inside sandboxed iframes
  const pdfBlob = doc.output('blob');
  const blobUrl = URL.createObjectURL(pdfBlob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);

  return filename;
}
