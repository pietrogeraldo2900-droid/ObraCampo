import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  Loader2,
  Pencil,
  RotateCcw,
  Save,
  Upload,
} from 'lucide-react';
import { FieldWorkspaceState, ProjectConfig, ProjectSummary } from '../types/field';
import {
  computeGlobalMetrics,
  exportDailyLogsToExcelCsv,
  exportMeasurementsToExcelCsv,
  exportRncsToExcelCsv,
  formatCurrencyBRL,
  formatDateBR,
  formatNumberBR,
} from '../utils/calculations';
import {
  buildFilteredReportState,
  computeReportMeasurementView,
  PdfReportOptions,
} from '../utils/pdfReport';
import { EvidenceImage } from './EvidenceImage';

interface ReportViewProps {
  state: FieldWorkspaceState;
  projects: ProjectSummary[];
  switchingProject: boolean;
  onSelectProject: (projectId: string) => void;
  reportOptions: PdfReportOptions;
  onChangeReportOptions: (next: PdfReportOptions) => void;
  isGeneratingPdf: boolean;
  pdfFeedback: string | null;
  onGeneratePdf: () => void;
  onUpdateConfig: (config: ProjectConfig) => void;
  onImportWorkspace: (nextState: FieldWorkspaceState) => void;
  onResetDemoData: () => void;
}

