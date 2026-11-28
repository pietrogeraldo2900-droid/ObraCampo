import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Crosshair,
  Download,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  ProjectCatalogs,
  RncCategory,
  RncRecord,
  RncSeverity,
  RncStatus,
} from '../types/field';
import {
  compressImageToDataUrl,
  exportRncsToExcelCsv,
  formatDateBR,
} from '../utils/calculations';
import { analyzeRncPhotoWithGemini } from '../lib/api';
import { EvidenceImage } from './EvidenceImage';

export type RncStatusFilterOption = 'Todas' | RncStatus | 'Vencidas';

interface RncViewProps {
  rncs: RncRecord[];
  catalogs: ProjectCatalogs;
  authToken?: string | null;
  initialStatusFilter?: RncStatusFilterOption;
  initialSeverityFilter?: 'Todas' | RncSeverity;
  filterNonce?: number;
  onAddRnc: (record: Omit<RncRecord, 'id' | 'codigo'>) => void;
  onUpdateRnc: (record: RncRecord) => void;
  onDeleteRnc: (id: string) => void;
  onChangeStatus: (id: string, status: RncStatus) => void;
  isModalOpen: boolean;
  onOpenModal: () => void;
  onCloseModal: () => void;
}

const CATEGORIES: RncCategory[] = [
  'Execução de Obra',
  'Materiais e Especificação',
  'Segurança do Trabalho',
  'Combate a Incêndio e Regularização',
  'Meio Ambiente e Sinalização',
];

const SEVERITIES: RncSeverity[] = ['Baixa', 'Média', 'Alta', 'Crítica'];

function severityTextClass(severity: RncSeverity): string {
  switch (severity) {
    case 'Crítica':
      return 'text-red-700 font-semibold';
    case 'Alta':
      return 'text-amber-700 font-semibold';
    case 'Média':
      return 'text-[#0F4C81] font-medium';
    default:
      return 'text-slate-600 font-medium';
  }
}

function statusTextClass(status: RncStatus): string {
  switch (status) {
    case 'Encerrada':
      return 'text-emerald-700 font-medium';
    case 'Em Tratativa':
      return 'text-amber-700 font-medium';
    default:
      return 'text-red-700 font-medium';
  }
}

async function resolveImageToDataUrl(src: string): Promise<string> {
  if (src.startsWith('data:image/')) return src;
  const response = await fetch(src);
  if (!response.ok) {
    throw new Error('Não foi possível ler a fotografia selecionada.');
  }
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao converter a fotografia para análise.'));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(blob);
  });
}

function getRncDeadlineMeta(rnc: RncRecord, todayIso: string): {
  isOverdue: boolean;
  isDueToday: boolean;
  daysOverdue: number;
} {
  if (rnc.status === 'Encerrada' || !rnc.prazo) {
    return { isOverdue: false, isDueToday: false, daysOverdue: 0 };
  }
  const dueMs = new Date(`${rnc.prazo}T00:00:00`).getTime();
  const todayMs = new Date(`${todayIso}T00:00:00`).getTime();
  if (!Number.isFinite(dueMs) || !Number.isFinite(todayMs)) {
    return { isOverdue: false, isDueToday: false, daysOverdue: 0 };
  }
  const diffDays = Math.floor((todayMs - dueMs) / 86400000);
  return {
    isOverdue: diffDays > 0,
    isDueToday: diffDays === 0,
    daysOverdue: Math.max(0, diffDays),
  };
}

