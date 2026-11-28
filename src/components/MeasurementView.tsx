import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  DailyLogEntry,
  MeasurementBulletin,
  ProjectCatalogs,
  ServiceItem,
} from '../types/field';
import {
  computeServiceMeasurements,
  exportMeasurementsToExcelCsv,
  extractBulletinCode,
  formatCurrencyBRL,
  formatDateBR,
  formatNumberBR,
  generateNextServiceCode,
  suggestNextBulletinLabel,
} from '../utils/calculations';
import {
  downloadServicesImportTemplateCsv,
  ParsedSpreadsheetResult,
  parseServicesSpreadsheet,
  toServicePayloads,
} from '../utils/spreadsheetImport';

interface MeasurementViewProps {
  boletimAtual: string;
  services: ServiceItem[];
  logs: DailyLogEntry[];
  bulletins: MeasurementBulletin[];
  catalogs: ProjectCatalogs;
  onAddService: (item: Omit<ServiceItem, 'id'>) => void;
  onBatchImportServices: (items: Array<Omit<ServiceItem, 'id'>>) => void;
  onUpdateService: (item: ServiceItem) => void;
  onDeleteService: (id: string) => void;
  onCloseBulletin: (bulletin: MeasurementBulletin, proximoBoletim: string) => void;
}

