import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Crosshair,
  Download,
  Loader2,
  Lock,
  MapPin,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  AppSection,
  DailyLogEntry,
  ProjectCatalogs,
  ServiceItem,
  VerificationStatus,
  WeatherCondition,
} from '../types/field';
import {
  compressImageToDataUrl,
  exportDailyLogsToExcelCsv,
  formatCurrencyBRL,
  formatDateBR,
  formatNumberBR,
  generateNextServiceCode,
} from '../utils/calculations';
import { EvidenceImage } from './EvidenceImage';

interface DailyLogViewProps {
  logs: DailyLogEntry[];
  services: ServiceItem[];
  catalogs: ProjectCatalogs;
  onAddLog: (entry: Omit<DailyLogEntry, 'id'>) => void;
  onUpdateLog: (entry: DailyLogEntry) => void;
  onDeleteLog: (id: string) => void;
  onToggleStatus: (id: string) => void;
  onAddService: (item: Omit<ServiceItem, 'id'>) => ServiceItem;
  onNavigate: (section: AppSection) => void;
  isModalOpen: boolean;
  onOpenModal: () => void;
  onCloseModal: () => void;
}

const WEATHER_OPTIONS: WeatherCondition[] = [
  'Ensolarado',
  'Nublado',
  'Chuva Leve',
  'Chuva Forte',
];