export function RncView({
  rncs,
  catalogs,
  authToken,
  initialStatusFilter,
  initialSeverityFilter,
  filterNonce,
  onAddRnc,
  onUpdateRnc,
  onDeleteRnc,
  onChangeStatus,
  isModalOpen,
  onOpenModal,
  onCloseModal,
}: RncViewProps) {
  const [statusFilter, setStatusFilter] = useState<RncStatusFilterOption>(
    initialStatusFilter ?? 'Todas'
  );
  const [severityFilter, setSeverityFilter] = useState<'Todas' | RncSeverity>(
    initialSeverityFilter ?? 'Todas'
  );
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (filterNonce === undefined || filterNonce === 0) return;
    setStatusFilter(initialStatusFilter ?? 'Todas');
    setSeverityFilter(initialSeverityFilter ?? 'Todas');
    setSearch('');
  }, [filterNonce, initialStatusFilter, initialSeverityFilter]);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<{
    url: string;
    title: string;
    caption?: string;
  } | null>(null);
  const [editingRnc, setEditingRnc] = useState<RncRecord | null>(null);

  const defaultNucleo = catalogs.nucleos[0]?.nome ?? 'Frente Principal';
  const defaultEquipe = catalogs.equipes[0]?.nome ?? 'Equipe Principal';
  const defaultNorma = catalogs.normas[0] ?? 'NR-18 — Condições de Segurança na Indústria da Construção';

  // Form states
  const [dataRegistro, setDataRegistro] = useState(() => new Date().toISOString().slice(0, 10));
  const [nucleo, setNucleo] = useState(defaultNucleo);
  const [localExato, setLocalExato] = useState('');
  const [equipeResponsavel, setEquipeResponsavel] = useState(defaultEquipe);
  const [categoria, setCategoria] = useState<RncCategory>('Segurança do Trabalho');
  const [normaReferencia, setNormaReferencia] = useState(defaultNorma);
  const [severidade, setSeveridade] = useState<RncSeverity>('Alta');
  const [status, setStatus] = useState<RncStatus>('Aberta');
  const [descricao, setDescricao] = useState('');
  const [acaoCorretiva, setAcaoCorretiva] = useState('');
  const [responsavelAcao, setResponsavelAcao] = useState('');
  const [prazo, setPrazo] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 3);
    return d.toISOString().slice(0, 10);
  });
  const [fotoUrl, setFotoUrl] = useState<string | undefined>(undefined);
  const [fotoLegenda, setFotoLegenda] = useState('');
  const [fotoCorrecaoUrl, setFotoCorrecaoUrl] = useState<string | undefined>(undefined);
  const [fotoCorrecaoLegenda, setFotoCorrecaoLegenda] = useState('');
  const [latitudeStr, setLatitudeStr] = useState('');
  const [longitudeStr, setLongitudeStr] = useState('');
  const [gpsBusy, setGpsBusy] = useState(false);
  const [photoLoading, setPhotoLoading] = useState(false);
  const [afterPhotoLoading, setAfterPhotoLoading] = useState(false);
  const [aiAnalyzing, setAiAnalyzing] = useState(false);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const [formError, setFormError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const afterFileInputRef = useRef<HTMLInputElement | null>(null);

  const todayIso = new Date().toISOString().slice(0, 10);

  const counts = useMemo(() => {
    return {
      total: rncs.length,
      abertas: rncs.filter((r) => r.status === 'Aberta').length,
      tratativa: rncs.filter((r) => r.status === 'Em Tratativa').length,
      encerradas: rncs.filter((r) => r.status === 'Encerrada').length,
      vencidas: rncs.filter((r) => getRncDeadlineMeta(r, todayIso).isOverdue).length,
    };
  }, [rncs, todayIso]);

  const filteredRncs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...rncs]
      .filter((r) => {
        if (statusFilter === 'Vencidas') {
          if (!getRncDeadlineMeta(r, todayIso).isOverdue) return false;
        } else if (statusFilter !== 'Todas' && r.status !== statusFilter) {
          return false;
        }
        if (severityFilter !== 'Todas' && r.severidade !== severityFilter) return false;
        if (q) {
          const hay = [
            r.codigo,
            r.nucleo,
            r.localExato,
            r.equipeResponsavel,
            r.normaReferencia,
            r.descricao,
            r.acaoCorretiva,
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.dataRegistro.localeCompare(a.dataRegistro));
  }, [rncs, statusFilter, severityFilter, search, todayIso]);

  const openCreateForm = () => {
    setEditingRnc(null);
    const today = new Date().toISOString().slice(0, 10);
    const due = new Date();
    due.setDate(due.getDate() + 3);
    setDataRegistro(today);
    setNucleo(defaultNucleo);
    setLocalExato('');
    setEquipeResponsavel(defaultEquipe);
    setCategoria('Segurança do Trabalho');
    setNormaReferencia(defaultNorma);
    setSeveridade('Alta');
    setStatus('Aberta');
    setDescricao('');
    setAcaoCorretiva('');
    setResponsavelAcao('');
    setPrazo(due.toISOString().slice(0, 10));
    setFotoUrl(undefined);
    setFotoLegenda('');
    setFotoCorrecaoUrl(undefined);
    setFotoCorrecaoLegenda('');
    setLatitudeStr('');
    setLongitudeStr('');
    setAiNotice(null);
    setFormError('');
    onOpenModal();
  };

  const openEditForm = (rnc: RncRecord) => {
    setEditingRnc(rnc);
    setDataRegistro(rnc.dataRegistro);
    setNucleo(rnc.nucleo);
    setLocalExato(rnc.localExato);
    setEquipeResponsavel(rnc.equipeResponsavel);
    setCategoria(rnc.categoria);
    setNormaReferencia(rnc.normaReferencia);
    setSeveridade(rnc.severidade);
    setStatus(rnc.status);
    setDescricao(rnc.descricao);
    setAcaoCorretiva(rnc.acaoCorretiva);
    setResponsavelAcao(rnc.responsavelAcao);
    setPrazo(rnc.prazo);
    setFotoUrl(rnc.fotoUrl);
    setFotoLegenda(rnc.fotoLegenda ?? '');
    setFotoCorrecaoUrl(rnc.fotoCorrecaoUrl);
    setFotoCorrecaoLegenda(rnc.fotoCorrecaoLegenda ?? '');
    setLatitudeStr(typeof rnc.latitude === 'number' ? String(rnc.latitude) : '');
    setLongitudeStr(typeof rnc.longitude === 'number' ? String(rnc.longitude) : '');
    setAiNotice(null);
    setFormError('');
    onOpenModal();
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoLoading(true);
    setFormError('');
    setAiNotice(null);
    try {
      const compressed = await compressImageToDataUrl(file);
      setFotoUrl(compressed);
      if (!fotoLegenda) {
        setFotoLegenda(`Registro fotográfico de campo — ${formatDateBR(dataRegistro)}`);
      }
    } catch {
      setFormError('Não foi possível processar a imagem selecionada. Tente outro arquivo JPG ou PNG.');
    } finally {
      setPhotoLoading(false);
      e.target.value = '';
    }
  };

  const handleAfterPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAfterPhotoLoading(true);
    setFormError('');
    try {
      const compressed = await compressImageToDataUrl(file);
      setFotoCorrecaoUrl(compressed);
      if (!fotoCorrecaoLegenda) {
        setFotoCorrecaoLegenda(`Evidência da correção executada — ${formatDateBR(todayIso)}`);
      }
    } catch {
      setFormError('Não foi possível processar a foto da correção. Tente outro arquivo JPG ou PNG.');
    } finally {
      setAfterPhotoLoading(false);
      e.target.value = '';
    }
  };

  const handleAnalyzePhotoWithGemini = async () => {
    if (!fotoUrl || aiAnalyzing) return;
    if (!authToken) {
      setFormError(
        'Entre com sua conta Google no menu lateral para utilizar o diagnóstico fotográfico automático.'
      );
      return;
    }
    setAiAnalyzing(true);
    setFormError('');
    setAiNotice(null);
    try {
      const dataUrl = await resolveImageToDataUrl(fotoUrl);
      const result = await analyzeRncPhotoWithGemini({
        token: authToken,
        imageDataUrl: dataUrl,
        nucleo,
        localExato,
        normasCatalogo: catalogs.normas,
      });
      setCategoria(result.categoria);
      setNormaReferencia(result.normaReferencia);
      setSeveridade(result.severidade);
      if (result.descricao) setDescricao(result.descricao);
      if (result.acaoCorretiva) setAcaoCorretiva(result.acaoCorretiva);
      if (result.fotoLegenda) setFotoLegenda(result.fotoLegenda);
      setAiNotice(
        'Diagnóstico preenchido automaticamente pelo Gemini. Revise os campos técnicos antes de emitir a RNC.'
      );
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Não foi possível analisar a fotografia automaticamente.'
      );
    } finally {
      setAiAnalyzing(false);
    }
  };

  const handleCaptureGps = () => {
    if (!navigator.geolocation) {
      setFormError('Geolocalização não suportada neste navegador.');
      return;
    }
    setGpsBusy(true);
    setFormError('');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLatitudeStr(position.coords.latitude.toFixed(6));
        setLongitudeStr(position.coords.longitude.toFixed(6));
        setGpsBusy(false);
      },
      () => {
        setFormError(
          'Não foi possível obter o GPS atual. Verifique a permissão de localização do navegador ou informe as coordenadas manualmente.'
        );
        setGpsBusy(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleCloseModal = () => {
    setEditingRnc(null);
    setFormError('');
    setAiNotice(null);
    onCloseModal();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!localExato.trim() || !descricao.trim() || !acaoCorretiva.trim()) {
      setFormError('Preencha o local exato, a descrição da não conformidade e a ação corretiva.');
      return;
    }

    let latitude: number | undefined;
    let longitude: number | undefined;
    if (latitudeStr.trim() || longitudeStr.trim()) {
      const parsedLat = Number(latitudeStr.replace(',', '.'));
      const parsedLng = Number(longitudeStr.replace(',', '.'));
      if (
        !Number.isFinite(parsedLat) ||
        !Number.isFinite(parsedLng) ||
        parsedLat < -90 ||
        parsedLat > 90 ||
        parsedLng < -180 ||
        parsedLng > 180
      ) {
        setFormError('Informe latitude (-90 a 90) e longitude (-180 a 180) válidas ou deixe ambos em branco.');
        return;
      }
      latitude = parsedLat;
      longitude = parsedLng;
    }

    const payload = {
      dataRegistro,
      nucleo: nucleo.trim(),
      localExato: localExato.trim(),
      equipeResponsavel: equipeResponsavel.trim(),
      categoria,
      normaReferencia: normaReferencia.trim() || defaultNorma,
      severidade,
      status,
      descricao: descricao.trim(),
      acaoCorretiva: acaoCorretiva.trim(),
      responsavelAcao: responsavelAcao.trim() || equipeResponsavel.trim(),
      prazo,
      dataEncerramento:
        status === 'Encerrada'
          ? editingRnc?.dataEncerramento ?? new Date().toISOString().slice(0, 10)
          : undefined,
      fotoUrl,
      fotoLegenda: fotoUrl ? fotoLegenda.trim() || undefined : undefined,
      fotoCorrecaoUrl,
      fotoCorrecaoLegenda: fotoCorrecaoUrl ? fotoCorrecaoLegenda.trim() || undefined : undefined,
      latitude,
      longitude,
    };

    if (editingRnc) {
      onUpdateRnc({ ...payload, id: editingRnc.id, codigo: editingRnc.codigo });
    } else {
      onAddRnc(payload);
    }
    handleCloseModal();
  };

  const nucleosOptions = useMemo(
    () =>
      Array.from(
        new Set([...catalogs.nucleos.map((n) => n.nome), ...rncs.map((r) => r.nucleo)])
      ),
    [catalogs.nucleos, rncs]
  );

  const equipesOptions = useMemo(
    () =>
      Array.from(
        new Set([
          ...catalogs.equipes.map((eq) => eq.nome),
          ...rncs.map((r) => r.equipeResponsavel),
        ])
      ),
    [catalogs.equipes, rncs]
  );

  const normasOptions = useMemo(() => {
    const base = catalogs.normas.length > 0 ? catalogs.normas : [defaultNorma];
    if (normaReferencia && !base.includes(normaReferencia)) {
      return [normaReferencia, ...base];
    }
    return base;
  }, [catalogs.normas, normaReferencia, defaultNorma]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Qualidade, Vistorias e Não Conformidades (RNC)
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Controle de desvios técnicos, normas NR/ABNT/IT, coordenadas GPS e pré-diagnóstico automático de fotos com Gemini.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => exportRncsToExcelCsv(filteredRncs)}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4 text-slate-500" />
            Exportar RNCs (Excel)
          </button>
          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65] transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Registrar RNC
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-8 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por código RNC, norma (NR-18, NBR 9649, IT-20), local ou descrição..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
            />
          </div>
          <div className="md:col-span-4">
            <select
              aria-label="Filtrar por severidade"
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value as 'Todas' | RncSeverity)}
              className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
            >
              <option value="Todas">Todas as severidades</option>
              {SEVERITIES.map((sev) => (
                <option key={sev} value={sev}>
                  Severidade: {sev}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
            {(
              [
                { id: 'Todas', label: `Todas (${counts.total})` },
                { id: 'Aberta', label: `Abertas (${counts.abertas})` },
                { id: 'Em Tratativa', label: `Em Tratativa (${counts.tratativa})` },
                { id: 'Vencidas', label: `Prazo Vencido (${counts.vencidas})` },
                { id: 'Encerrada', label: `Encerradas (${counts.encerradas})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : tab.id === 'Vencidas' && counts.vencidas > 0
                    ? 'text-red-700 hover:text-red-800'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <span className="text-xs text-slate-500 font-mono tabular-nums">
            Exibindo {filteredRncs.length} registro{filteredRncs.length === 1 ? '' : 's'}
          </span>
        </div>
      </div>

      {/* RNC Structured List */}
      {filteredRncs.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-12 text-center space-y-2.5">
          <p className="text-sm font-medium text-slate-800">
            Nenhuma RNC encontrada com os filtros selecionados.
          </p>
          <p className="text-xs text-slate-500">
            Ajuste os filtros ou registre uma nova ocorrência técnica com foto de campo.
          </p>
          <button
            type="button"
            onClick={openCreateForm}
            className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65]"
          >
            <Plus className="w-4 h-4" />
            Registrar RNC
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredRncs.map((rnc) => {
            const deadlineMeta = getRncDeadlineMeta(rnc, todayIso);
            return (
            <article
              key={rnc.id}
              className={`bg-white border rounded-lg p-5 lg:p-6 ${
                deadlineMeta.isOverdue ? 'border-red-200' : 'border-slate-200'
              }`}
            >
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* Main Technical Content */}
                <div className="lg:col-span-8 space-y-4">
                  {/* Quiet metadata header — zero pills */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                      <span className="font-mono tabular-nums font-semibold text-slate-900">
                        {rnc.codigo}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatDateBR(rnc.dataRegistro)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{rnc.nucleo}</span>
                      <span aria-hidden="true">·</span>
                      <span>{rnc.categoria}</span>
                      {typeof rnc.latitude === 'number' && typeof rnc.longitude === 'number' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-mono text-[#0F4C81]">
                            <MapPin className="w-3 h-3" />
                            {rnc.latitude.toFixed(4)}, {rnc.longitude.toFixed(4)}
                          </span>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-2 text-xs whitespace-nowrap">
                      <span className={severityTextClass(rnc.severidade)}>
                        Severidade {rnc.severidade}
                      </span>
                      <span className="text-slate-300" aria-hidden="true">
                        /
                      </span>
                      <span className={statusTextClass(rnc.status)}>{rnc.status}</span>
                    </div>
                  </div>

                  {/* Title & Norma */}
                  <div className="space-y-1">
                    <h2 className="text-base font-semibold text-slate-900 leading-snug">
                      {rnc.localExato}
                    </h2>
                    <p className="text-xs font-medium text-[#0F4C81]">
                      Referência normativa: {rnc.normaReferencia}
                    </p>
                  </div>

                  {/* Description & Corrective Action separated cleanly by hairline divider */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-1">
                    <div className="space-y-1">
                      <h3 className="text-xs font-semibold text-slate-500">
                        Constatação em Vistoria
                      </h3>
                      <p className="text-sm text-slate-700 leading-relaxed">
                        {rnc.descricao}
                      </p>
                    </div>
                    <div className="space-y-1 md:border-l md:border-slate-100 md:pl-5">
                      <h3 className="text-xs font-semibold text-slate-500">
                        Plano de Ação Corretiva
                      </h3>
                      <p className="text-sm text-slate-700 leading-relaxed">
                        {rnc.acaoCorretiva}
                      </p>
                    </div>
                  </div>

                  {/* Responsibility, Deadline & Actions */}
                  <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="text-xs text-slate-500 space-y-0.5">
                      <p>
                        Responsável:{' '}
                        <span className="font-medium text-slate-800">{rnc.responsavelAcao}</span> ·{' '}
                        {rnc.equipeResponsavel}
                      </p>
                      <p className="font-mono tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span>
                          Prazo de tratativa:{' '}
                          <span
                            className={`font-medium ${
                              deadlineMeta.isOverdue
                                ? 'text-red-700 font-semibold'
                                : deadlineMeta.isDueToday
                                ? 'text-amber-700 font-semibold'
                                : 'text-slate-800'
                            }`}
                          >
                            {formatDateBR(rnc.prazo)}
                          </span>
                        </span>
                        {deadlineMeta.isOverdue && (
                          <span className="inline-flex items-center gap-1 font-sans font-semibold text-red-700">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            Vencida há {deadlineMeta.daysOverdue}{' '}
                            {deadlineMeta.daysOverdue === 1 ? 'dia' : 'dias'}
                          </span>
                        )}
                        {deadlineMeta.isDueToday && (
                          <span className="font-sans font-semibold text-amber-700">
                            · Vence hoje
                          </span>
                        )}
                        {rnc.dataEncerramento && (
                          <span className="text-emerald-700">
                            · Encerrada em {formatDateBR(rnc.dataEncerramento)}
                          </span>
                        )}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {rnc.status === 'Aberta' && (
                        <button
                          type="button"
                          onClick={() => onChangeStatus(rnc.id, 'Em Tratativa')}
                          className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
                        >
                          Iniciar Tratativa
                        </button>
                      )}
                      {rnc.status !== 'Encerrada' ? (
                        <button
                          type="button"
                          onClick={() => onChangeStatus(rnc.id, 'Encerrada')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100 whitespace-nowrap"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Validar e Encerrar
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onChangeStatus(rnc.id, 'Aberta')}
                          className="px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
                        >
                          Reabrir
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => openEditForm(rnc)}
                        aria-label={`Editar ${rnc.codigo}`}
                        className="p-1.5 text-slate-500 hover:text-[#0F4C81] hover:bg-slate-100 rounded transition-colors"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>

                      {confirmDeleteId === rnc.id ? (
                        <div className="inline-flex items-center gap-2 text-xs pl-1">
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteRnc(rnc.id);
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
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(rnc.id)}
                          aria-label={`Excluir ${rnc.codigo}`}
                          className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Photographic Evidence Column (Antes × Depois) */}
                <div className="lg:col-span-4 space-y-3">
                  {rnc.fotoCorrecaoUrl ? (
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="space-y-1">
                        <p className="text-[11px] font-semibold text-red-700">
                          Antes (Ocorrência)
                        </p>
                        <EvidenceImage
                          src={rnc.fotoUrl}
                          alt={`Antes — ${rnc.codigo}`}
                          caption={rnc.fotoLegenda}
                          onClick={
                            rnc.fotoUrl
                              ? () =>
                                  setLightboxPhoto({
                                    url: rnc.fotoUrl!,
                                    title: `${rnc.codigo} (Antes) — ${rnc.localExato}`,
                                    caption: rnc.fotoLegenda,
                                  })
                              : undefined
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <p className="text-[11px] font-semibold text-emerald-700">
                          Depois (Correção)
                        </p>
                        <EvidenceImage
                          src={rnc.fotoCorrecaoUrl}
                          alt={`Depois — ${rnc.codigo}`}
                          caption={rnc.fotoCorrecaoLegenda}
                          onClick={() =>
                            setLightboxPhoto({
                              url: rnc.fotoCorrecaoUrl!,
                              title: `${rnc.codigo} (Depois — Correção) — ${rnc.localExato}`,
                              caption: rnc.fotoCorrecaoLegenda,
                            })
                          }
                        />
                      </div>
                    </div>
                  ) : (
                    <EvidenceImage
                      src={rnc.fotoUrl}
                      alt={`Evidência fotográfica ${rnc.codigo} — ${rnc.localExato}`}
                      caption={rnc.fotoLegenda}
                      onClick={
                        rnc.fotoUrl
                          ? () =>
                              setLightboxPhoto({
                                url: rnc.fotoUrl!,
                                title: `${rnc.codigo} — ${rnc.localExato}`,
                                caption: rnc.fotoLegenda,
                              })
                          : undefined
                      }
                    />
                  )}
                </div>
              </div>
            </article>
            );
          })}
        </div>
      )}

      {/* Photo Lightbox */}
      {lightboxPhoto && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxPhoto(null)}
        >
          <div
            className="bg-white rounded-lg max-w-4xl w-full overflow-hidden shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
              <p className="text-sm font-semibold text-slate-900 truncate">
                {lightboxPhoto.title}
              </p>
              <button
                type="button"
                onClick={() => setLightboxPhoto(null)}
                aria-label="Fechar visualização"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="bg-slate-950 flex items-center justify-center max-h-[75vh]">
              <img
                src={lightboxPhoto.url}
                alt={lightboxPhoto.title}
                referrerPolicy="no-referrer"
                className="max-h-[75vh] w-auto object-contain"
              />
            </div>
            {lightboxPhoto.caption && (
              <div className="px-5 py-3 text-xs text-slate-600 bg-slate-50 border-t border-slate-200">
                {lightboxPhoto.caption}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Add / Edit RNC Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="rnc-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-2xl shadow-lg overflow-hidden my-auto">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 id="rnc-modal-title" className="text-lg font-semibold text-slate-900">
                  {editingRnc
                    ? `Editar ${editingRnc.codigo}`
                    : 'Registrar Nova Não Conformidade (RNC)'}
                </h2>
                <p className="text-xs text-slate-500">
                  Anexe a foto de vistoria para preencher automaticamente com Gemini ou informe os dados técnicos manualmente.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseModal}
                aria-label="Fechar"
                className="p-2 text-slate-400 hover:text-slate-700 rounded-md hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
              {formError && (
                <div className="px-3.5 py-2.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md">
                  {formError}
                </div>
              )}

              {aiNotice && (
                <div className="px-3.5 py-2.5 text-xs font-medium text-[#0F4C81] bg-[#0F4C81]/8 border border-[#0F4C81]/20 rounded-md flex items-center gap-2">
                  <Sparkles className="w-4 h-4 shrink-0" />
                  <span>{aiNotice}</span>
                </div>
              )}

              {/* Photo Attachment + Gemini Vision Diagnostic (top-priority for fast field capture) */}
              <div className="pb-4 border-b border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-800">
                    Evidência Fotográfica & Diagnóstico com Gemini
                  </label>
                  {fotoUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setFotoUrl(undefined);
                        setFotoLegenda('');
                        setAiNotice(null);
                      }}
                      className="text-xs font-medium text-red-700 hover:underline"
                    >
                      Remover foto
                    </button>
                  )}
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoUpload}
                  className="hidden"
                />

                {fotoUrl ? (
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
                    <div className="sm:col-span-5">
                      <EvidenceImage src={fotoUrl} alt="Prévia da evidência fotográfica" />
                    </div>
                    <div className="sm:col-span-7 space-y-2.5">
                      <button
                        type="button"
                        disabled={aiAnalyzing}
                        onClick={handleAnalyzePhotoWithGemini}
                        className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65] disabled:opacity-60 transition-colors"
                      >
                        {aiAnalyzing ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        {aiAnalyzing
                          ? 'Analisando evidência com Gemini...'
                          : 'Analisar foto e preencher RNC com Gemini'}
                      </button>

                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Legenda Técnica da Foto
                        </label>
                        <input
                          type="text"
                          value={fotoLegenda}
                          onChange={(e) => setFotoLegenda(e.target.value)}
                          placeholder="Ex: Vista lateral da vala sem pranchamento contínuo."
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F4C81] hover:underline"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        Substituir fotografia
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={photoLoading}
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full flex items-center justify-center gap-2 py-5 px-4 border border-dashed border-slate-300 rounded-md bg-slate-50 hover:bg-slate-100/70 text-sm text-slate-600 transition-colors"
                  >
                    <Upload className="w-4 h-4 text-slate-500" />
                    {photoLoading
                      ? 'Processando imagem...'
                      : 'Anexar foto da vistoria (JPG, PNG ou câmera do celular)'}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Data da Vistoria
                  </label>
                  <input
                    type="date"
                    required
                    value={dataRegistro}
                    onChange={(e) => setDataRegistro(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Severidade / Risco
                  </label>
                  <select
                    value={severidade}
                    onChange={(e) => setSeveridade(e.target.value as RncSeverity)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                  >
                    {SEVERITIES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Status Inicial
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as RncStatus)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                  >
                    <option value="Aberta">Aberta</option>
                    <option value="Em Tratativa">Em Tratativa</option>
                    <option value="Encerrada">Encerrada</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Núcleo / Frente
                  </label>
                  <input
                    type="text"
                    list="rnc-nucleos"
                    required
                    value={nucleo}
                    onChange={(e) => setNucleo(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                  />
                  <datalist id="rnc-nucleos">
                    {nucleosOptions.map((n) => (
                      <option key={n} value={n} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Categoria Técnica
                  </label>
                  <select
                    value={categoria}
                    onChange={(e) => setCategoria(e.target.value as RncCategory)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Local Exato / Estaca / Trecho
                </label>
                <input
                  type="text"
                  required
                  value={localExato}
                  onChange={(e) => setLocalExato(e.target.value)}
                  placeholder="Ex: Rua das Acácias, entre PV-08 e PV-09 / Bloco B - Hidrante H-04"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                />
              </div>

              {/* GPS Coordinates Capture */}
              <div className="bg-slate-50 border border-slate-200 rounded-md p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-700 inline-flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#0F4C81]" />
                    Coordenadas GPS (opcional — exibe a RNC no Mapa de Campo)
                  </span>
                  <button
                    type="button"
                    disabled={gpsBusy}
                    onClick={handleCaptureGps}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-[#0F4C81] bg-white border border-slate-300 rounded hover:bg-slate-100 disabled:opacity-60 whitespace-nowrap"
                  >
                    {gpsBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Crosshair className="w-3.5 h-3.5" />
                    )}
                    {gpsBusy ? 'Obtendo GPS...' : 'Capturar GPS atual'}
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Latitude</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={latitudeStr}
                      onChange={(e) => setLatitudeStr(e.target.value)}
                      placeholder="Ex: -23.522700"
                      className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0F4C81]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">Longitude</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={longitudeStr}
                      onChange={(e) => setLongitudeStr(e.target.value)}
                      placeholder="Ex: -46.835800"
                      className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0F4C81]"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Norma Técnica / NR / IT de Referência
                </label>
                <select
                  value={normaReferencia}
                  onChange={(e) => setNormaReferencia(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                >
                  {normasOptions.map((norma) => (
                    <option key={norma} value={norma}>
                      {norma}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Descrição da Não Conformidade / Risco Constatado
                </label>
                <textarea
                  rows={3}
                  required
                  value={descricao}
                  onChange={(e) => setDescricao(e.target.value)}
                  placeholder="Descreva objetivamente o desvio identificado frente ao projeto ou norma..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Ação Corretiva Exigida
                </label>
                <textarea
                  rows={2}
                  required
                  value={acaoCorretiva}
                  onChange={(e) => setAcaoCorretiva(e.target.value)}
                  placeholder="Defina a correção obrigatória para liberação da frente ou encerramento da RNC..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Equipe Executora
                  </label>
                  <input
                    type="text"
                    list="rnc-equipes"
                    value={equipeResponsavel}
                    onChange={(e) => setEquipeResponsavel(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                  />
                  <datalist id="rnc-equipes">
                    {equipesOptions.map((eq) => (
                      <option key={eq} value={eq} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Responsável pela Tratativa
                  </label>
                  <input
                    type="text"
                    value={responsavelAcao}
                    onChange={(e) => setResponsavelAcao(e.target.value)}
                    placeholder="Ex: Encarregado João Silva"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Prazo Limite
                  </label>
                  <input
                    type="date"
                    required
                    value={prazo}
                    onChange={(e) => setPrazo(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                  />
                </div>
              </div>

              {/* After-Correction Photo (Depois) for Before × After Evidence */}
              <div className="pt-3 border-t border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                    Foto da Correção — Depois (opcional, comparativo Antes × Depois)
                  </label>
                  {fotoCorrecaoUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setFotoCorrecaoUrl(undefined);
                        setFotoCorrecaoLegenda('');
                      }}
                      className="text-xs font-medium text-red-700 hover:underline"
                    >
                      Remover foto da correção
                    </button>
                  )}
                </div>

                <input
                  ref={afterFileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleAfterPhotoUpload}
                  className="hidden"
                />

                {fotoCorrecaoUrl ? (
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
                    <div className="sm:col-span-5">
                      <EvidenceImage src={fotoCorrecaoUrl} alt="Prévia da foto da correção" />
                    </div>
                    <div className="sm:col-span-7 space-y-2.5">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Legenda da Correção (Depois)
                        </label>
                        <input
                          type="text"
                          value={fotoCorrecaoLegenda}
                          onChange={(e) => setFotoCorrecaoLegenda(e.target.value)}
                          placeholder="Ex: Pranchamento instalado e sinalização restabelecida."
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => afterFileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F4C81] hover:underline"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        Substituir foto da correção
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={afterPhotoLoading}
                    onClick={() => afterFileInputRef.current?.click()}
                    className="w-full flex items-center justify-center gap-2 py-3.5 px-4 border border-dashed border-emerald-300 rounded-md bg-emerald-50/40 hover:bg-emerald-50 text-xs font-medium text-emerald-900 transition-colors"
                  >
                    <Upload className="w-4 h-4 text-emerald-700" />
                    {afterPhotoLoading
                      ? 'Processando imagem...'
                      : 'Anexar foto do serviço corrigido (Depois)'}
                  </button>
                )}
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={handleCloseModal}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65]"
                >
                  {editingRnc ? 'Salvar RNC' : 'Emitir RNC'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