export function ReportView({
  state,
  projects,
  switchingProject,
  onSelectProject,
  reportOptions,
  onChangeReportOptions,
  isGeneratingPdf,
  pdfFeedback,
  onGeneratePdf,
  onUpdateConfig,
  onImportWorkspace,
  onResetDemoData,
}: ReportViewProps) {
  const [configForm, setConfigForm] = useState<ProjectConfig>(state.config);
  const [editContractOpen, setEditContractOpen] = useState(false);
  const [configSaved, setConfigSaved] = useState(false);
  const [importFeedback, setImportFeedback] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    setConfigForm(state.config);
  }, [state.config]);

  const { includeMeasurement, includeDailyLogs, includeRncs, includeSignatures } = reportOptions;

  const selectedBulletinId = reportOptions.selectedBulletinId || 'todos';
  const selectedNucleo = reportOptions.selectedNucleo || 'Todos';
  const selectedResponsavel =
    reportOptions.selectedResponsavel || state.config.responsavelTecnico;

  const nucleoOptions = useMemo(() => {
    return Array.from(
      new Set([
        'Todos',
        ...state.catalogs.nucleos.map((n) => n.nome),
        ...state.services.map((s) => s.nucleo),
        ...state.logs.map((l) => l.nucleo),
        ...state.rncs.map((r) => r.nucleo),
      ])
    );
  }, [state.catalogs.nucleos, state.services, state.logs, state.rncs]);

  const responsavelOptions = useMemo(() => {
    const names = new Set<string>();
    if (state.config.responsavelTecnico.trim()) {
      names.add(state.config.responsavelTecnico.trim());
    }
    for (const nuc of state.catalogs.nucleos) {
      if (nuc.responsavel?.trim()) names.add(nuc.responsavel.trim());
    }
    for (const eq of state.catalogs.equipes) {
      if (eq.encarregado?.trim()) names.add(eq.encarregado.trim());
    }
    return Array.from(names);
  }, [state.config.responsavelTecnico, state.catalogs.nucleos, state.catalogs.equipes]);

  // Reset filters gracefully if project changed and selected bulletin/nucleo no longer exists
  useEffect(() => {
    const validBulletin =
      selectedBulletinId === 'todos' ||
      selectedBulletinId === 'aberto' ||
      state.bulletins.some((b) => b.id === selectedBulletinId);
    const validNucleo = nucleoOptions.includes(selectedNucleo);
    const validResp = responsavelOptions.includes(selectedResponsavel);

    if (!validBulletin || !validNucleo || !validResp) {
      onChangeReportOptions({
        ...reportOptions,
        selectedBulletinId: validBulletin ? selectedBulletinId : 'todos',
        selectedNucleo: validNucleo ? selectedNucleo : 'Todos',
        selectedResponsavel: validResp ? selectedResponsavel : state.config.responsavelTecnico,
      });
    }
  }, [
    state.projectId,
    state.bulletins,
    state.config.responsavelTecnico,
    nucleoOptions,
    responsavelOptions,
    selectedBulletinId,
    selectedNucleo,
    selectedResponsavel,
    reportOptions,
    onChangeReportOptions,
  ]);

  const filteredState = useMemo(
    () => buildFilteredReportState(state, reportOptions),
    [state, reportOptions]
  );

  const importInputRef = useRef<HTMLInputElement | null>(null);
  const metrics = useMemo(() => computeGlobalMetrics(filteredState), [filteredState]);
  const measurementView = useMemo(
    () => computeReportMeasurementView(state, filteredState, reportOptions),
    [state, filteredState, reportOptions]
  );
  const serviceMap = useMemo(
    () => new Map(filteredState.services.map((s) => [s.id, s])),
    [filteredState.services]
  );

  const handleSaveConfig = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateConfig(configForm);
    setConfigSaved(true);
    setTimeout(() => setConfigSaved(false), 2500);
  };

  const handleDownloadJsonBackup = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `obracampo_backup_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as FieldWorkspaceState;
        if (!parsed.config || !Array.isArray(parsed.services) || !Array.isArray(parsed.logs) || !Array.isArray(parsed.rncs)) {
          setImportFeedback('Arquivo JSON fora do padrão ObraCampo.');
          return;
        }
        onImportWorkspace(parsed);
        setConfigForm(parsed.config);
        setImportFeedback('Backup restaurado com sucesso.');
        setTimeout(() => setImportFeedback(null), 3500);
      } catch {
        setImportFeedback('Não foi possível ler o arquivo JSON selecionado.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const emissionDate = formatDateBR(new Date().toISOString().slice(0, 10));

  return (
    <div className="space-y-6">
      {/* Controls & Contract Settings (hidden on print) */}
      <div className="no-print space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-slate-200">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
              Relatório Técnico PDF & Exportação
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Personalize o cabeçalho contratual, selecione as seções técnicas e baixe o documento A4 em PDF.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 shrink-0">
            {pdfFeedback && (
              <span className="text-xs font-medium text-emerald-700 whitespace-nowrap">
                {pdfFeedback}
              </span>
            )}
            <button
              type="button"
              disabled={isGeneratingPdf}
              onClick={onGeneratePdf}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              {isGeneratingPdf ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              {isGeneratingPdf ? 'Gerando PDF...' : 'Baixar Relatório PDF'}
            </button>
          </div>
        </div>

        {/* Two-column settings & exports */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Filter Selectors Panel + Optional Collapsible Contract Editor */}
          <div className="xl:col-span-8 bg-white border border-slate-200 rounded-lg p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Filtros do Relatório — Obra e Responsável Técnico
                </h2>
                <p className="text-xs text-slate-500">
                  Selecione o contrato, boletim, núcleo e responsável que sairão no documento PDF e nas planilhas CSV.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditContractOpen((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Pencil className="w-3.5 h-3.5 text-slate-500" />
                Editar dados do contrato
                {editContractOpen ? (
                  <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                )}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Obra / Contrato
                </label>
                <select
                  aria-label="Selecionar obra para o relatório"
                  disabled={switchingProject}
                  value={state.projectId}
                  onChange={(e) => onSelectProject(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81] disabled:opacity-60"
                >
                  {projects.map((proj) => (
                    <option key={proj.id} value={proj.id}>
                      {proj.numeroContrato} — {proj.nomeObra}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Boletim de Medição
                </label>
                <select
                  aria-label="Filtrar boletim de medição no relatório"
                  value={selectedBulletinId}
                  onChange={(e) =>
                    onChangeReportOptions({
                      ...reportOptions,
                      selectedBulletinId: e.target.value,
                    })
                  }
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                >
                  <option value="todos">
                    Acumulado Geral ({state.config.boletimAtual})
                  </option>
                  <option value="aberto">
                    Somente período em aberto ({state.config.boletimAtual})
                  </option>
                  {state.bulletins.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.codigo} — {b.periodoLabel || formatDateBR(b.dataFechamento)} (Fechado)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Núcleo / Frente de Serviço
                </label>
                <select
                  aria-label="Filtrar núcleo no relatório"
                  value={selectedNucleo}
                  onChange={(e) =>
                    onChangeReportOptions({
                      ...reportOptions,
                      selectedNucleo: e.target.value,
                    })
                  }
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                >
                  {nucleoOptions.map((n) => (
                    <option key={n} value={n}>
                      {n === 'Todos' ? 'Todos os núcleos da obra' : n}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Responsável Técnico / Fiscal (Cabeçalho e Assinatura)
                </label>
                <select
                  aria-label="Selecionar responsável técnico no relatório"
                  value={selectedResponsavel}
                  onChange={(e) =>
                    onChangeReportOptions({
                      ...reportOptions,
                      selectedResponsavel: e.target.value,
                    })
                  }
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                >
                  {responsavelOptions.map((resp) => (
                    <option key={resp} value={resp}>
                      {resp}
                      {resp === state.config.responsavelTecnico ? ' (Titular do contrato)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Quiet Read-Only Contract Metadata Summary */}
            <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <span className="text-slate-400 block">Contratante</span>
                <span className="font-medium text-slate-800">{state.config.contratante}</span>
              </div>
              <div>
                <span className="text-slate-400 block">Município / Localização</span>
                <span className="font-medium text-slate-800">{state.config.localizacao}</span>
              </div>
              <div>
                <span className="text-slate-400 block">Função / Conselho</span>
                <span className="font-medium text-slate-800">
                  {state.config.cargoResponsavel} · {state.config.registroConselho}
                </span>
              </div>
            </div>

            {configSaved && (
              <p className="text-xs font-medium text-emerald-700">
                Dados contratuais atualizados com sucesso.
              </p>
            )}

            {/* Collapsible Contract Editor (only visible when user clicks "Editar dados do contrato") */}
            {editContractOpen && (
              <form
                onSubmit={handleSaveConfig}
                className="pt-4 border-t border-slate-200 space-y-4"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Nome da Obra / Projeto
                    </label>
                    <input
                      type="text"
                      value={configForm.nomeObra}
                      onChange={(e) => setConfigForm({ ...configForm, nomeObra: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#0F4C81]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Número do Contrato
                    </label>
                    <input
                      type="text"
                      value={configForm.numeroContrato}
                      onChange={(e) =>
                        setConfigForm({ ...configForm, numeroContrato: e.target.value })
                      }
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-[#0F4C81]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Boletim de Medição Atual
                    </label>
                    <input
                      type="text"
                      value={configForm.boletimAtual}
                      onChange={(e) =>
                        setConfigForm({ ...configForm, boletimAtual: e.target.value })
                      }
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:border-[#0F4C81]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Contratante / Cliente
                    </label>
                    <input
                      type="text"
                      value={configForm.contratante}
                      onChange={(e) =>
                        setConfigForm({ ...configForm, contratante: e.target.value })
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#0F4C81]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Município / Localização
                    </label>
                    <input
                      type="text"
                      value={configForm.localizacao}
                      onChange={(e) =>
                        setConfigForm({ ...configForm, localizacao: e.target.value })
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#0F4C81]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Responsável Técnico Titular
                    </label>
                    <input
                      type="text"
                      value={configForm.responsavelTecnico}
                      onChange={(e) =>
                        setConfigForm({ ...configForm, responsavelTecnico: e.target.value })
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#0F4C81]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Função / Cargo
                    </label>
                    <input
                      type="text"
                      value={configForm.cargoResponsavel}
                      onChange={(e) =>
                        setConfigForm({ ...configForm, cargoResponsavel: e.target.value })
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#0F4C81]"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditContractOpen(false)}
                    className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65]"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Salvar dados do contrato
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Sections & Export Pack */}
          <div className="xl:col-span-4 bg-white border border-slate-200 rounded-lg p-6 space-y-5">
            <div className="space-y-2.5">
              <h2 className="text-base font-semibold text-slate-900">
                Seções no PDF A4
              </h2>
              <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeMeasurement}
                  onChange={(e) =>
                    onChangeReportOptions({
                      ...reportOptions,
                      includeMeasurement: e.target.checked,
                    })
                  }
                  className="rounded border-slate-300 accent-[#0F4C81]"
                />
                Planilha de Medição Acumulada
              </label>
              <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeDailyLogs}
                  onChange={(e) =>
                    onChangeReportOptions({
                      ...reportOptions,
                      includeDailyLogs: e.target.checked,
                    })
                  }
                  className="rounded border-slate-300 accent-[#0F4C81]"
                />
                Diário Consolidado de Campo
              </label>
              <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeRncs}
                  onChange={(e) =>
                    onChangeReportOptions({
                      ...reportOptions,
                      includeRncs: e.target.checked,
                    })
                  }
                  className="rounded border-slate-300 accent-[#0F4C81]"
                />
                Fichas Fotográficas de RNC
              </label>
              <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeSignatures}
                  onChange={(e) =>
                    onChangeReportOptions({
                      ...reportOptions,
                      includeSignatures: e.target.checked,
                    })
                  }
                  className="rounded border-slate-300 accent-[#0F4C81]"
                />
                Quadro de Assinaturas Técnicas
              </label>
            </div>

            <div className="pt-4 border-t border-slate-200 space-y-2">
              <h3 className="text-xs font-semibold text-slate-500">
                Exportação de Planilhas (Excel PT-BR)
              </h3>
              <button
                type="button"
                onClick={() => exportDailyLogsToExcelCsv(filteredState.logs, filteredState.services)}
                className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100 transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                  Base Consolidada do Diário (.csv)
                </span>
                <Download className="w-3.5 h-3.5 text-slate-400" />
              </button>
              <button
                type="button"
                onClick={() =>
                  exportMeasurementsToExcelCsv(
                    metrics.serviceSummaries,
                    filteredState.config.boletimAtual
                  )
                }
                className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100 transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                  Boletim de Medição (.csv)
                </span>
                <Download className="w-3.5 h-3.5 text-slate-400" />
              </button>
              <button
                type="button"
                onClick={() => exportRncsToExcelCsv(filteredState.rncs)}
                className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100 transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                  Relação de RNCs (.csv)
                </span>
                <Download className="w-3.5 h-3.5 text-slate-400" />
              </button>
            </div>

            <div className="pt-4 border-t border-slate-200 space-y-2.5">
              <h3 className="text-xs font-semibold text-slate-500">
                Backup Local dos Dados
              </h3>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleDownloadJsonBackup}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  Salvar JSON
                </button>
                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Restaurar
                </button>
                <input
                  ref={importInputRef}
                  type="file"
                  accept="application/json"
                  onChange={handleImportJson}
                  className="hidden"
                />
              </div>

              {importFeedback && (
                <p className="text-xs font-medium text-[#0F4C81]">{importFeedback}</p>
              )}

              {confirmReset ? (
                <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                  <span className="text-slate-600">Restaurar base inicial?</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onResetDemoData();
                        setConfirmReset(false);
                      }}
                      className="font-medium text-red-700 hover:underline"
                    >
                      Confirmar
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmReset(false)}
                      className="text-slate-500 hover:text-slate-800"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-800 pt-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Restaurar dados demonstrativos padrão
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Printable A4 Technical Report Preview */}
      <article className="print-surface bg-white border border-slate-300 rounded-lg p-8 lg:p-10 space-y-8 max-w-[980px] mx-auto">
        {/* Document Header Block */}
        <header className="border-b-2 border-slate-900 pb-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold tracking-wide text-[#0F4C81]">
                ObraCampo · Relatório Técnico de Fiscalização e Medição
              </p>
              <h2 className="text-xl font-bold text-slate-900 mt-1">
                {filteredState.config.nomeObra}
              </h2>
            </div>
            <div className="text-left sm:text-right text-xs font-mono tabular-nums text-slate-600 shrink-0">
              <div className="font-semibold text-slate-900">
                {filteredState.config.boletimAtual}
              </div>
              <div>Emissão: {emissionDate}</div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-200 text-xs">
            <div>
              <span className="text-slate-500 block">Contrato</span>
              <span className="font-mono font-semibold text-slate-900">
                {filteredState.config.numeroContrato}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Contratante</span>
              <span className="font-medium text-slate-900">
                {filteredState.config.contratante}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Localização</span>
              <span className="font-medium text-slate-900">
                {filteredState.config.localizacao}
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Fiscalização Técnica</span>
              <span className="font-medium text-slate-900">
                {filteredState.config.responsavelTecnico}
              </span>
            </div>
          </div>
        </header>

        {/* Executive Summary Strip */}
        <section className="grid grid-cols-2 sm:grid-cols-4 border border-slate-200 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          <div className="p-3.5">
            <span className="text-[11px] text-slate-500 block">Avanço Físico Global</span>
            <span className="text-lg font-bold font-mono tabular-nums text-slate-900">
              {formatNumberBR(measurementView.avancoFisicoGlobal, 1)}%
            </span>
          </div>
          <div className="p-3.5">
            <span className="text-[11px] text-slate-500 block">
              {measurementView.isFrozenSnapshot
                ? 'Acumulado no Fechamento'
                : 'Valor Medido Acumulado'}
            </span>
            <span className="text-lg font-bold font-mono tabular-nums text-[#0F4C81]">
              {formatCurrencyBRL(measurementView.totalMedido)}
            </span>
          </div>
          <div className="p-3.5">
            <span className="text-[11px] text-slate-500 block">Valor Total do Contrato</span>
            <span className="text-lg font-bold font-mono tabular-nums text-slate-900">
              {formatCurrencyBRL(measurementView.totalContrato)}
            </span>
          </div>
          <div className="p-3.5">
            <span className="text-[11px] text-slate-500 block">RNCs Abertas / Total</span>
            <span className="text-lg font-bold font-mono tabular-nums text-slate-900">
              {metrics.rncsAbertas} / {filteredState.rncs.length}
            </span>
          </div>
        </section>

        {/* 1. Boletim de Medição */}
        {includeMeasurement && (
          <section className="space-y-3">
            <h3 className="text-sm font-bold text-slate-900 border-b border-slate-200 pb-1.5">
              {measurementView.isFrozenSnapshot
                ? '1. Boletim de Medição Consolidado (Memória Congelada do Fechamento)'
                : '1. Boletim de Medição Consolidado por Serviço'}
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-y border-slate-200 text-slate-600">
                    <th className="py-2 px-2">Código</th>
                    <th className="py-2 px-2">Serviço / Núcleo</th>
                    <th className="py-2 px-2 text-right">Contrat.</th>
                    <th className="py-2 px-2 text-right">Acum.</th>
                    <th className="py-2 px-2 text-right">% Av.</th>
                    <th className="py-2 px-2 text-right">Medido (R$)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {measurementView.rows.map((row) => (
                    <tr key={row.id}>
                      <td className="py-2 px-2 font-mono font-semibold text-slate-800 whitespace-nowrap">
                        {row.codigo}
                      </td>
                      <td className="py-2 px-2">
                        <span className="font-medium text-slate-900">{row.descricao}</span>
                        <span className="text-slate-500 block">{row.nucleo}</span>
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatNumberBR(row.qtdContratada, 1)} {row.unidade}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                        {formatNumberBR(row.qtdAcumulada, 1)} {row.unidade}
                      </td>
                      <td
                        className={`py-2 px-2 text-right font-mono tabular-nums whitespace-nowrap ${
                          row.percentualReal > 100 ? 'font-semibold text-red-700' : ''
                        }`}
                      >
                        {formatNumberBR(row.percentualReal, 1)}%
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                        {formatCurrencyBRL(row.valorMedido)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-300 font-bold bg-slate-50">
                    <td colSpan={5} className="py-2.5 px-2 text-slate-800">
                      Total Medido Acumulado
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#0F4C81]">
                      {formatCurrencyBRL(measurementView.totalMedido)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
        )}

        {/* 2. Diário Consolidado */}
        {includeDailyLogs && (
          <section className="space-y-3">
            <h3 className="text-sm font-bold text-slate-900 border-b border-slate-200 pb-1.5">
              2. Registros Diários de Execução em Campo ({filteredState.logs.length} apontamentos)
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-y border-slate-200 text-slate-600">
                    <th className="py-2 px-2 whitespace-nowrap">Data</th>
                    <th className="py-2 px-2">Núcleo / Equipe</th>
                    <th className="py-2 px-2">Serviço & Observações</th>
                    <th className="py-2 px-2 text-right whitespace-nowrap">Qtd.</th>
                    <th className="py-2 px-2 text-right whitespace-nowrap">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {[...filteredState.logs]
                    .sort((a, b) => b.data.localeCompare(a.data))
                    .map((log) => {
                      const srv = serviceMap.get(log.servicoId);
                      return (
                        <tr key={log.id}>
                          <td className="py-2 px-2 font-mono tabular-nums whitespace-nowrap align-top">
                            {formatDateBR(log.data)}
                          </td>
                          <td className="py-2 px-2 align-top">
                            <div className="font-medium text-slate-900">{log.nucleo}</div>
                            <div className="text-slate-500">{log.equipe}</div>
                          </td>
                          <td className="py-2 px-2 align-top">
                            <div className="font-medium text-slate-900">
                              {srv?.codigo} — {srv?.descricao}
                            </div>
                            <div className="text-slate-600">{log.observacoes}</div>
                            {(log.fotoUrl ||
                              (typeof log.latitude === 'number' &&
                                typeof log.longitude === 'number')) && (
                              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                                {log.fotoUrl && (
                                  <img
                                    src={log.fotoUrl}
                                    alt={log.fotoLegenda || 'Foto do apontamento'}
                                    className="w-10 h-10 rounded object-cover border border-slate-200"
                                  />
                                )}
                                {typeof log.latitude === 'number' &&
                                  typeof log.longitude === 'number' && (
                                    <span className="font-mono">
                                      GPS: {log.latitude.toFixed(4)}, {log.longitude.toFixed(4)}
                                    </span>
                                  )}
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold whitespace-nowrap align-top">
                            {formatNumberBR(log.quantidadeExecutada, 1)} {srv?.unidade}
                          </td>
                          <td className="py-2 px-2 text-right whitespace-nowrap align-top">
                            {log.statusConferencia}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* 3. Fichas Fotográficas de RNC */}
        {includeRncs && (
          <section className="space-y-4">
            <h3 className="text-sm font-bold text-slate-900 border-b border-slate-200 pb-1.5">
              3. Relatório Fotográfico de Não Conformidades e Segurança ({filteredState.rncs.length}{' '}
              registros)
            </h3>
            <div className="space-y-4">
              {filteredState.rncs.map((rnc) => (
                <div
                  key={rnc.id}
                  className="print-break-inside-avoid border border-slate-200 rounded-md p-4 grid grid-cols-1 sm:grid-cols-12 gap-4 items-start"
                >
                  <div className="sm:col-span-8 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
                      <span className="font-mono font-bold text-slate-900">
                        {rnc.codigo} · {formatDateBR(rnc.dataRegistro)} · {rnc.nucleo}
                      </span>
                      <span className="font-semibold text-slate-800">
                        {rnc.severidade} / {rnc.status}
                      </span>
                    </div>
                    <p className="font-semibold text-slate-900">{rnc.localExato}</p>
                    <p className="text-[#0F4C81] font-medium">{rnc.normaReferencia}</p>
                    <p className="text-slate-700 leading-relaxed">
                      <strong>Constatação:</strong> {rnc.descricao}
                    </p>
                    <p className="text-slate-700 leading-relaxed">
                      <strong>Ação Corretiva:</strong> {rnc.acaoCorretiva}
                    </p>
                    <p className="text-slate-500 font-mono tabular-nums pt-1">
                      Responsável: {rnc.responsavelAcao} · Prazo: {formatDateBR(rnc.prazo)}
                    </p>
                  </div>
                  <div className="sm:col-span-4">
                    {rnc.fotoCorrecaoUrl ? (
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <p className="text-[10px] font-semibold text-red-700">Antes</p>
                          <EvidenceImage
                            src={rnc.fotoUrl}
                            alt={`Antes ${rnc.codigo}`}
                            caption={rnc.fotoLegenda}
                          />
                        </div>
                        <div className="space-y-1">
                          <p className="text-[10px] font-semibold text-emerald-700">Depois</p>
                          <EvidenceImage
                            src={rnc.fotoCorrecaoUrl}
                            alt={`Depois ${rnc.codigo}`}
                            caption={rnc.fotoCorrecaoLegenda}
                          />
                        </div>
                      </div>
                    ) : (
                      <EvidenceImage
                        src={rnc.fotoUrl}
                        alt={`Registro fotográfico ${rnc.codigo}`}
                        caption={rnc.fotoLegenda}
                      />
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* 4. Assinaturas */}
        {includeSignatures && (
          <section className="print-break-inside-avoid pt-8 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-8 text-center text-xs">
            <div className="pt-8 border-t border-slate-400">
              <p className="font-semibold text-slate-900">
                {filteredState.config.responsavelTecnico}
              </p>
              <p className="text-slate-500">{filteredState.config.cargoResponsavel}</p>
              <p className="text-slate-400 font-mono mt-0.5">
                {filteredState.config.registroConselho}
              </p>
            </div>
            <div className="pt-8 border-t border-slate-400">
              <p className="font-semibold text-slate-900">Engenharia / Coordenação</p>
              <p className="text-slate-500">{filteredState.config.contratante}</p>
              <p className="text-slate-400 mt-0.5">Aprovação Técnica</p>
            </div>
            <div className="pt-8 border-t border-slate-400">
              <p className="font-semibold text-slate-900">Preposto da Contratada</p>
              <p className="text-slate-500">Ciência de Medição e RNCs</p>
              <p className="text-slate-400 font-mono mt-0.5">
                Data: ____/____/{new Date().getFullYear()}
              </p>
            </div>
          </section>
        )}
      </article>
    </div>
  );
}