export function MeasurementView({
  boletimAtual,
  services,
  logs,
  bulletins,
  catalogs,
  onAddService,
  onBatchImportServices,
  onUpdateService,
  onDeleteService,
  onCloseBulletin,
}: MeasurementViewProps) {
  const [selectedNucleo, setSelectedNucleo] = useState<string>('Todos');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingService, setEditingService] = useState<ServiceItem | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Close bulletin modal states
  const [closeModalOpen, setCloseModalOpen] = useState(false);
  const [closingCode, setClosingCode] = useState('');
  const [closingPeriodo, setClosingPeriodo] = useState('');
  const [closingDate, setClosingDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [closingNotes, setClosingNotes] = useState('');
  const [nextBulletinLabel, setNextBulletinLabel] = useState('');
  const [expandedBulletinId, setExpandedBulletinId] = useState<string | null>(null);

  // Spreadsheet import modal states
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const [importError, setImportError] = useState('');
  const [importFileName, setImportFileName] = useState('');
  const [importPreview, setImportPreview] = useState<ParsedSpreadsheetResult | null>(null);
  const importFileRef = useRef<HTMLInputElement | null>(null);

  const catalogNucleoNames = useMemo(
    () =>
      Array.from(
        new Set([
          ...catalogs.nucleos.map((n) => n.nome),
          ...services.map((s) => s.nucleo),
        ])
      ),
    [catalogs.nucleos, services]
  );
  const catalogCategorias = useMemo(
    () =>
      Array.from(
        new Set([...catalogs.categorias, ...services.map((s) => s.categoria)])
      ),
    [catalogs.categorias, services]
  );
  const catalogUnidades = useMemo(
    () =>
      Array.from(
        new Set([...catalogs.unidades, ...services.map((s) => s.unidade)])
      ),
    [catalogs.unidades, services]
  );

  // Service form fields
  const [codigo, setCodigo] = useState('');
  const [nucleo, setNucleo] = useState(catalogs.nucleos[0]?.nome ?? 'Frente Principal');
  const [categoria, setCategoria] = useState(catalogs.categorias[0] ?? 'Civil');
  const [descricao, setDescricao] = useState('');
  const [unidade, setUnidade] = useState(catalogs.unidades[0] ?? 'm');
  const [qtdContratada, setQtdContratada] = useState('');
  const [precoUnitario, setPrecoUnitario] = useState('');
  const [formError, setFormError] = useState('');

  const allSummaries = useMemo(
    () => computeServiceMeasurements(services, logs),
    [services, logs]
  );

  const nucleos = useMemo(() => {
    const set = new Set<string>([
      'Todos',
      ...catalogs.nucleos.map((n) => n.nome),
      ...services.map((s) => s.nucleo),
    ]);
    return Array.from(set);
  }, [catalogs.nucleos, services]);

  const filteredSummaries = useMemo(() => {
    if (selectedNucleo === 'Todos') return allSummaries;
    return allSummaries.filter((s) => s.service.nucleo === selectedNucleo);
  }, [allSummaries, selectedNucleo]);

  const globalTotals = useMemo(() => {
    const contratado = allSummaries.reduce((acc, s) => acc + s.valorContratado, 0);
    const anterior = allSummaries.reduce((acc, s) => acc + s.valorAnterior, 0);
    const periodo = allSummaries.reduce((acc, s) => acc + s.valorPeriodo, 0);
    const medido = allSummaries.reduce((acc, s) => acc + s.valorMedido, 0);
    const openLogsCount = logs.filter((l) => !l.boletimFechadoId).length;
    return { contratado, anterior, periodo, medido, openLogsCount };
  }, [allSummaries, logs]);

  const totals = useMemo(() => {
    const contratado = filteredSummaries.reduce((acc, s) => acc + s.valorContratado, 0);
    const anterior = filteredSummaries.reduce((acc, s) => acc + s.valorAnterior, 0);
    const periodo = filteredSummaries.reduce((acc, s) => acc + s.valorPeriodo, 0);
    const medido = filteredSummaries.reduce((acc, s) => acc + s.valorMedido, 0);
    const saldo = Math.max(0, contratado - medido);
    const pct = contratado > 0 ? Math.min(100, (medido / contratado) * 100) : 0;
    return { contratado, anterior, periodo, medido, saldo, pct };
  }, [filteredSummaries]);

  const additiveAlerts = useMemo(() => {
    const excedidos = allSummaries.filter((s) => s.alertaAditivo === 'excedido');
    const atencao = allSummaries.filter((s) => s.alertaAditivo === 'atencao');
    return { excedidos, atencao, total: excedidos.length + atencao.length };
  }, [allSummaries]);

  const openCloseBulletinModal = () => {
    const code = extractBulletinCode(boletimAtual, bulletins.length + 1);
    const parts = boletimAtual.split('·').map((p) => p.trim());
    setClosingCode(code);
    setClosingPeriodo(parts[1] || boletimAtual);
    setClosingDate(new Date().toISOString().slice(0, 10));
    setClosingNotes('');
    setNextBulletinLabel(suggestNextBulletinLabel(boletimAtual, bulletins.length));
    setCloseModalOpen(true);
  };

  const handleConfirmCloseBulletin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!closingCode.trim() || !nextBulletinLabel.trim()) return;

    const itensSnapshot = allSummaries
      .filter((row) => row.qtdPeriodo > 0 || row.qtdAcumulada > 0)
      .map((row) => ({
        servicoId: row.service.id,
        codigo: row.service.codigo,
        descricao: row.service.descricao,
        unidade: row.service.unidade,
        nucleo: row.service.nucleo,
        qtdContratada: row.service.qtdContratada,
        precoUnitario: row.service.precoUnitario,
        qtdAnterior: row.qtdAnterior,
        qtdPeriodo: row.qtdPeriodo,
        qtdAcumulada: row.qtdAcumulada,
        valorPeriodo: row.valorPeriodo,
        valorAcumulado: row.valorMedido,
      }));

    const newBulletin: MeasurementBulletin = {
      id: `bm-${Date.now()}`,
      codigo: closingCode.trim().toUpperCase(),
      periodoLabel: closingPeriodo.trim() || closingCode.trim(),
      dataFechamento: closingDate,
      observacoes:
        closingNotes.trim() ||
        `Fechamento consolidado de ${globalTotals.openLogsCount} apontamento(s) do período.`,
      valorAnterior: Number(globalTotals.anterior.toFixed(2)),
      valorPeriodo: Number(globalTotals.periodo.toFixed(2)),
      valorAcumulado: Number(globalTotals.medido.toFixed(2)),
      itensSnapshot,
    };

    onCloseBulletin(newBulletin, nextBulletinLabel.trim());
    setCloseModalOpen(false);
  };

  const openNewService = () => {
    setEditingService(null);
    setCodigo(generateNextServiceCode(services));
    setNucleo(catalogs.nucleos[0]?.nome ?? 'Frente Principal');
    setCategoria(catalogs.categorias[0] ?? 'Civil');
    setDescricao('');
    setUnidade(catalogs.unidades[0] ?? 'm');
    setQtdContratada('');
    setPrecoUnitario('');
    setFormError('');
    setIsModalOpen(true);
  };

  const openEditService = (srv: ServiceItem) => {
    setEditingService(srv);
    setCodigo(srv.codigo);
    setNucleo(srv.nucleo);
    setCategoria(srv.categoria);
    setDescricao(srv.descricao);
    setUnidade(srv.unidade);
    setQtdContratada(String(srv.qtdContratada));
    setPrecoUnitario(String(srv.precoUnitario));
    setFormError('');
    setIsModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const qtd = Number(qtdContratada.replace(',', '.'));
    const unit = Number(precoUnitario.replace(',', '.'));

    if (!codigo.trim() || !descricao.trim()) {
      setFormError('Preencha o código e a descrição do serviço.');
      return;
    }
    if (!Number.isFinite(qtd) || qtd <= 0 || !Number.isFinite(unit) || unit <= 0) {
      setFormError('Quantidade contratada e preço unitário devem ser maiores que zero.');
      return;
    }

    const payload: Omit<ServiceItem, 'id'> = {
      codigo: codigo.trim().toUpperCase(),
      nucleo: nucleo.trim(),
      categoria: categoria.trim(),
      descricao: descricao.trim(),
      unidade: unidade.trim(),
      qtdContratada: qtd,
      precoUnitario: unit,
    };

    if (editingService) {
      onUpdateService({ ...payload, id: editingService.id });
    } else {
      onAddService(payload);
    }
    setIsModalOpen(false);
  };

  const openImportModal = () => {
    setImportError('');
    setImportFileName('');
    setImportPreview(null);
    setImportModalOpen(true);
  };

  const handleSpreadsheetFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportBusy(true);
    setImportError('');
    setImportFileName(file.name);
    try {
      const result = await parseServicesSpreadsheet(file, {
        nucleo: catalogs.nucleos[0]?.nome ?? 'Frente Principal',
        categoria: catalogs.categorias[0] ?? 'Civil',
        unidade: catalogs.unidades[0] ?? 'm',
        startCodeNumber: services.length + 1,
      });
      setImportPreview(result);
    } catch (err) {
      setImportPreview(null);
      setImportError(
        err instanceof Error ? err.message : 'Não foi possível ler a planilha selecionada.'
      );
    } finally {
      setImportBusy(false);
      e.target.value = '';
    }
  };

  const handleConfirmSpreadsheetImport = () => {
    if (!importPreview || importPreview.validCount === 0) return;
    const payloads = toServicePayloads(importPreview.rows);
    if (payloads.length === 0) return;
    onBatchImportServices(payloads);
    setImportModalOpen(false);
    setImportPreview(null);
    setImportFileName('');
  };

  const importPreviewTotal = useMemo(() => {
    if (!importPreview) return 0;
    return importPreview.rows
      .filter((r) => r.valid)
      .reduce((acc, r) => acc + r.qtdContratada * r.precoUnitario, 0);
  }, [importPreview]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Referência ativa: <span className="font-mono font-semibold text-slate-800">{boletimAtual}</span> ·{' '}
            {bulletins.length} boletim{bulletins.length === 1 ? '' : 'ns'} fechado{bulletins.length === 1 ? '' : 's'}
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 mt-0.5">
            Boletim de Medição e Planilha Contratual
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Controle por período (Anterior, Período Atual e Acumulado), fechamento de boletins e alertas automáticos de aditivo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={openImportModal}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="w-4 h-4 text-[#0F4C81]" />
            Importar Planilha
          </button>
          <button
            type="button"
            onClick={() => exportMeasurementsToExcelCsv(filteredSummaries, boletimAtual)}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4 text-slate-500" />
            Exportar Excel
          </button>
          <button
            type="button"
            disabled={globalTotals.openLogsCount === 0}
            onClick={openCloseBulletinModal}
            title={
              globalTotals.openLogsCount === 0
                ? 'Não há apontamentos abertos no período atual para fechar.'
                : 'Congelar medições do período atual e avançar para o próximo boletim'
            }
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
          >
            <Lock className="w-4 h-4 text-[#0F4C81]" />
            Fechar Boletim
          </button>
          <button
            type="button"
            onClick={openNewService}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65] transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Novo Item
          </button>
        </div>
      </div>

      {/* Additive / Quantity Overrun Alert Strip */}
      {additiveAlerts.total > 0 && (
        <div
          className={`rounded-lg border px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            additiveAlerts.excedidos.length > 0
              ? 'bg-red-50 border-red-200 text-red-900'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle
              className={`w-4 h-4 mt-0.5 shrink-0 ${
                additiveAlerts.excedidos.length > 0 ? 'text-red-700' : 'text-amber-700'
              }`}
            />
            <div className="text-xs sm:text-sm space-y-0.5">
              <p className="font-semibold">
                {additiveAlerts.excedidos.length > 0
                  ? `Alerta de Aditivo Contratual: ${additiveAlerts.excedidos.length} serviço(s) ultrapassou 100% do contratado`
                  : `Atenção de Saldo: ${additiveAlerts.atencao.length} serviço(s) atingiu 90% ou mais do quantitativo contratado`}
              </p>
              <p className="text-xs opacity-90">
                Itens críticos:{' '}
                {[...additiveAlerts.excedidos, ...additiveAlerts.atencao]
                  .map(
                    (s) =>
                      `${s.service.codigo} (${formatNumberBR(s.percentualReal, 1)}%)`
                  )
                  .join(' · ')}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Summary Strip — 4 columns */}
      <div className="bg-white border border-slate-200 rounded-lg grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Valor Contratado</p>
          <p className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
            {formatCurrencyBRL(totals.contratado)}
          </p>
          <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
            Saldo: {formatCurrencyBRL(totals.saldo)}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Medido Anterior (Fechado)</p>
          <p className="text-xl font-semibold font-mono tabular-nums text-slate-800 mt-1">
            {formatCurrencyBRL(totals.anterior)}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            {bulletins.length} boletim{bulletins.length === 1 ? '' : 'ns'} consolidado{bulletins.length === 1 ? '' : 's'}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Medido no Período ({boletimAtual})</p>
          <p className="text-xl font-semibold font-mono tabular-nums text-[#0F4C81] mt-1">
            {formatCurrencyBRL(totals.periodo)}
          </p>
          <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
            {globalTotals.openLogsCount} apontamento{globalTotals.openLogsCount === 1 ? '' : 's'} em aberto
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Acumulado Total</p>
          <p className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
            {formatCurrencyBRL(totals.medido)}
          </p>
          <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
            Avanço financeiro: {formatNumberBR(totals.pct, 1)}%
          </p>
        </div>
      </div>

      {/* Filter Segmented Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
          {nucleos.map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setSelectedNucleo(n)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                selectedNucleo === n
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {n === 'Todos' ? 'Todos os núcleos' : n}
            </button>
          ))}
        </div>
        <span className="text-xs text-slate-500 font-mono tabular-nums">
          {filteredSummaries.length} itens contratuais listados
        </span>
      </div>

      {/* Measurement Data Grid */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-3 px-4 whitespace-nowrap">Código</th>
                <th className="py-3 px-4">Serviço / Núcleo</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Contratado</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Anterior</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">No Período</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Acumulado</th>
                <th className="py-3 px-3 whitespace-nowrap w-36">Avanço / Aditivo</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Período (R$)</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Acumulado (R$)</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredSummaries.map((row) => {
                const isExcedido = row.alertaAditivo === 'excedido';
                const isAtencao = row.alertaAditivo === 'atencao';
                return (
                  <tr
                    key={row.service.id}
                    className={`transition-colors ${
                      isExcedido
                        ? 'bg-red-50/40 hover:bg-red-50/70'
                        : isAtencao
                        ? 'bg-amber-50/35 hover:bg-amber-50/60'
                        : 'hover:bg-slate-50/70'
                    }`}
                  >
                    <td className="py-3.5 px-4 font-mono tabular-nums text-xs font-semibold text-[#0F4C81] whitespace-nowrap align-top">
                      {row.service.codigo}
                    </td>
                    <td className="py-3.5 px-4 align-top max-w-xs">
                      <div className="font-medium text-slate-900 leading-snug">
                        {row.service.descricao}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {row.service.nucleo} · {formatCurrencyBRL(row.service.precoUnitario)}/{row.service.unidade}
                      </div>
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap align-top">
                      {formatNumberBR(row.service.qtdContratada, 1)}{' '}
                      <span className="text-xs text-slate-500">{row.service.unidade}</span>
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap align-top">
                      {formatNumberBR(row.qtdAnterior, 1)}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums font-semibold text-[#0F4C81] whitespace-nowrap align-top">
                      {row.qtdPeriodo > 0 ? `+${formatNumberBR(row.qtdPeriodo, 1)}` : '0,0'}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap align-top">
                      <span className={isExcedido ? 'text-red-700' : isAtencao ? 'text-amber-700' : ''}>
                        {formatNumberBR(row.qtdAcumulada, 1)}
                      </span>{' '}
                      <span className="text-xs text-slate-500">{row.service.unidade}</span>
                    </td>
                    <td className="py-3.5 px-3 align-top">
                      <div className="space-y-1">
                        <div className="flex justify-between gap-2 text-xs font-mono tabular-nums">
                          <span
                            className={`font-medium ${
                              isExcedido
                                ? 'text-red-700 font-semibold'
                                : isAtencao
                                ? 'text-amber-700 font-semibold'
                                : 'text-slate-800'
                            }`}
                          >
                            {formatNumberBR(row.percentualReal, 1)}%
                          </span>
                          {isExcedido ? (
                            <span className="text-red-700 font-sans font-semibold">Aditivo</span>
                          ) : isAtencao ? (
                            <span className="text-amber-700 font-sans font-medium">≥90%</span>
                          ) : null}
                        </div>
                        <div className="w-full h-1.5 bg-slate-100 rounded-sm overflow-hidden">
                          <div
                            className={`h-full ${
                              isExcedido
                                ? 'bg-red-600'
                                : isAtencao
                                ? 'bg-amber-500'
                                : row.percentualReal >= 100
                                ? 'bg-emerald-600'
                                : 'bg-[#0F4C81]'
                            }`}
                            style={{ width: `${Math.min(100, row.percentualReal)}%` }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono tabular-nums text-xs font-medium text-[#0F4C81] whitespace-nowrap align-top">
                      {formatCurrencyBRL(row.valorPeriodo)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap align-top">
                      {formatCurrencyBRL(row.valorMedido)}
                    </td>
                    <td className="py-3.5 px-3 text-right whitespace-nowrap align-top">
                      {confirmDeleteId === row.service.id ? (
                        <div className="inline-flex items-center gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteService(row.service.id);
                              setConfirmDeleteId(null);
                            }}
                            className="font-medium text-red-700 hover:underline"
                          >
                            Confirmar
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="text-slate-500 hover:text-slate-800"
                          >
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditService(row.service)}
                            aria-label="Editar serviço"
                            className="p-1.5 text-slate-500 hover:text-[#0F4C81] hover:bg-slate-100 rounded transition-colors"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            disabled={row.logsCount > 0}
                            onClick={() => {
                              if (row.logsCount === 0) setConfirmDeleteId(row.service.id);
                            }}
                            aria-label="Excluir serviço"
                            title={
                              row.logsCount > 0
                                ? `Serviço protegido: possui ${row.logsCount} apontamento(s) vinculado(s) no Diário de Obra.`
                                : 'Excluir serviço da planilha'
                            }
                            className={`p-1.5 rounded transition-colors ${
                              row.logsCount > 0
                                ? 'text-slate-300 cursor-not-allowed'
                                : 'text-slate-500 hover:text-red-700 hover:bg-red-50'
                            }`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-sm">
                <td colSpan={7} className="py-3.5 px-4 text-slate-700">
                  Total Consolidado ({selectedNucleo === 'Todos' ? 'Todos os núcleos' : selectedNucleo})
                </td>
                <td className="py-3.5 px-3 text-right font-mono tabular-nums text-[#0F4C81] whitespace-nowrap">
                  {formatCurrencyBRL(totals.periodo)}
                </td>
                <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                  {formatCurrencyBRL(totals.medido)}
                </td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Historical Closed Bulletins */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Histórico de Boletins de Medição Fechados
            </h2>
            <p className="text-xs text-slate-500">
              Memória congelada por período para auditoria, faturamento e conferência de saldo.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {bulletins.length} registro{bulletins.length === 1 ? '' : 's'}
          </span>
        </div>

        {bulletins.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Nenhum boletim fechado ainda nesta obra. Use "Fechar Boletim" ao encerrar o período de medição.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {bulletins.map((bm) => {
              const isExpanded = expandedBulletinId === bm.id;
              return (
                <div key={bm.id} className="px-5 py-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-mono font-semibold text-[#0F4C81]">{bm.codigo}</span>
                        <span className="text-slate-300">·</span>
                        <span className="font-medium text-slate-900">{bm.periodoLabel}</span>
                        <span className="text-slate-300">·</span>
                        <span className="text-xs font-mono tabular-nums text-slate-500">
                          Fechado em {formatDateBR(bm.dataFechamento)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600">{bm.observacoes}</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 shrink-0">
                      <div className="text-right">
                        <span className="block text-[11px] text-slate-500">No Período</span>
                        <span className="text-sm font-mono tabular-nums font-semibold text-[#0F4C81]">
                          {formatCurrencyBRL(bm.valorPeriodo)}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="block text-[11px] text-slate-500">Acumulado</span>
                        <span className="text-sm font-mono tabular-nums font-semibold text-slate-900">
                          {formatCurrencyBRL(bm.valorAcumulado)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setExpandedBulletinId(isExpanded ? null : bm.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors whitespace-nowrap"
                      >
                        {isExpanded ? (
                          <>
                            Ocultar itens
                            <ChevronUp className="w-3.5 h-3.5" />
                          </>
                        ) : (
                          <>
                            Ver itens ({bm.itensSnapshot.length})
                            <ChevronDown className="w-3.5 h-3.5" />
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {isExpanded && bm.itensSnapshot.length > 0 && (
                    <div className="mt-3 pt-3 border-t border-slate-100 overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="text-slate-500 border-b border-slate-100">
                            <th className="py-2 pr-3">Código</th>
                            <th className="py-2 pr-3">Serviço</th>
                            <th className="py-2 px-2 text-right">Qtd. Anterior</th>
                            <th className="py-2 px-2 text-right">Qtd. Período</th>
                            <th className="py-2 px-2 text-right">Qtd. Acumulada</th>
                            <th className="py-2 pl-2 text-right">Medido no Período</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                          {bm.itensSnapshot.map((item) => (
                            <tr key={`${bm.id}-${item.servicoId}`}>
                              <td className="py-2 pr-3 font-mono font-semibold text-slate-800 whitespace-nowrap">
                                {item.codigo}
                              </td>
                              <td className="py-2 pr-3 text-slate-700">{item.descricao}</td>
                              <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                                {formatNumberBR(item.qtdAnterior, 1)} {item.unidade}
                              </td>
                              <td className="py-2 px-2 text-right font-mono tabular-nums font-medium text-[#0F4C81] whitespace-nowrap">
                                +{formatNumberBR(item.qtdPeriodo, 1)} {item.unidade}
                              </td>
                              <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                                {formatNumberBR(item.qtdAcumulada, 1)} {item.unidade}
                              </td>
                              <td className="py-2 pl-2 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                                {formatCurrencyBRL(item.valorPeriodo)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Close Bulletin Modal */}
      {closeModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="close-bm-title"
        >
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-lg shadow-lg overflow-hidden my-auto">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 id="close-bm-title" className="text-lg font-semibold text-slate-900">
                  Fechar Boletim de Medição
                </h2>
                <p className="text-xs text-slate-500">
                  Os {globalTotals.openLogsCount} apontamento(s) em aberto passarão para "Medido Anterior" e um novo período será aberto.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCloseModalOpen(false)}
                aria-label="Fechar"
                className="p-2 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmCloseBulletin} className="p-6 space-y-4">
              <div className="grid grid-cols-3 border border-slate-200 rounded-md divide-x divide-slate-200 bg-slate-50 text-xs">
                <div className="p-3">
                  <span className="text-slate-500 block">Anterior</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-800">
                    {formatCurrencyBRL(globalTotals.anterior)}
                  </span>
                </div>
                <div className="p-3">
                  <span className="text-slate-500 block">Neste Boletim</span>
                  <span className="font-mono tabular-nums font-semibold text-[#0F4C81]">
                    {formatCurrencyBRL(globalTotals.periodo)}
                  </span>
                </div>
                <div className="p-3">
                  <span className="text-slate-500 block">Acumulado</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900">
                    {formatCurrencyBRL(globalTotals.medido)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Código do BM
                  </label>
                  <input
                    type="text"
                    required
                    value={closingCode}
                    onChange={(e) => setClosingCode(e.target.value)}
                    placeholder="BM-03"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Referência / Período
                  </label>
                  <input
                    type="text"
                    required
                    value={closingPeriodo}
                    onChange={(e) => setClosingPeriodo(e.target.value)}
                    placeholder="Mai/2026"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Data de Fechamento
                  </label>
                  <input
                    type="date"
                    required
                    value={closingDate}
                    onChange={(e) => setClosingDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Próximo Boletim a Abrir Automaticamente
                </label>
                <input
                  type="text"
                  required
                  value={nextBulletinLabel}
                  onChange={(e) => setNextBulletinLabel(e.target.value)}
                  placeholder="BM-04 · Jun/2026"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Observações de Fechamento (opcional)
                </label>
                <textarea
                  rows={2}
                  value={closingNotes}
                  onChange={(e) => setClosingNotes(e.target.value)}
                  placeholder="Ex: Conferido em campo com preposto da contratada; liberado para faturamento."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                />
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setCloseModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65]"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Confirmar Fechamento
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add / Edit Service Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="service-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-xl shadow-lg overflow-hidden my-auto">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 id="service-modal-title" className="text-lg font-semibold text-slate-900">
                  {editingService ? 'Editar Item Contratual' : 'Novo Item da Planilha de Medição'}
                </h2>
                <p className="text-xs text-slate-500">
                  Cadastre serviços contratuais com unidade, quantidade prevista e preço unitário.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                aria-label="Fechar"
                className="p-2 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              {formError && (
                <div className="px-3.5 py-2.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Código do Item
                  </label>
                  <input
                    type="text"
                    required
                    value={codigo}
                    onChange={(e) => setCodigo(e.target.value)}
                    placeholder="Ex: SAN-09"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Núcleo / Frente
                  </label>
                  <input
                    type="text"
                    list="service-nucleos-list"
                    required
                    value={nucleo}
                    onChange={(e) => setNucleo(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                  />
                  <datalist id="service-nucleos-list">
                    {catalogNucleoNames.map((n) => (
                      <option key={n} value={n} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Descrição Técnica do Serviço
                </label>
                <input
                  type="text"
                  required
                  value={descricao}
                  onChange={(e) => setDescricao(e.target.value)}
                  placeholder="Ex: Assentamento de ramal de esgoto PVC DN 100 mm"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Disciplina / Categoria
                  </label>
                  <input
                    type="text"
                    list="service-cat-list"
                    required
                    value={categoria}
                    onChange={(e) => setCategoria(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                  />
                  <datalist id="service-cat-list">
                    {catalogCategorias.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Unidade
                  </label>
                  <select
                    value={unidade}
                    onChange={(e) => setUnidade(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                  >
                    {catalogUnidades.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Quantidade Contratada
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    value={qtdContratada}
                    onChange={(e) => setQtdContratada(e.target.value)}
                    placeholder="Ex: 250"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Preço Unitário (R$)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    value={precoUnitario}
                    onChange={(e) => setPrecoUnitario(e.target.value)}
                    placeholder="Ex: 145,80"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65]"
                >
                  {editingService ? 'Salvar Item' : 'Adicionar à Planilha'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Import Spreadsheet (.xlsx / .csv) Modal */}
      {importModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="import-spreadsheet-title"
        >
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-4xl shadow-lg overflow-hidden my-auto">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h2 id="import-spreadsheet-title" className="text-lg font-semibold text-slate-900">
                  Importar Planilha Orçamentária (.xlsx ou .csv)
                </h2>
                <p className="text-xs text-slate-500">
                  Mapeamento automático de colunas (Código, Descrição, Unidade, Quantidade, Preço Unitário, Núcleo e Categoria).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                aria-label="Fechar"
                className="p-2 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 bg-slate-50 border border-slate-200 rounded-md">
                <div className="text-xs text-slate-600 space-y-0.5">
                  <p className="font-semibold text-slate-800">
                    Envie sua planilha Excel (.xlsx) ou CSV (separado por ponto e vírgula ou vírgula)
                  </p>
                  <p>
                    Valores no padrão brasileiro (ex.: 1.250,50) são reconhecidos automaticamente.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={downloadServicesImportTemplateCsv}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5 text-slate-500" />
                    Baixar modelo (.csv)
                  </button>
                  <button
                    type="button"
                    disabled={importBusy}
                    onClick={() => importFileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65] disabled:opacity-60 whitespace-nowrap"
                  >
                    {importBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                    )}
                    {importBusy ? 'Lendo arquivo...' : 'Selecionar arquivo'}
                  </button>
                </div>
                <input
                  ref={importFileRef}
                  type="file"
                  accept=".xlsx,.csv,.tsv,.txt"
                  onChange={(e) => void handleSpreadsheetFileChange(e)}
                  className="hidden"
                />
              </div>

              {importError && (
                <div className="px-3.5 py-2.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md">
                  {importError}
                </div>
              )}

              {importPreview && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="font-medium text-slate-800">{importFileName}</span>
                      <span className="font-mono text-emerald-700 font-semibold">
                        {importPreview.validCount} válido{importPreview.validCount === 1 ? '' : 's'}
                      </span>
                      {importPreview.invalidCount > 0 && (
                        <span className="font-mono text-red-700 font-semibold">
                          {importPreview.invalidCount} ignorado{importPreview.invalidCount === 1 ? '' : 's'}
                        </span>
                      )}
                    </div>
                    <span className="font-mono tabular-nums text-slate-700">
                      Valor a adicionar:{' '}
                      <strong className="text-[#0F4C81]">{formatCurrencyBRL(importPreviewTotal)}</strong>
                    </span>
                  </div>

                  <div className="border border-slate-200 rounded-md overflow-hidden">
                    <div className="overflow-x-auto max-h-72 overflow-y-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-500">
                          <tr>
                            <th className="py-2 px-3">Linha</th>
                            <th className="py-2 px-3">Código</th>
                            <th className="py-2 px-3">Descrição / Núcleo</th>
                            <th className="py-2 px-3 text-right">Qtd.</th>
                            <th className="py-2 px-3 text-right">Unit. (R$)</th>
                            <th className="py-2 px-3 text-right">Total (R$)</th>
                            <th className="py-2 px-3">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {importPreview.rows.map((row) => (
                            <tr
                              key={`${row.lineNumber}-${row.codigo}`}
                              className={row.valid ? '' : 'bg-red-50/50 text-red-800'}
                            >
                              <td className="py-2 px-3 font-mono text-slate-400">#{row.lineNumber}</td>
                              <td className="py-2 px-3 font-mono font-semibold text-slate-800 whitespace-nowrap">
                                {row.codigo}
                              </td>
                              <td className="py-2 px-3">
                                <div className="font-medium text-slate-900">{row.descricao || '—'}</div>
                                <div className="text-[11px] text-slate-500">
                                  {row.nucleo} · {row.categoria}
                                </div>
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                                {row.qtdContratada > 0
                                  ? `${formatNumberBR(row.qtdContratada, 2)} ${row.unidade}`
                                  : '—'}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                                {row.precoUnitario > 0 ? formatCurrencyBRL(row.precoUnitario) : '—'}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                                {row.valid
                                  ? formatCurrencyBRL(row.qtdContratada * row.precoUnitario)
                                  : '—'}
                              </td>
                              <td className="py-2 px-3 whitespace-nowrap">
                                {row.valid ? (
                                  <span className="text-emerald-700 font-medium">Pronto</span>
                                ) : (
                                  <span className="text-red-700 font-medium">{row.error}</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setImportModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={!importPreview || importPreview.validCount === 0}
                  onClick={handleConfirmSpreadsheetImport}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65] disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Importar {importPreview?.validCount ?? 0} item(ns)
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