export function DailyLogView({
  logs,
  services,
  catalogs,
  onAddLog,
  onUpdateLog,
  onDeleteLog,
  onToggleStatus,
  onAddService,
  onNavigate,
  isModalOpen,
  onOpenModal,
  onCloseModal,
}: DailyLogViewProps) {
  const [search, setSearch] = useState('');
  const [selectedNucleo, setSelectedNucleo] = useState<string>('Todos');
  const [selectedEquipe, setSelectedEquipe] = useState<string>('Todas');
  const [statusFilter, setStatusFilter] = useState<'Todos' | VerificationStatus>('Todos');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [editingEntry, setEditingEntry] = useState<DailyLogEntry | null>(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<{
    url: string;
    title: string;
    caption?: string;
  } | null>(null);

  const defaultNucleo = catalogs.nucleos[0]?.nome ?? 'Frente Principal';
  const defaultEquipe = catalogs.equipes[0]?.nome ?? 'Equipe Principal';
  const defaultCategoria = catalogs.categorias[0] ?? 'Civil';
  const defaultUnidade = catalogs.unidades[0] ?? 'm';

  // Form state
  const [data, setData] = useState(() => new Date().toISOString().slice(0, 10));
  const [nucleo, setNucleo] = useState(defaultNucleo);
  const [equipe, setEquipe] = useState(defaultEquipe);
  const [servicoId, setServicoId] = useState(services[0]?.id ?? '');
  const [quantidadeExecutada, setQuantidadeExecutada] = useState('');
  const [efetivo, setEfetivo] = useState('6');
  const [clima, setClima] = useState<WeatherCondition>('Ensolarado');
  const [statusConferencia, setStatusConferencia] = useState<VerificationStatus>('Conferido');
  const [observacoes, setObservacoes] = useState('');
  const [fotoUrl, setFotoUrl] = useState<string | undefined>(undefined);
  const [fotoLegenda, setFotoLegenda] = useState('');
  const [latitudeStr, setLatitudeStr] = useState('');
  const [longitudeStr, setLongitudeStr] = useState('');
  const [photoLoading, setPhotoLoading] = useState(false);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  // Inline quick-service creation state (when adding a service directly from Novo Apontamento)
  const [quickServiceOpen, setQuickServiceOpen] = useState(false);
  const [qsCodigo, setQsCodigo] = useState('');
  const [qsDescricao, setQsDescricao] = useState('');
  const [qsCategoria, setQsCategoria] = useState(defaultCategoria);
  const [qsUnidade, setQsUnidade] = useState(defaultUnidade);
  const [qsQtdContratada, setQsQtdContratada] = useState('');
  const [qsPrecoUnitario, setQsPrecoUnitario] = useState('');
  const [qsError, setQsError] = useState('');

  const serviceMap = useMemo(() => new Map(services.map((s) => [s.id, s])), [services]);

  // Keep selected service, núcleo and equipe synchronized across project switches & service additions
  useEffect(() => {
    if (editingEntry) return;
    if (services.length === 0) {
      if (servicoId !== '') setServicoId('');
      return;
    }
    if (!servicoId || !services.some((s) => s.id === servicoId)) {
      setServicoId(services[0].id);
      setNucleo(services[0].nucleo || defaultNucleo);
    }
  }, [services, servicoId, editingEntry, isModalOpen, defaultNucleo]);

  useEffect(() => {
    if (editingEntry) return;
    if (!nucleo) setNucleo(defaultNucleo);
    if (!equipe) setEquipe(defaultEquipe);
  }, [defaultNucleo, defaultEquipe, nucleo, equipe, editingEntry]);

  const availableNucleos = useMemo(() => {
    const set = new Set<string>([
      ...catalogs.nucleos.map((n) => n.nome),
      ...services.map((s) => s.nucleo),
      ...logs.map((l) => l.nucleo),
    ]);
    return Array.from(set);
  }, [catalogs.nucleos, services, logs]);

  const availableEquipes = useMemo(() => {
    const set = new Set<string>([
      ...catalogs.equipes.map((eq) => eq.nome),
      ...logs.map((l) => l.equipe),
    ]);
    return Array.from(set);
  }, [catalogs.equipes, logs]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...logs]
      .filter((log) => {
        if (selectedNucleo !== 'Todos' && log.nucleo !== selectedNucleo) return false;
        if (selectedEquipe !== 'Todas' && log.equipe !== selectedEquipe) return false;
        if (statusFilter !== 'Todos' && log.statusConferencia !== statusFilter) return false;
        if (q) {
          const srv = serviceMap.get(log.servicoId);
          const haystack = [
            log.nucleo,
            log.equipe,
            log.observacoes,
            srv?.codigo ?? '',
            srv?.descricao ?? '',
          ]
            .join(' ')
            .toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.data.localeCompare(a.data));
  }, [logs, search, selectedNucleo, selectedEquipe, statusFilter, serviceMap]);

  const filteredFinancialTotal = useMemo(() => {
    return filteredLogs.reduce((acc, log) => {
      const srv = serviceMap.get(log.servicoId);
      return acc + (srv ? log.quantidadeExecutada * srv.precoUnitario : 0);
    }, 0);
  }, [filteredLogs, serviceMap]);

  const openCreateForm = () => {
    setEditingEntry(null);
    setData(new Date().toISOString().slice(0, 10));
    const defaultService = services[0];
    setNucleo(defaultService?.nucleo ?? defaultNucleo);
    setEquipe(defaultEquipe);
    setServicoId(defaultService?.id ?? '');
    setQuantidadeExecutada('');
    setEfetivo('6');
    setClima('Ensolarado');
    setStatusConferencia('Conferido');
    setObservacoes('');
    setFotoUrl(undefined);
    setFotoLegenda('');
    setLatitudeStr('');
    setLongitudeStr('');
    setFormError('');
    onOpenModal();
  };

  const openEditForm = (entry: DailyLogEntry) => {
    if (entry.boletimFechadoId) return;
    setEditingEntry(entry);
    setData(entry.data);
    setNucleo(entry.nucleo);
    setEquipe(entry.equipe);
    setServicoId(entry.servicoId);
    setQuantidadeExecutada(String(entry.quantidadeExecutada));
    setEfetivo(String(entry.efetivo));
    setClima(entry.clima);
    setStatusConferencia(entry.statusConferencia);
    setObservacoes(entry.observacoes);
    setFotoUrl(entry.fotoUrl);
    setFotoLegenda(entry.fotoLegenda ?? '');
    setLatitudeStr(typeof entry.latitude === 'number' ? String(entry.latitude) : '');
    setLongitudeStr(typeof entry.longitude === 'number' ? String(entry.longitude) : '');
    setFormError('');
    onOpenModal();
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoLoading(true);
    setFormError('');
    try {
      const compressed = await compressImageToDataUrl(file);
      setFotoUrl(compressed);
      if (!fotoLegenda) {
        setFotoLegenda(`Registro de produção em campo — ${formatDateBR(data)}`);
      }
    } catch {
      setFormError('Não foi possível processar a imagem selecionada. Tente outro arquivo JPG ou PNG.');
    } finally {
      setPhotoLoading(false);
      e.target.value = '';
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
          'Não foi possível obter o GPS atual. Verifique a permissão de localização ou informe as coordenadas manualmente.'
        );
        setGpsBusy(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleServiceChange = (newServiceId: string) => {
    setServicoId(newServiceId);
    const srv = serviceMap.get(newServiceId);
    if (srv) {
      setNucleo(srv.nucleo);
    }
  };

  const handleCloseModal = () => {
    setEditingEntry(null);
    setQuickServiceOpen(false);
    setQsError('');
    setFormError('');
    onCloseModal();
  };

  const openQuickServiceForm = () => {
    setQsCodigo(generateNextServiceCode(services));
    setQsDescricao('');
    setQsCategoria(defaultCategoria);
    setQsUnidade(defaultUnidade);
    setQsQtdContratada('');
    setQsPrecoUnitario('');
    setQsError('');
    setQuickServiceOpen(true);
  };

  const handleSaveQuickService = () => {
    const qtd = Number(qsQtdContratada.replace(',', '.'));
    const preco = Number(qsPrecoUnitario.replace(',', '.'));

    if (!qsCodigo.trim() || !qsDescricao.trim()) {
      setQsError('Informe o código e a descrição do serviço.');
      return;
    }
    if (!Number.isFinite(qtd) || qtd <= 0) {
      setQsError('Informe uma quantidade contratada maior que zero.');
      return;
    }
    if (!Number.isFinite(preco) || preco <= 0) {
      setQsError('Informe um preço unitário maior que zero.');
      return;
    }

    const created = onAddService({
      codigo: qsCodigo.trim().toUpperCase(),
      nucleo: nucleo.trim() || defaultNucleo,
      descricao: qsDescricao.trim(),
      unidade: qsUnidade || defaultUnidade,
      qtdContratada: qtd,
      precoUnitario: preco,
      categoria: qsCategoria.trim() || defaultCategoria,
    });

    setServicoId(created.id);
    setNucleo(created.nucleo);
    setQuickServiceOpen(false);
    setQsError('');
    setFormError('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (editingEntry?.boletimFechadoId) {
      setFormError('Apontamentos vinculados a boletins fechados não podem ser alterados.');
      return;
    }

    const qty = Number(quantidadeExecutada.replace(',', '.'));
    const workers = Math.max(1, parseInt(efetivo, 10) || 1);

    if (!servicoId) {
      setFormError(
        'Cadastre ou selecione um serviço da planilha contratual antes de salvar o apontamento.'
      );
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      setFormError('Informe um quantitativo executado maior que zero.');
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

    const payload: Omit<DailyLogEntry, 'id'> = {
      data,
      nucleo,
      equipe,
      servicoId,
      quantidadeExecutada: qty,
      efetivo: workers,
      clima,
      statusConferencia,
      observacoes: observacoes.trim() || 'Execução conferida em campo conforme especificação técnica.',
      fotoUrl,
      fotoLegenda: fotoUrl ? fotoLegenda.trim() || undefined : undefined,
      latitude,
      longitude,
      boletimFechadoId: editingEntry?.boletimFechadoId,
      boletimFechadoCodigo: editingEntry?.boletimFechadoCodigo,
    };

    if (editingEntry) {
      onUpdateLog({ ...payload, id: editingEntry.id });
    } else {
      onAddLog(payload);
    }
    handleCloseModal();
  };

  const selectedServicePreview = serviceMap.get(servicoId);
  const previewQty = Number(quantidadeExecutada.replace(',', '.')) || 0;
  const previewValue = selectedServicePreview
    ? previewQty * selectedServicePreview.precoUnitario
    : 0;

  return (
    <div className="space-y-6">
      {/* Section Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Diário de Obra e Apontamento de Campo
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Registro padronizado por núcleo, equipe e serviço com consolidação imediata para medição e Excel.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => exportDailyLogsToExcelCsv(filteredLogs, services)}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4 text-slate-500" />
            Exportar Base (Excel)
          </button>
          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65] transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Novo Apontamento
          </button>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-5 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por código, serviço, equipe ou observação..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
            />
          </div>

          <div className="md:col-span-3">
            <select
              aria-label="Filtrar por núcleo"
              value={selectedNucleo}
              onChange={(e) => setSelectedNucleo(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
            >
              <option value="Todos">Todos os núcleos</option>
              {availableNucleos.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-4">
            <select
              aria-label="Filtrar por equipe"
              value={selectedEquipe}
              onChange={(e) => setSelectedEquipe(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
            >
              <option value="Todas">Todas as equipes</option>
              {availableEquipes.map((eq) => (
                <option key={eq} value={eq}>
                  {eq}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
          {/* Interactive Segmented Filter Control */}
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-md self-start">
            {(['Todos', 'Conferido', 'Pendente'] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === status
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {status === 'Todos' ? 'Todos os registros' : status}
              </button>
            ))}
          </div>

          <div className="text-xs text-slate-600 font-mono tabular-nums">
            {filteredLogs.length} registro{filteredLogs.length === 1 ? '' : 's'} · Total filtrado:{' '}
            <strong className="text-slate-900">{formatCurrencyBRL(filteredFinancialTotal)}</strong>
          </div>
        </div>
      </div>

      {/* Consolidated Field Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {filteredLogs.length === 0 ? (
          <div className="p-12 text-center space-y-2.5">
            <p className="text-sm font-medium text-slate-800">
              Nenhum apontamento corresponde aos filtros aplicados.
            </p>
            <p className="text-xs text-slate-500">
              Limpe os filtros ativos ou lance um novo registro diário de produção em campo.
            </p>
            <button
              type="button"
              onClick={openCreateForm}
              className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65] transition-colors"
            >
              <Plus className="w-4 h-4" />
              Lançar primeiro apontamento
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4 whitespace-nowrap">Data / Clima</th>
                  <th className="py-3 px-4">Núcleo & Equipe</th>
                  <th className="py-3 px-4">Serviço & Observações</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Quantitativo</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Valor Medido</th>
                  <th className="py-3 px-4 whitespace-nowrap">Conferência</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredLogs.map((log) => {
                  const srv = serviceMap.get(log.servicoId);
                  const valor = srv ? log.quantidadeExecutada * srv.precoUnitario : 0;
                  const isLockedByBulletin = Boolean(log.boletimFechadoId);
                  return (
                    <tr
                      key={log.id}
                      className={`transition-colors ${
                        isLockedByBulletin ? 'bg-slate-50/60' : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        <div className="font-mono tabular-nums text-xs font-semibold text-slate-900">
                          {formatDateBR(log.data)}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {log.clima} · {log.efetivo} prof.
                        </div>
                        {isLockedByBulletin && (
                          <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-mono font-medium text-slate-600">
                            <Lock className="w-3 h-3 text-slate-400" />
                            {log.boletimFechadoCodigo || 'BM Fechado'}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 align-top">
                        <div className="font-medium text-slate-900 whitespace-nowrap">
                          {log.nucleo}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {log.equipe}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 align-top max-w-md">
                        <div className="font-medium text-slate-900 leading-snug">
                          <span className="font-mono text-xs text-[#0F4C81] mr-1.5">
                            {srv?.codigo ?? '—'}
                          </span>
                          {srv?.descricao ?? 'Serviço removido'}
                        </div>
                        <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                          {log.observacoes}
                        </p>
                        {(log.fotoUrl ||
                          (typeof log.latitude === 'number' && typeof log.longitude === 'number')) && (
                          <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
                            {log.fotoUrl && (
                              <button
                                type="button"
                                onClick={() =>
                                  setLightboxPhoto({
                                    url: log.fotoUrl!,
                                    title: `${formatDateBR(log.data)} · ${srv?.codigo ?? ''} ${srv?.descricao ?? ''}`,
                                    caption: log.fotoLegenda || log.observacoes,
                                  })
                                }
                                className="inline-flex items-center gap-1.5 text-[#0F4C81] hover:underline font-medium"
                              >
                                <img
                                  src={log.fotoUrl}
                                  alt={log.fotoLegenda || 'Foto do apontamento'}
                                  className="w-7 h-7 rounded object-cover border border-slate-200"
                                />
                                Ver foto de campo
                              </button>
                            )}
                            {typeof log.latitude === 'number' && typeof log.longitude === 'number' && (
                              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-500">
                                <MapPin className="w-3 h-3 text-[#0F4C81]" />
                                {log.latitude.toFixed(4)}, {log.longitude.toFixed(4)}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 align-top text-right font-mono tabular-nums whitespace-nowrap">
                        <span className="font-semibold text-slate-900">
                          {formatNumberBR(log.quantidadeExecutada, 2)}
                        </span>{' '}
                        <span className="text-xs text-slate-500">{srv?.unidade ?? ''}</span>
                      </td>
                      <td className="py-3.5 px-4 align-top text-right font-mono tabular-nums font-medium text-slate-800 whitespace-nowrap">
                        {formatCurrencyBRL(valor)}
                      </td>
                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        {isLockedByBulletin ? (
                          <span
                            title="Status congelado pelo fechamento do boletim de medição"
                            className={`inline-flex items-center gap-1 text-xs font-medium ${
                              log.statusConferencia === 'Conferido'
                                ? 'text-emerald-700'
                                : 'text-amber-700'
                            }`}
                          >
                            {log.statusConferencia === 'Conferido' && (
                              <Check className="w-3.5 h-3.5" />
                            )}
                            {log.statusConferencia}
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onToggleStatus(log.id)}
                            title="Alternar status de conferência da fiscalização"
                            className={`inline-flex items-center gap-1 text-xs font-medium underline-offset-2 hover:underline ${
                              log.statusConferencia === 'Conferido'
                                ? 'text-emerald-700'
                                : 'text-amber-700'
                            }`}
                          >
                            {log.statusConferencia === 'Conferido' && (
                              <Check className="w-3.5 h-3.5" />
                            )}
                            {log.statusConferencia}
                          </button>
                        )}
                      </td>
                      <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                        {isLockedByBulletin ? (
                          <span
                            title={`Travado no boletim fechado ${log.boletimFechadoCodigo || ''}. Registros fechados não podem ser alterados ou excluídos.`}
                            className="inline-flex items-center gap-1 text-xs text-slate-400 select-none"
                          >
                            <Lock className="w-3.5 h-3.5" />
                            Fechado
                          </span>
                        ) : confirmDeleteId === log.id ? (
                          <div className="inline-flex items-center gap-2 text-xs">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteLog(log.id);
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
                              onClick={() => openEditForm(log)}
                              aria-label="Editar apontamento"
                              className="p-1.5 text-slate-500 hover:text-[#0F4C81] hover:bg-slate-100 rounded transition-colors"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(log.id)}
                              aria-label="Excluir apontamento"
                              className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded transition-colors"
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
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="daily-log-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-2xl shadow-lg overflow-hidden my-auto">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 id="daily-log-modal-title" className="text-lg font-semibold text-slate-900">
                  {editingEntry ? 'Editar Apontamento de Campo' : 'Novo Apontamento Diário'}
                </h2>
                <p className="text-xs text-slate-500">
                  Os quantitativos lançados atualizam automaticamente a medição e a Curva S.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseModal}
                aria-label="Fechar janela"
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

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Data de Execução
                  </label>
                  <input
                    type="date"
                    required
                    value={data}
                    onChange={(e) => setData(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Condição Climática
                  </label>
                  <select
                    value={clima}
                    onChange={(e) => setClima(e.target.value as WeatherCondition)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                  >
                    {WEATHER_OPTIONS.map((w) => (
                      <option key={w} value={w}>
                        {w}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Efetivo em Frente
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    required
                    value={efetivo}
                    onChange={(e) => setEfetivo(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-xs font-medium text-slate-700">
                    Serviço da Planilha Contratual
                  </label>
                  {services.length > 0 && !quickServiceOpen && (
                    <button
                      type="button"
                      onClick={openQuickServiceForm}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#0F4C81] hover:underline whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Novo serviço
                    </button>
                  )}
                </div>

                {services.length === 0 ? (
                  <div className="p-3.5 bg-amber-50/70 border border-amber-200 rounded-md space-y-2.5">
                    <p className="text-xs text-amber-900">
                      Esta obra ainda não tem serviços cadastrados na planilha contratual. Cadastre o primeiro serviço abaixo ou monte a planilha completa no Boletim de Medição.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      {!quickServiceOpen && (
                        <button
                          type="button"
                          onClick={openQuickServiceForm}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65] whitespace-nowrap"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Cadastrar 1º serviço agora
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          handleCloseModal();
                          onNavigate('medicao');
                        }}
                        className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
                      >
                        Ir para Boletim de Medição
                      </button>
                    </div>
                  </div>
                ) : (
                  <select
                    value={servicoId}
                    onChange={(e) => handleServiceChange(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                  >
                    {services.map((srv) => (
                      <option key={srv.id} value={srv.id}>
                        {srv.codigo} — {srv.descricao} ({srv.unidade})
                      </option>
                    ))}
                  </select>
                )}

                {quickServiceOpen && (
                  <div className="mt-3 p-4 bg-slate-50 border border-slate-200 rounded-md space-y-3">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold text-slate-800">
                        Cadastro rápido na Planilha Contratual
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setQuickServiceOpen(false);
                          setQsError('');
                        }}
                        aria-label="Fechar cadastro rápido"
                        className="p-1 text-slate-400 hover:text-slate-700 rounded"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {qsError && (
                      <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-2.5 py-1.5">
                        {qsError}
                      </p>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Código *
                        </label>
                        <input
                          type="text"
                          value={qsCodigo}
                          onChange={(e) => setQsCodigo(e.target.value)}
                          placeholder="Ex.: SRV-01"
                          className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded focus:outline-none focus:border-[#0F4C81]"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Descrição do Serviço *
                        </label>
                        <input
                          type="text"
                          value={qsDescricao}
                          onChange={(e) => setQsDescricao(e.target.value)}
                          placeholder="Ex.: Execução de drenagem tubo concreto DN 400 mm"
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:border-[#0F4C81]"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Categoria
                        </label>
                        <select
                          value={qsCategoria}
                          onChange={(e) => setQsCategoria(e.target.value)}
                          className="w-full px-2 py-1.5 text-xs bg-white border border-slate-300 rounded focus:outline-none focus:border-[#0F4C81]"
                        >
                          {catalogs.categorias.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Unidade
                        </label>
                        <select
                          value={qsUnidade}
                          onChange={(e) => setQsUnidade(e.target.value)}
                          className="w-full px-2 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded focus:outline-none focus:border-[#0F4C81]"
                        >
                          {catalogs.unidades.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Qtd. Contratada *
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={qsQtdContratada}
                          onChange={(e) => setQsQtdContratada(e.target.value)}
                          placeholder="Ex.: 500"
                          className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded focus:outline-none focus:border-[#0F4C81]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">
                          Preço Unit. (R$) *
                        </label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={qsPrecoUnitario}
                          onChange={(e) => setQsPrecoUnitario(e.target.value)}
                          placeholder="Ex.: 145,00"
                          className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded focus:outline-none focus:border-[#0F4C81]"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setQuickServiceOpen(false);
                          setQsError('');
                        }}
                        className="px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded hover:bg-slate-100"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveQuickService}
                        className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#0F4C81] rounded hover:bg-[#0B3B65]"
                      >
                        Salvar serviço e selecionar
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Núcleo / Frente de Trabalho
                  </label>
                  <input
                    type="text"
                    list="nucleos-list"
                    required
                    value={nucleo}
                    onChange={(e) => setNucleo(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                  />
                  <datalist id="nucleos-list">
                    {availableNucleos.map((n) => (
                      <option key={n} value={n} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Equipe Executora
                  </label>
                  <input
                    type="text"
                    list="equipes-list"
                    required
                    value={equipe}
                    onChange={(e) => setEquipe(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                  />
                  <datalist id="equipes-list">
                    {availableEquipes.map((eq) => (
                      <option key={eq} value={eq} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Quantitativo Executado{' '}
                    {selectedServicePreview ? `(${selectedServicePreview.unidade})` : ''}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    placeholder="Ex: 42,5"
                    value={quantidadeExecutada}
                    onChange={(e) => setQuantidadeExecutada(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Status da Fiscalização
                  </label>
                  <select
                    value={statusConferencia}
                    onChange={(e) => setStatusConferencia(e.target.value as VerificationStatus)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                  >
                    <option value="Conferido">Conferido em campo</option>
                    <option value="Pendente">Pendente de conferência</option>
                  </select>
                </div>
              </div>

              {selectedServicePreview && previewQty > 0 && (
                <div className="px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-md flex items-center justify-between text-xs">
                  <span className="text-slate-600">
                    Impacto imediato na medição ({formatCurrencyBRL(selectedServicePreview.precoUnitario)} /{' '}
                    {selectedServicePreview.unidade})
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-[#0F4C81]">
                    {formatCurrencyBRL(previewValue)}
                  </span>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Observações Técnicas (trecho, estacas, materiais, ensaios)
                </label>
                <textarea
                  rows={3}
                  value={observacoes}
                  onChange={(e) => setObservacoes(e.target.value)}
                  placeholder="Descreva trecho executado, conferência de materiais, cotas ou interferências..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                />
              </div>

              {/* Photo Attachment & Optional GPS */}
              <div className="pt-3 border-t border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5">
                    <Camera className="w-3.5 h-3.5 text-[#0F4C81]" />
                    Evidência Fotográfica e GPS do Apontamento (opcional)
                  </span>
                  {fotoUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setFotoUrl(undefined);
                        setFotoLegenda('');
                      }}
                      className="text-xs font-medium text-red-700 hover:underline"
                    >
                      Remover foto
                    </button>
                  )}
                </div>

                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoUpload}
                  className="hidden"
                />

                {fotoUrl ? (
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5 items-start">
                    <div className="sm:col-span-5">
                      <EvidenceImage src={fotoUrl} alt="Prévia da foto do apontamento" />
                    </div>
                    <div className="sm:col-span-7 space-y-2.5">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Legenda da Foto
                        </label>
                        <input
                          type="text"
                          value={fotoLegenda}
                          onChange={(e) => setFotoLegenda(e.target.value)}
                          placeholder="Ex: Trecho concretado entre estacas 12 e 16."
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => photoInputRef.current?.click()}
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
                    onClick={() => photoInputRef.current?.click()}
                    className="w-full flex items-center justify-center gap-2 py-3.5 px-4 border border-dashed border-slate-300 rounded-md bg-slate-50 hover:bg-slate-100/70 text-xs font-medium text-slate-600 transition-colors"
                  >
                    <Upload className="w-4 h-4 text-slate-500" />
                    {photoLoading
                      ? 'Processando imagem...'
                      : 'Anexar foto de campo (JPG, PNG ou câmera do celular)'}
                  </button>
                )}

                <div className="bg-slate-50 border border-slate-200 rounded-md p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-700 inline-flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-[#0F4C81]" />
                      Coordenadas GPS do local executado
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
                      {gpsBusy ? 'Obtendo GPS...' : 'Capturar GPS'}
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
                  {editingEntry ? 'Salvar Alterações' : 'Registrar Apontamento'}
                </button>
              </div>
            </form>
          </div>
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
    </div>
  );
}
