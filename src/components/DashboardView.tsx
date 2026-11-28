import { useMemo, useState } from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Download, Pencil, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import {
  AppSection,
  FieldWorkspaceState,
  PlannedCurvePoint,
  RncSeverity,
  RncStatus,
} from '../types/field';
import {
  computeDailyProductionLast30Days,
  computeGlobalMetrics,
  DailyProductionPoint,
  exportDailyLogsToExcelCsv,
  formatCurrencyBRL,
  formatDateBR,
  formatNumberBR,
  generatePlannedCurve,
} from '../utils/calculations';

interface DashboardViewProps {
  state: FieldWorkspaceState;
  onNavigate: (section: AppSection) => void;
  onInspectRncs: (filter: { status?: RncStatus | 'Vencidas'; severity?: RncSeverity }) => void;
  onUpdatePlannedCurve: (curve: PlannedCurvePoint[]) => void;
  onOpenNewLog: () => void;
  onOpenNewRnc: () => void;
}

type DailyChartMetric = 'valor' | 'volume';

function formatCompactBRL(value: number): string {
  if (value >= 1_000_000) return `R$ ${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `R$ ${Math.round(value / 1_000)}k`;
  return `R$ ${Math.round(value)}`;
}

interface RncChartSlice {
  key: string;
  name: string;
  count: number;
  pct: number;
  color: string;
}

const RNC_STATUS_META: Array<{ key: RncStatus; label: string; color: string }> = [
  { key: 'Aberta', label: 'Aberta', color: '#B91C1C' },
  { key: 'Em Tratativa', label: 'Em tratamento', color: '#D97706' },
  { key: 'Encerrada', label: 'Encerrada', color: '#059669' },
];

const RNC_SEVERITY_META: Array<{ key: RncSeverity; label: string; color: string }> = [
  { key: 'Crítica', label: 'Crítica', color: '#B91C1C' },
  { key: 'Alta', label: 'Alta', color: '#D97706' },
  { key: 'Média', label: 'Média', color: '#0F4C81' },
  { key: 'Baixa', label: 'Baixa', color: '#64748B' },
];

export function DashboardView({
  state,
  onNavigate,
  onInspectRncs,
  onUpdatePlannedCurve,
  onOpenNewLog,
  onOpenNewRnc,
}: DashboardViewProps) {
  const [dailyMetric, setDailyMetric] = useState<DailyChartMetric>('valor');
  const [dailyNucleoFilter, setDailyNucleoFilter] = useState<string>('ALL');
  const [selectedDayIso, setSelectedDayIso] = useState<string | null>(null);
  const [hoveredStatusKey, setHoveredStatusKey] = useState<string | null>(null);
  const [hoveredSeverityKey, setHoveredSeverityKey] = useState<string | null>(null);

  // Curva S editor modal
  const [curveModalOpen, setCurveModalOpen] = useState(false);
  const [curveDraft, setCurveDraft] = useState<PlannedCurvePoint[]>([]);
  const [curveError, setCurveError] = useState('');

  const metrics = computeGlobalMetrics(state);
  const serviceMap = new Map(state.services.map((s) => [s.id, s]));
  const todayIso = new Date().toISOString().slice(0, 10);

  const overdueRncsCount = useMemo(
    () =>
      state.rncs.filter((r) => r.status !== 'Encerrada' && Boolean(r.prazo) && r.prazo < todayIso)
        .length,
    [state.rncs, todayIso]
  );

  const openCurveModal = () => {
    const base =
      state.plannedCurve.length > 0
        ? state.plannedCurve.map((p) => ({ ...p }))
        : generatePlannedCurve(state.config.dataInicio, state.config.dataPrevistaFim);
    setCurveDraft(base);
    setCurveError('');
    setCurveModalOpen(true);
  };

  const handleSaveCurve = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = curveDraft
      .map((p) => ({
        semana: p.semana.trim(),
        dataLimite: p.dataLimite.trim(),
        previstoPct: Math.max(0, Math.min(100, Number(p.previstoPct))),
      }))
      .filter((p) => p.semana && p.dataLimite && Number.isFinite(p.previstoPct));

    if (cleaned.length < 2) {
      setCurveError('Informe pelo menos 2 marcos cronológicos para montar a Curva S.');
      return;
    }

    const sorted = [...cleaned].sort((a, b) => a.dataLimite.localeCompare(b.dataLimite));
    onUpdatePlannedCurve(sorted);
    setCurveModalOpen(false);
  };

  const daily30d = useMemo(
    () => computeDailyProductionLast30Days(state.logs, state.services, dailyNucleoFilter),
    [state.logs, state.services, dailyNucleoFilter]
  );

  const selectedDayPoint: DailyProductionPoint | null = useMemo(() => {
    if (!selectedDayIso) return null;
    const match = daily30d.points.find((p) => p.dateIso === selectedDayIso);
    return match && match.apontamentosCount > 0 ? match : null;
  }, [daily30d.points, selectedDayIso]);

  const recentLogs = [...state.logs]
    .sort((a, b) => b.data.localeCompare(a.data))
    .slice(0, 5);

  const openRncs = state.rncs
    .filter((r) => r.status !== 'Encerrada')
    .sort((a, b) => {
      const rank = { Crítica: 0, Alta: 1, Média: 2, Baixa: 3 };
      return rank[a.severidade] - rank[b.severidade];
    });

  const rncStatusDistribution = useMemo(() => {
    const total = state.rncs.length;
    const all: RncChartSlice[] = RNC_STATUS_META.map((meta) => {
      const count = state.rncs.filter((r) => r.status === meta.key).length;
      return {
        key: meta.key,
        name: meta.label,
        count,
        pct: total > 0 ? (count / total) * 100 : 0,
        color: meta.color,
      };
    });
    return {
      total,
      all,
      active: all.filter((item) => item.count > 0),
    };
  }, [state.rncs]);

  const rncSeverityDistribution = useMemo(() => {
    const total = state.rncs.length;
    const all: RncChartSlice[] = RNC_SEVERITY_META.map((meta) => {
      const count = state.rncs.filter((r) => r.severidade === meta.key).length;
      return {
        key: meta.key,
        name: meta.label,
        count,
        pct: total > 0 ? (count / total) * 100 : 0,
        color: meta.color,
      };
    });
    return {
      total,
      all,
      active: all.filter((item) => item.count > 0),
    };
  }, [state.rncs]);

  const desvioLabel =
    metrics.desvioCurvaS >= 0
      ? `+${formatNumberBR(metrics.desvioCurvaS, 1)} p.p. acima do previsto`
      : `${formatNumberBR(metrics.desvioCurvaS, 1)} p.p. abaixo do previsto`;

  return (
    <div className="space-y-6">
      {/* Project Context Header */}
      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-slate-200">
        <div className="space-y-1">
          <p className="text-xs font-medium text-slate-500">
            {state.config.numeroContrato} · {state.config.boletimAtual} · {state.config.localizacao}
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            {state.config.nomeObra}
          </h1>
          <p className="text-sm text-slate-600">
            Fiscalização técnica: <span className="font-medium text-slate-800">{state.config.responsavelTecnico}</span> · {state.config.contratante}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => exportDailyLogsToExcelCsv(state.logs, state.services)}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4 text-slate-500" />
            Exportar Excel (CSV)
          </button>
          <button
            type="button"
            onClick={onOpenNewLog}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65] transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Lançar Apontamento
          </button>
        </div>
      </section>

      {/* Single-elevation 4-column KPI strip separated by hairline vertical dividers */}
      <section
        aria-label="Indicadores executivos da obra"
        className="bg-white border border-slate-200 rounded-lg grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200"
      >
        <div className="p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500">Avanço Físico Global</p>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-semibold font-mono tabular-nums text-slate-900">
              {formatNumberBR(metrics.avancoFisicoGlobal, 1)}%
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              / {formatNumberBR(metrics.previstoAtual, 0)}% prev.
            </span>
          </div>
          <p
            className={`text-xs font-medium ${
              metrics.desvioCurvaS >= -3 ? 'text-emerald-700' : 'text-amber-700'
            }`}
          >
            {desvioLabel}
          </p>
        </div>

        <div className="p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500">Medição Acumulada</p>
          <div className="text-2xl xl:text-[26px] font-semibold font-mono tabular-nums text-slate-900 leading-tight">
            {formatCurrencyBRL(metrics.valorTotalMedido)}
          </div>
          <p className="text-xs text-slate-500 font-mono tabular-nums">
            Contrato: {formatCurrencyBRL(metrics.valorTotalContrato)}
          </p>
        </div>

        <div className="p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500">Apontamentos de Campo</p>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-semibold font-mono tabular-nums text-slate-900">
              {state.logs.length}
            </span>
            <span className="text-xs text-slate-500">
              registros em {metrics.nucleoSummaries.length} núcleos
            </span>
          </div>
          <p
            className={`text-xs font-medium ${
              metrics.apontamentosPendentes > 0 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {metrics.apontamentosPendentes > 0
              ? `${metrics.apontamentosPendentes} aguardando conferência`
              : 'Todos conferidos pela fiscalização'}
          </p>
        </div>

        <div className="p-5 space-y-1.5">
          <p className="text-xs font-medium text-slate-500">Não Conformidades (RNC)</p>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-semibold font-mono tabular-nums text-slate-900">
              {metrics.rncsAbertas}
            </span>
            <span className="text-xs text-slate-500">
              abertas ou em tratativa
            </span>
          </div>
          {overdueRncsCount > 0 ? (
            <button
              type="button"
              onClick={() => onInspectRncs({ status: 'Vencidas' })}
              className="text-xs font-semibold text-red-700 hover:underline text-left"
            >
              {overdueRncsCount} com prazo vencido
              {metrics.rncsCriticasAbertas > 0
                ? ` · ${metrics.rncsCriticasAbertas} alta/crítica`
                : ''}
            </button>
          ) : (
            <p
              className={`text-xs font-medium ${
                metrics.rncsCriticasAbertas > 0 ? 'text-red-700' : 'text-emerald-700'
              }`}
            >
              {metrics.rncsCriticasAbertas > 0
                ? `${metrics.rncsCriticasAbertas} de severidade alta ou crítica`
                : 'Sem pendências críticas ativas'}
            </p>
          )}
        </div>
      </section>

      {/* Main Analytical Row: Curva S (Focal Anchor) + Avanço por Núcleo */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        {/* Curva S Chart */}
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-lg p-6 flex flex-col justify-between">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Curva S — Avanço Físico Previsto × Realizado
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Percentual acumulado ponderado pelo valor contratual dos serviços executados
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 shrink-0">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-4 h-0.5 bg-[#0F4C81] inline-block" />
                Realizado (%)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-4 border-t-2 border-dashed border-slate-400 inline-block" />
                Previsto (%)
              </span>
              <button
                type="button"
                onClick={openCurveModal}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#0F4C81] bg-slate-50 border border-slate-200 rounded hover:bg-slate-100 transition-colors whitespace-nowrap"
              >
                <Pencil className="w-3 h-3" />
                Editar Curva S
              </button>
            </div>
          </div>

          <div className="h-[290px] w-full pt-5">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={metrics.curveS}
                margin={{ top: 8, right: 12, left: -12, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="realizadoArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0F4C81" stopOpacity={0.14} />
                    <stop offset="95%" stopColor="#0F4C81" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="semana"
                  tick={{ fill: '#64748B', fontSize: 12 }}
                  axisLine={{ stroke: '#CBD5E1' }}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, 100]}
                  tickFormatter={(v) => `${v}%`}
                  tick={{ fill: '#64748B', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  content={({ active, payload, label }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const point = payload[0].payload;
                    return (
                      <div className="bg-white border border-slate-200 rounded-md p-3 shadow-sm text-xs space-y-1">
                        <p className="font-semibold text-slate-900">
                          {label} · até {formatDateBR(point.dataLimite)}
                        </p>
                        <p className="text-slate-600 font-mono tabular-nums">
                          Previsto: <strong className="text-slate-900">{formatNumberBR(point.previstoPct, 1)}%</strong>
                        </p>
                        {point.realizadoPct !== null ? (
                          <>
                            <p className="text-[#0F4C81] font-mono tabular-nums">
                              Realizado: <strong>{formatNumberBR(point.realizadoPct, 1)}%</strong>
                            </p>
                            <p className="text-slate-500 font-mono tabular-nums pt-1 border-t border-slate-100">
                              Medido: {formatCurrencyBRL(point.valorAcumulado)}
                            </p>
                          </>
                        ) : (
                          <p className="text-slate-400">Período futuro</p>
                        )}
                      </div>
                    );
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="realizadoPct"
                  stroke="#0F4C81"
                  strokeWidth={2.5}
                  fill="url(#realizadoArea)"
                  connectNulls={false}
                  dot={{ r: 3.5, fill: '#0F4C81', strokeWidth: 0 }}
                  activeDot={{ r: 5, fill: '#0F4C81' }}
                />
                <Line
                  type="monotone"
                  dataKey="previstoPct"
                  stroke="#64748B"
                  strokeWidth={2}
                  strokeDasharray="5 5"
                  dot={{ r: 2.5, fill: '#64748B', strokeWidth: 0 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Avanço por Núcleo */}
        <div className="xl:col-span-5 bg-white border border-slate-200 rounded-lg p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-100">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Desempenho por Núcleo / Frente
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Consolidação física e financeira das frentes de serviço
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('medicao')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#0F4C81] hover:underline whitespace-nowrap shrink-0"
              >
                Ver planilha
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="divide-y divide-slate-100 mt-2">
              {metrics.nucleoSummaries.map((item) => (
                <div key={item.nucleo} className="py-4 space-y-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900">
                      {item.nucleo}
                    </span>
                    <span className="text-sm font-semibold font-mono tabular-nums text-[#0F4C81]">
                      {formatNumberBR(item.percentualAvanco, 1)}%
                    </span>
                  </div>
                  <div className="w-full h-2 bg-slate-100 rounded-sm overflow-hidden">
                    <div
                      className="h-full bg-[#0F4C81] transition-all duration-300"
                      style={{ width: `${Math.min(100, item.percentualAvanco)}%` }}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="font-mono tabular-nums">
                      {formatCurrencyBRL(item.valorMedido)} / {formatCurrencyBRL(item.valorContratado)}
                    </span>
                    <span>
                      {item.apontamentosCount} apont. ·{' '}
                      <span className={item.rncsAbertas > 0 ? 'text-red-700 font-medium' : 'text-slate-500'}>
                        {item.rncsAbertas} RNC aberta{item.rncsAbertas === 1 ? '' : 's'}
                      </span>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>Último apontamento registrado</span>
            <span className="font-mono tabular-nums font-medium text-slate-700">
              {metrics.latestLogDate ? formatDateBR(metrics.latestLogDate) : 'Nenhum registro'}
            </span>
          </div>
        </div>
      </section>

      {/* Interactive 30-Day Daily Production Bar Chart (Recharts) */}
      <section
        aria-label="Histórico de produção diária nos últimos 30 dias"
        className="bg-white border border-slate-200 rounded-lg p-6 space-y-5"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Histórico de Produção Diária — Últimos 30 Dias
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
              {formatDateBR(daily30d.startDateIso)} a {formatDateBR(daily30d.endDateIso)} · Passe o
              cursor ou clique em uma barra para detalhar os apontamentos do dia
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <select
              aria-label="Filtrar produção diária por núcleo"
              value={dailyNucleoFilter}
              onChange={(e) => {
                setDailyNucleoFilter(e.target.value);
                setSelectedDayIso(null);
              }}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
            >
              <option value="ALL">Todos os núcleos</option>
              {metrics.nucleoSummaries.map((n) => (
                <option key={n.nucleo} value={n.nucleo}>
                  {n.nucleo}
                </option>
              ))}
            </select>

            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-md">
              <button
                type="button"
                onClick={() => setDailyMetric('valor')}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  dailyMetric === 'valor'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Valor Medido (R$)
              </button>
              <button
                type="button"
                onClick={() => setDailyMetric('volume')}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  dailyMetric === 'volume'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Volume Físico
              </button>
            </div>
          </div>
        </div>

        {/* Period metrics & chart legend strip */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-slate-600">
            <span>
              Total 30d:{' '}
              <strong className="font-mono tabular-nums text-slate-900">
                {dailyMetric === 'valor'
                  ? formatCurrencyBRL(daily30d.totalValor)
                  : `${formatNumberBR(daily30d.totalQtd, 1)} unid.`}
              </strong>
            </span>
            <span>
              Dias produtivos:{' '}
              <strong className="font-mono tabular-nums text-slate-900">
                {daily30d.activeDays} / 30
              </strong>
            </span>
            <span>
              Média/dia ativo:{' '}
              <strong className="font-mono tabular-nums text-slate-900">
                {dailyMetric === 'valor'
                  ? formatCurrencyBRL(daily30d.averageActiveDayValor)
                  : `${formatNumberBR(daily30d.averageActiveDayQtd, 1)} unid.`}
              </strong>
            </span>
            {daily30d.peakDay && (
              <span>
                Pico:{' '}
                <strong className="font-mono tabular-nums text-[#0F4C81]">
                  {daily30d.peakDay.label} (
                  {dailyMetric === 'valor'
                    ? formatCurrencyBRL(daily30d.peakDay.valorTotal)
                    : `${formatNumberBR(daily30d.peakDay.qtdTotal, 1)}`}
                  )
                </strong>
              </span>
            )}
          </div>

          <div className="flex items-center gap-4 text-slate-600 shrink-0">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#0F4C81] inline-block" />
              Conferido
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#D97706] inline-block" />
              Pendente
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 border-t-2 border-dashed border-slate-400 inline-block" />
              Média ativa
            </span>
          </div>
        </div>

        {/* Interactive Recharts BarChart */}
        <div className="h-[270px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={daily30d.points}
              margin={{ top: 10, right: 12, left: 4, bottom: 0 }}
              barCategoryGap="24%"
              onClick={(chartState) => {
                const idx = Number(
                  (chartState as { activeTooltipIndex?: number | string } | null)
                    ?.activeTooltipIndex
                );
                if (!Number.isInteger(idx) || idx < 0 || idx >= daily30d.points.length) return;
                const point = daily30d.points[idx];
                if (!point || point.apontamentosCount === 0) return;
                setSelectedDayIso((prev) =>
                  prev === point.dateIso ? null : point.dateIso
                );
              }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis
                dataKey="label"
                interval={2}
                tick={{ fill: '#64748B', fontSize: 11 }}
                axisLine={{ stroke: '#CBD5E1' }}
                tickLine={false}
              />
              <YAxis
                width={66}
                tickFormatter={(v) =>
                  dailyMetric === 'valor'
                    ? formatCompactBRL(Number(v))
                    : formatNumberBR(Number(v), 0)
                }
                tick={{ fill: '#64748B', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                cursor={{ fill: '#F1F5F9' }}
                content={({ active, payload }) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const point = payload[0].payload as DailyProductionPoint;
                  return (
                    <div className="bg-white border border-slate-200 rounded-md p-3.5 shadow-sm text-xs space-y-2 max-w-[300px]">
                      <div className="flex items-center justify-between gap-3 pb-1.5 border-b border-slate-100">
                        <span className="font-semibold text-slate-900 font-mono tabular-nums">
                          {formatDateBR(point.dateIso)}
                        </span>
                        <span className="text-slate-500">
                          {point.apontamentosCount === 0
                            ? 'Sem apontamentos'
                            : `${point.apontamentosCount} registro${
                                point.apontamentosCount === 1 ? '' : 's'
                              } · ${point.efetivoTotal} prof.`}
                        </span>
                      </div>

                      {point.apontamentosCount > 0 ? (
                        <>
                          <div className="space-y-0.5 font-mono tabular-nums">
                            <p className="text-slate-900 font-semibold">
                              Total: {formatCurrencyBRL(point.valorTotal)}
                            </p>
                            {point.valorConferido > 0 && (
                              <p className="text-[#0F4C81]">
                                Conferido: {formatCurrencyBRL(point.valorConferido)}
                              </p>
                            )}
                            {point.valorPendente > 0 && (
                              <p className="text-amber-700">
                                Pendente: {formatCurrencyBRL(point.valorPendente)}
                              </p>
                            )}
                          </div>

                          <div className="pt-1.5 border-t border-slate-100 space-y-1">
                            {point.entries.slice(0, 3).map((entry) => (
                              <div key={entry.logId} className="text-slate-600 leading-snug">
                                <span className="font-mono font-medium text-slate-800">
                                  {entry.servicoCodigo}
                                </span>{' '}
                                · {formatNumberBR(entry.quantidade, 1)} {entry.unidade} (
                                {entry.nucleo})
                              </div>
                            ))}
                            {point.entries.length > 3 && (
                              <p className="text-slate-400">
                                +{point.entries.length - 3} outro(s) registro(s)
                              </p>
                            )}
                          </div>
                        </>
                      ) : (
                        <p className="text-slate-500">
                          Nenhuma produção lançada nesta data para o filtro selecionado.
                        </p>
                      )}
                    </div>
                  );
                }}
              />

              {(dailyMetric === 'valor'
                ? daily30d.averageActiveDayValor
                : daily30d.averageActiveDayQtd) > 0 && (
                <ReferenceLine
                  y={
                    dailyMetric === 'valor'
                      ? daily30d.averageActiveDayValor
                      : daily30d.averageActiveDayQtd
                  }
                  stroke="#94A3B8"
                  strokeDasharray="4 4"
                />
              )}

              <Bar
                dataKey={dailyMetric === 'valor' ? 'valorConferido' : 'qtdConferida'}
                stackId="dailyProd"
                radius={[2, 2, 0, 0]}
                maxBarSize={24}
                cursor="pointer"
              >
                {daily30d.points.map((entry) => {
                  const isDimmed =
                    selectedDayIso !== null && selectedDayIso !== entry.dateIso;
                  return (
                    <Cell
                      key={`conf-${entry.dateIso}`}
                      fill="#0F4C81"
                      fillOpacity={isDimmed ? 0.3 : 1}
                    />
                  );
                })}
              </Bar>

              <Bar
                dataKey={dailyMetric === 'valor' ? 'valorPendente' : 'qtdPendente'}
                stackId="dailyProd"
                radius={[2, 2, 0, 0]}
                maxBarSize={24}
                cursor="pointer"
              >
                {daily30d.points.map((entry) => {
                  const isDimmed =
                    selectedDayIso !== null && selectedDayIso !== entry.dateIso;
                  return (
                    <Cell
                      key={`pend-${entry.dateIso}`}
                      fill="#D97706"
                      fillOpacity={isDimmed ? 0.3 : 1}
                    />
                  );
                })}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Click-to-Inspect Day Drilldown Strip */}
        {selectedDayPoint && (
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs">
                <span className="font-semibold text-slate-900">
                  Detalhamento de {formatDateBR(selectedDayPoint.dateIso)}
                </span>
                <span className="text-slate-500 ml-2 font-mono tabular-nums">
                  · {formatCurrencyBRL(selectedDayPoint.valorTotal)} ·{' '}
                  {selectedDayPoint.efetivoTotal} profissionais em campo
                </span>
              </div>
              <div className="flex items-center gap-3 text-xs">
                <button
                  type="button"
                  onClick={() => onNavigate('diario')}
                  className="font-medium text-[#0F4C81] hover:underline"
                >
                  Abrir no Diário
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDayIso(null)}
                  className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-800"
                >
                  <X className="w-3.5 h-3.5" />
                  Limpar seleção
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-4 font-medium">Serviço</th>
                    <th className="py-2 px-4 font-medium">Núcleo / Equipe</th>
                    <th className="py-2 px-4 font-medium">Clima / Efetivo</th>
                    <th className="py-2 px-4 text-right font-medium">Executado</th>
                    <th className="py-2 px-4 text-right font-medium">Valor Medido</th>
                    <th className="py-2 pl-4 text-right font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selectedDayPoint.entries.map((entry) => (
                    <tr key={entry.logId}>
                      <td className="py-2.5 pr-4 text-slate-900 font-medium">
                        {entry.servicoCodigo} — {entry.servicoDescricao}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">
                        {entry.nucleo} · {entry.equipe}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">
                        {entry.clima} · {entry.efetivo} prof.
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-900">
                        {formatNumberBR(entry.quantidade, 1)} {entry.unidade}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                        {formatCurrencyBRL(entry.valor)}
                      </td>
                      <td className="py-2.5 pl-4 text-right font-medium">
                        <span
                          className={
                            entry.statusConferencia === 'Conferido'
                              ? 'text-emerald-700'
                              : 'text-amber-700'
                          }
                        >
                          {entry.statusConferencia}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* RNC Classification Pie Charts (Status & Severity) */}
      <section
        aria-label="Classificação de RNCs por status e gravidade"
        className="grid grid-cols-1 lg:grid-cols-2 gap-6"
      >
        {/* RNCs por Status */}
        <div className="bg-white border border-slate-200 rounded-lg p-6 flex flex-col justify-between">
          <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Classificação de RNCs por Status
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Distribuição das ocorrências entre abertas, em tratamento e encerradas
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('rnc')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#0F4C81] hover:underline whitespace-nowrap shrink-0"
            >
              Ver RNCs
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {rncStatusDistribution.total === 0 ? (
            <div className="py-10 text-center space-y-2">
              <p className="text-sm text-slate-600">
                Nenhuma RNC registrada nesta obra até o momento.
              </p>
              <button
                type="button"
                onClick={onOpenNewRnc}
                className="text-xs font-medium text-[#0F4C81] hover:underline"
              >
                Registrar primeira RNC
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-center pt-5">
              <div className="sm:col-span-6 h-[210px] w-full min-w-0 relative">
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900 leading-none">
                    {rncStatusDistribution.total}
                  </span>
                  <span className="text-[11px] font-medium text-slate-500 mt-1">
                    {rncStatusDistribution.total === 1 ? 'RNC total' : 'RNCs totais'}
                  </span>
                </div>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={rncStatusDistribution.active}
                      dataKey="count"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={54}
                      outerRadius={84}
                      paddingAngle={rncStatusDistribution.active.length > 1 ? 2 : 0}
                      stroke="#FFFFFF"
                      strokeWidth={2}
                      onMouseEnter={(_, index) => {
                        const slice = rncStatusDistribution.active[index];
                        setHoveredStatusKey(slice ? slice.key : null);
                      }}
                      onMouseLeave={() => setHoveredStatusKey(null)}
                      onClick={(_, index) => {
                        const slice = rncStatusDistribution.active[index];
                        if (slice) {
                          onInspectRncs({ status: slice.key as RncStatus });
                        }
                      }}
                      cursor="pointer"
                    >
                      {rncStatusDistribution.active.map((slice) => (
                        <Cell
                          key={slice.key}
                          fill={slice.color}
                          cursor="pointer"
                          fillOpacity={
                            hoveredStatusKey && hoveredStatusKey !== slice.key ? 0.35 : 1
                          }
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      wrapperStyle={{ zIndex: 20 }}
                      content={({ active, payload }) => {
                        if (!active || !payload || payload.length === 0) return null;
                        const slice = payload[0].payload as RncChartSlice;
                        return (
                          <div className="bg-white border border-slate-200 rounded-md p-3 shadow-sm text-xs space-y-1">
                            <p className="font-semibold text-slate-900 flex items-center gap-1.5">
                              <span
                                className="w-2.5 h-2.5 rounded-xs inline-block shrink-0"
                                style={{ backgroundColor: slice.color }}
                              />
                              {slice.name}
                            </p>
                            <p className="text-slate-600 font-mono tabular-nums">
                              <strong className="text-slate-900">{slice.count}</strong>{' '}
                              {slice.count === 1 ? 'ocorrência' : 'ocorrências'} (
                              {formatNumberBR(slice.pct, 1)}%)
                            </p>
                            <p className="text-[11px] text-[#0F4C81]">Clique para filtrar RNCs</p>
                          </div>
                        );
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="sm:col-span-6 divide-y divide-slate-100">
                {rncStatusDistribution.all.map((item) => {
                  const isDimmed = hoveredStatusKey !== null && hoveredStatusKey !== item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => onInspectRncs({ status: item.key as RncStatus })}
                      onMouseEnter={() => {
                        if (item.count > 0) setHoveredStatusKey(item.key);
                      }}
                      onMouseLeave={() => setHoveredStatusKey(null)}
                      className={`w-full text-left py-2.5 px-1.5 -mx-1.5 rounded hover:bg-slate-50 flex items-center justify-between gap-3 transition-all ${
                        isDimmed ? 'opacity-45' : 'opacity-100'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        <span
                          className={`text-sm truncate ${
                            item.count > 0 ? 'font-medium text-slate-800' : 'text-slate-400'
                          }`}
                        >
                          {item.name}
                        </span>
                      </div>
                      <div className="flex items-baseline gap-2 shrink-0 font-mono tabular-nums">
                        <span
                          className={`text-sm font-semibold ${
                            item.count > 0 ? 'text-slate-900' : 'text-slate-400'
                          }`}
                        >
                          {item.count}
                        </span>
                        <span className="text-xs text-slate-500 w-12 text-right">
                          {formatNumberBR(item.pct, 1)}%
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* RNCs por Gravidade */}
        <div className="bg-white border border-slate-200 rounded-lg p-6 flex flex-col justify-between">
          <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Classificação de RNCs por Gravidade
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Proporção de desvios por nível de severidade técnica e de segurança
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenNewRnc}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#0F4C81] hover:underline whitespace-nowrap shrink-0"
            >
              Nova RNC
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {rncSeverityDistribution.total === 0 ? (
            <div className="py-10 text-center space-y-2">
              <p className="text-sm text-slate-600">
                Nenhuma RNC registrada nesta obra até o momento.
              </p>
              <button
                type="button"
                onClick={onOpenNewRnc}
                className="text-xs font-medium text-[#0F4C81] hover:underline"
              >
                Registrar primeira RNC
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-5 items-center pt-5">
              <div className="sm:col-span-6 h-[210px] w-full min-w-0 relative">
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-2xl font-semibold font-mono tabular-nums text-slate-900 leading-none">
                    {metrics.rncsCriticasAbertas}
                  </span>
                  <span className="text-[11px] font-medium text-slate-500 mt-1 text-center px-3 leading-tight">
                    alta / crítica ativas
                  </span>
                </div>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={rncSeverityDistribution.active}
                      dataKey="count"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={54}
                      outerRadius={84}
                      paddingAngle={rncSeverityDistribution.active.length > 1 ? 2 : 0}
                      stroke="#FFFFFF"
                      strokeWidth={2}
                      onMouseEnter={(_, index) => {
                        const slice = rncSeverityDistribution.active[index];
                        setHoveredSeverityKey(slice ? slice.key : null);
                      }}
                      onMouseLeave={() => setHoveredSeverityKey(null)}
                      onClick={(_, index) => {
                        const slice = rncSeverityDistribution.active[index];
                        if (slice) {
                          onInspectRncs({ severity: slice.key as RncSeverity });
                        }
                      }}
                      cursor="pointer"
                    >
                      {rncSeverityDistribution.active.map((slice) => (
                        <Cell
                          key={slice.key}
                          fill={slice.color}
                          cursor="pointer"
                          fillOpacity={
                            hoveredSeverityKey && hoveredSeverityKey !== slice.key ? 0.35 : 1
                          }
                        />
                      ))}
                    </Pie>
                    <Tooltip
                      wrapperStyle={{ zIndex: 20 }}
                      content={({ active, payload }) => {
                        if (!active || !payload || payload.length === 0) return null;
                        const slice = payload[0].payload as RncChartSlice;
                        return (
                          <div className="bg-white border border-slate-200 rounded-md p-3 shadow-sm text-xs space-y-1">
                            <p className="font-semibold text-slate-900 flex items-center gap-1.5">
                              <span
                                className="w-2.5 h-2.5 rounded-xs inline-block shrink-0"
                                style={{ backgroundColor: slice.color }}
                              />
                              Gravidade {slice.name}
                            </p>
                            <p className="text-slate-600 font-mono tabular-nums">
                              <strong className="text-slate-900">{slice.count}</strong>{' '}
                              {slice.count === 1 ? 'ocorrência' : 'ocorrências'} (
                              {formatNumberBR(slice.pct, 1)}%)
                            </p>
                            <p className="text-[11px] text-[#0F4C81]">Clique para filtrar RNCs</p>
                          </div>
                        );
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="sm:col-span-6 divide-y divide-slate-100">
                {rncSeverityDistribution.all.map((item) => {
                  const isDimmed = hoveredSeverityKey !== null && hoveredSeverityKey !== item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => onInspectRncs({ severity: item.key as RncSeverity })}
                      onMouseEnter={() => {
                        if (item.count > 0) setHoveredSeverityKey(item.key);
                      }}
                      onMouseLeave={() => setHoveredSeverityKey(null)}
                      className={`w-full text-left py-2.5 px-1.5 -mx-1.5 rounded hover:bg-slate-50 flex items-center justify-between gap-3 transition-all ${
                        isDimmed ? 'opacity-45' : 'opacity-100'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        <span
                          className={`text-sm truncate ${
                            item.count > 0 ? 'font-medium text-slate-800' : 'text-slate-400'
                          }`}
                        >
                          {item.name}
                        </span>
                      </div>
                      <div className="flex items-baseline gap-2 shrink-0 font-mono tabular-nums">
                        <span
                          className={`text-sm font-semibold ${
                            item.count > 0 ? 'text-slate-900' : 'text-slate-400'
                          }`}
                        >
                          {item.count}
                        </span>
                        <span className="text-xs text-slate-500 w-12 text-right">
                          {formatNumberBR(item.pct, 1)}%
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Operational Lists: Recent Daily Logs & Active RNCs */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Recent Field Logs */}
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Últimos Apontamentos de Campo
              </h2>
              <p className="text-xs text-slate-500">
                Registros diários padronizados por núcleo, equipe e serviço
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('diario')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#0F4C81] hover:underline whitespace-nowrap shrink-0"
            >
              Abrir diário
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {recentLogs.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <p className="text-sm text-slate-600">Nenhum apontamento registrado até o momento.</p>
              <button
                type="button"
                onClick={onOpenNewLog}
                className="text-sm font-medium text-[#0F4C81] hover:underline"
              >
                Registrar primeiro apontamento
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-4 whitespace-nowrap">Data</th>
                    <th className="py-2.5 px-4">Núcleo / Serviço</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Executado</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Conferência</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {recentLogs.map((log) => {
                    const srv = serviceMap.get(log.servicoId);
                    return (
                      <tr key={log.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap align-top">
                          {formatDateBR(log.data)}
                        </td>
                        <td className="py-3 px-4 align-top">
                          <div className="font-medium text-slate-900 leading-snug">
                            {srv ? `${srv.codigo} — ${srv.descricao}` : 'Serviço não encontrado'}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {log.nucleo} · {log.equipe}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 font-medium whitespace-nowrap align-top">
                          {formatNumberBR(log.quantidadeExecutada, 1)} {srv?.unidade ?? ''}
                        </td>
                        <td className="py-3 px-4 text-right text-xs font-medium whitespace-nowrap align-top">
                          <span
                            className={
                              log.statusConferencia === 'Conferido'
                                ? 'text-emerald-700'
                                : 'text-amber-700'
                            }
                          >
                            {log.statusConferencia}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Active RNC Priority List */}
        <div className="xl:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                RNCs e Pendências de Qualidade
              </h2>
              <p className="text-xs text-slate-500">
                Desvios técnicos e de segurança em acompanhamento
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenNewRnc}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#0F4C81] hover:underline whitespace-nowrap shrink-0"
            >
              Nova RNC
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {openRncs.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <p className="text-sm text-slate-600">
                Nenhuma não conformidade aberta no momento.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('rnc')}
                className="text-sm font-medium text-[#0F4C81] hover:underline"
              >
                Consultar histórico completo
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {openRncs.map((rnc) => (
                <button
                  key={rnc.id}
                  type="button"
                  onClick={() => onNavigate('rnc')}
                  className="w-full text-left px-6 py-4 hover:bg-slate-50/80 transition-colors space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono tabular-nums font-semibold text-slate-800">
                      {rnc.codigo}
                    </span>
                    <span
                      className={`font-medium ${
                        rnc.severidade === 'Crítica'
                          ? 'text-red-700'
                          : rnc.severidade === 'Alta'
                          ? 'text-amber-700'
                          : 'text-slate-600'
                      }`}
                    >
                      {rnc.severidade} · {rnc.status}
                    </span>
                  </div>
                  <p className="text-sm text-slate-800 line-clamp-2 leading-snug">
                    {rnc.descricao}
                  </p>
                  <p className="text-xs text-slate-500">
                    {rnc.nucleo} · {rnc.normaReferencia.split(' — ')[0]} · Prazo{' '}
                    <span
                      className={`font-mono tabular-nums ${
                        rnc.prazo && rnc.prazo < todayIso ? 'text-red-700 font-semibold' : ''
                      }`}
                    >
                      {formatDateBR(rnc.prazo)}
                      {rnc.prazo && rnc.prazo < todayIso ? ' (Vencida)' : ''}
                    </span>
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Editable Curva S Modal */}
      {curveModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="curve-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-2xl shadow-lg overflow-hidden my-auto">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h2 id="curve-modal-title" className="text-lg font-semibold text-slate-900">
                  Editar Linha de Base — Curva S Prevista
                </h2>
                <p className="text-xs text-slate-500">
                  Ajuste os marcos cronológicos e o percentual acumulado previsto de cada etapa do contrato.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCurveModalOpen(false)}
                aria-label="Fechar"
                className="p-2 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCurve} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
              {curveError && (
                <div className="px-3.5 py-2.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md">
                  {curveError}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setCurveDraft(
                      generatePlannedCurve(state.config.dataInicio, state.config.dataPrevistaFim)
                    );
                    setCurveError('');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-slate-700 bg-slate-50 border border-slate-300 rounded-md hover:bg-slate-100"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                  Gerar automaticamente pelo prazo do contrato
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const last = curveDraft[curveDraft.length - 1];
                    const nextDate = last?.dataLimite
                      ? new Date(new Date(`${last.dataLimite}T12:00:00`).getTime() + 14 * 86400000)
                          .toISOString()
                          .slice(0, 10)
                      : todayIso;
                    setCurveDraft((prev) => [
                      ...prev,
                      {
                        semana: `M${String(prev.length + 1).padStart(2, '0')}`,
                        dataLimite: nextDate,
                        previstoPct: Math.min(100, (last?.previstoPct ?? 0) + 10),
                      },
                    ]);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 font-medium text-[#0F4C81] bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Adicionar marco
                </button>
              </div>

              <div className="border border-slate-200 rounded-md overflow-hidden">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <th className="py-2 px-3">Marco / Semana</th>
                      <th className="py-2 px-3">Data Limite</th>
                      <th className="py-2 px-3 text-right">Previsto Acum. (%)</th>
                      <th className="py-2 px-3 text-right w-12">Remover</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {curveDraft.map((point, idx) => (
                      <tr key={idx}>
                        <td className="py-2 px-3">
                          <input
                            type="text"
                            required
                            value={point.semana}
                            onChange={(e) =>
                              setCurveDraft((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, semana: e.target.value } : item
                                )
                              )
                            }
                            className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded focus:outline-none focus:border-[#0F4C81]"
                          />
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="date"
                            required
                            value={point.dataLimite}
                            onChange={(e) =>
                              setCurveDraft((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, dataLimite: e.target.value } : item
                                )
                              )
                            }
                            className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded focus:outline-none focus:border-[#0F4C81]"
                          />
                        </td>
                        <td className="py-2 px-3">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            step="0.5"
                            required
                            value={point.previstoPct}
                            onChange={(e) =>
                              setCurveDraft((prev) =>
                                prev.map((item, i) =>
                                  i === idx
                                    ? { ...item, previstoPct: Number(e.target.value) }
                                    : item
                                )
                              )
                            }
                            className="w-24 ml-auto block px-2.5 py-1.5 text-xs font-mono text-right border border-slate-300 rounded focus:outline-none focus:border-[#0F4C81]"
                          />
                        </td>
                        <td className="py-2 px-3 text-right">
                          <button
                            type="button"
                            disabled={curveDraft.length <= 2}
                            onClick={() =>
                              setCurveDraft((prev) => prev.filter((_, i) => i !== idx))
                            }
                            aria-label="Remover marco"
                            className="p-1.5 text-slate-400 hover:text-red-700 disabled:opacity-30 rounded"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setCurveModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65]"
                >
                  Salvar Curva S
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
