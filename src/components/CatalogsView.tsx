import { FormEvent, useMemo, useState } from 'react';
import {
  BookOpen,
  Check,
  Layers,
  MapPin,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  CatalogRenameBatch,
  EquipeCatalogItem,
  FieldWorkspaceState,
  NucleoCatalogItem,
  ProjectCatalogs,
} from '../types/field';
import {
  CATEGORIAS_PADRAO,
  NORMAS_CATALOGO,
  UNIDADES_PADRAO,
} from '../data/initialData';

interface CatalogsViewProps {
  state: FieldWorkspaceState;
  onUpdateCatalogs: (catalogs: ProjectCatalogs, renames?: CatalogRenameBatch) => void;
}

type CatalogTab = 'nucleos' | 'equipes' | 'normas' | 'itens';

export function CatalogsView({ state, onUpdateCatalogs }: CatalogsViewProps) {
  const { catalogs } = state;
  const [activeTab, setActiveTab] = useState<CatalogTab>('nucleos');

  // --- Núcleos State ---
  const [nucleoFormOpen, setNucleoFormOpen] = useState(false);
  const [editingNucleoId, setEditingNucleoId] = useState<string | null>(null);
  const [nucleoNome, setNucleoNome] = useState('');
  const [nucleoEndereco, setNucleoEndereco] = useState('');
  const [nucleoResponsavel, setNucleoResponsavel] = useState(state.config.responsavelTecnico);
  const [confirmDeleteNucleoId, setConfirmDeleteNucleoId] = useState<string | null>(null);

  // --- Equipes State ---
  const [equipeFormOpen, setEquipeFormOpen] = useState(false);
  const [editingEquipeId, setEditingEquipeId] = useState<string | null>(null);
  const [equipeNome, setEquipeNome] = useState('');
  const [equipeEncarregado, setEquipeEncarregado] = useState('');
  const [equipeEspecialidade, setEquipeEspecialidade] = useState('');
  const [equipeContato, setEquipeContato] = useState('');
  const [confirmDeleteEquipeId, setConfirmDeleteEquipeId] = useState<string | null>(null);

  // --- Normas State ---
  const [newNormaText, setNewNormaText] = useState('');
  const [editingNormaIdx, setEditingNormaIdx] = useState<number | null>(null);
  const [editingNormaText, setEditingNormaText] = useState('');

  // --- Categorias & Unidades State ---
  const [newCategoria, setNewCategoria] = useState('');
  const [newUnidade, setNewUnidade] = useState('');

  // Usage counts per núcleo & equipe for visibility
  const nucleoUsage = useMemo(() => {
    const map = new Map<string, { servicos: number; diarios: number; rncs: number }>();
    const ensure = (name: string) => {
      let cur = map.get(name);
      if (!cur) {
        cur = { servicos: 0, diarios: 0, rncs: 0 };
        map.set(name, cur);
      }
      return cur;
    };
    for (const s of state.services) ensure(s.nucleo).servicos += 1;
    for (const l of state.logs) ensure(l.nucleo).diarios += 1;
    for (const r of state.rncs) ensure(r.nucleo).rncs += 1;
    return map;
  }, [state.services, state.logs, state.rncs]);

  const equipeUsage = useMemo(() => {
    const map = new Map<string, { diarios: number; rncs: number }>();
    const ensure = (name: string) => {
      let cur = map.get(name);
      if (!cur) {
        cur = { diarios: 0, rncs: 0 };
        map.set(name, cur);
      }
      return cur;
    };
    for (const l of state.logs) ensure(l.equipe).diarios += 1;
    for (const r of state.rncs) ensure(r.equipeResponsavel).rncs += 1;
    return map;
  }, [state.logs, state.rncs]);

  // --- Núcleos Handlers ---
  const openCreateNucleo = () => {
    setEditingNucleoId(null);
    setNucleoNome('');
    setNucleoEndereco('');
    setNucleoResponsavel(state.config.responsavelTecnico);
    setNucleoFormOpen(true);
  };

  const openEditNucleo = (item: NucleoCatalogItem) => {
    setEditingNucleoId(item.id);
    setNucleoNome(item.nome);
    setNucleoEndereco(item.endereco ?? '');
    setNucleoResponsavel(item.responsavel ?? '');
    setNucleoFormOpen(true);
  };

  const handleSaveNucleo = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = nucleoNome.trim();
    if (!trimmed) return;

    if (editingNucleoId) {
      const previous = catalogs.nucleos.find((n) => n.id === editingNucleoId);
      const updated = catalogs.nucleos.map((n) =>
        n.id === editingNucleoId
          ? {
              ...n,
              nome: trimmed,
              endereco: nucleoEndereco.trim(),
              responsavel: nucleoResponsavel.trim(),
            }
          : n
      );
      const renames: CatalogRenameBatch | undefined =
        previous && previous.nome !== trimmed
          ? { nucleo: { from: previous.nome, to: trimmed } }
          : undefined;
      onUpdateCatalogs({ ...catalogs, nucleos: updated }, renames);
    } else {
      const duplicate = catalogs.nucleos.some(
        (n) => n.nome.toLowerCase() === trimmed.toLowerCase()
      );
      if (duplicate) return;
      const nextItem: NucleoCatalogItem = {
        id: `nuc-${Date.now()}`,
        nome: trimmed,
        endereco: nucleoEndereco.trim(),
        responsavel: nucleoResponsavel.trim(),
      };
      onUpdateCatalogs({ ...catalogs, nucleos: [...catalogs.nucleos, nextItem] });
    }

    setNucleoFormOpen(false);
    setEditingNucleoId(null);
    setNucleoNome('');
    setNucleoEndereco('');
  };

  const handleDeleteNucleo = (id: string) => {
    if (catalogs.nucleos.length <= 1) return;
    onUpdateCatalogs({
      ...catalogs,
      nucleos: catalogs.nucleos.filter((n) => n.id !== id),
    });
    setConfirmDeleteNucleoId(null);
  };

  // --- Equipes Handlers ---
  const openCreateEquipe = () => {
    setEditingEquipeId(null);
    setEquipeNome('');
    setEquipeEncarregado('');
    setEquipeEspecialidade('');
    setEquipeContato('');
    setEquipeFormOpen(true);
  };

  const openEditEquipe = (item: EquipeCatalogItem) => {
    setEditingEquipeId(item.id);
    setEquipeNome(item.nome);
    setEquipeEncarregado(item.encarregado ?? '');
    setEquipeEspecialidade(item.especialidade ?? '');
    setEquipeContato(item.contato ?? '');
    setEquipeFormOpen(true);
  };

  const handleSaveEquipe = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = equipeNome.trim();
    if (!trimmed) return;

    if (editingEquipeId) {
      const previous = catalogs.equipes.find((eq) => eq.id === editingEquipeId);
      const updated = catalogs.equipes.map((eq) =>
        eq.id === editingEquipeId
          ? {
              ...eq,
              nome: trimmed,
              encarregado: equipeEncarregado.trim(),
              especialidade: equipeEspecialidade.trim(),
              contato: equipeContato.trim(),
            }
          : eq
      );
      const renames: CatalogRenameBatch | undefined =
        previous && previous.nome !== trimmed
          ? { equipe: { from: previous.nome, to: trimmed } }
          : undefined;
      onUpdateCatalogs({ ...catalogs, equipes: updated }, renames);
    } else {
      const duplicate = catalogs.equipes.some(
        (eq) => eq.nome.toLowerCase() === trimmed.toLowerCase()
      );
      if (duplicate) return;
      const nextItem: EquipeCatalogItem = {
        id: `eq-${Date.now()}`,
        nome: trimmed,
        encarregado: equipeEncarregado.trim(),
        especialidade: equipeEspecialidade.trim(),
        contato: equipeContato.trim(),
      };
      onUpdateCatalogs({ ...catalogs, equipes: [...catalogs.equipes, nextItem] });
    }

    setEquipeFormOpen(false);
    setEditingEquipeId(null);
    setEquipeNome('');
    setEquipeEncarregado('');
    setEquipeEspecialidade('');
    setEquipeContato('');
  };

  const handleDeleteEquipe = (id: string) => {
    if (catalogs.equipes.length <= 1) return;
    onUpdateCatalogs({
      ...catalogs,
      equipes: catalogs.equipes.filter((eq) => eq.id !== id),
    });
    setConfirmDeleteEquipeId(null);
  };

  // --- Normas Handlers ---
  const handleAddNorma = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newNormaText.trim();
    if (!trimmed) return;
    if (catalogs.normas.some((n) => n.toLowerCase() === trimmed.toLowerCase())) {
      setNewNormaText('');
      return;
    }
    onUpdateCatalogs({ ...catalogs, normas: [trimmed, ...catalogs.normas] });
    setNewNormaText('');
  };

  const handleSaveEditNorma = (idx: number) => {
    const trimmed = editingNormaText.trim();
    if (!trimmed) return;
    const updated = catalogs.normas.map((n, i) => (i === idx ? trimmed : n));
    onUpdateCatalogs({ ...catalogs, normas: updated });
    setEditingNormaIdx(null);
    setEditingNormaText('');
  };

  const handleDeleteNorma = (idx: number) => {
    if (catalogs.normas.length <= 1) return;
    onUpdateCatalogs({
      ...catalogs,
      normas: catalogs.normas.filter((_, i) => i !== idx),
    });
  };

  const handleRestoreDefaultNormas = () => {
    const existing = new Set(catalogs.normas.map((n) => n.toLowerCase()));
    const missing = NORMAS_CATALOGO.filter((n) => !existing.has(n.toLowerCase()));
    if (missing.length === 0) return;
    onUpdateCatalogs({ ...catalogs, normas: [...catalogs.normas, ...missing] });
  };

  // --- Categorias & Unidades Handlers ---
  const handleAddCategoria = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newCategoria.trim();
    if (!trimmed) return;
    if (catalogs.categorias.some((c) => c.toLowerCase() === trimmed.toLowerCase())) {
      setNewCategoria('');
      return;
    }
    onUpdateCatalogs({ ...catalogs, categorias: [...catalogs.categorias, trimmed] });
    setNewCategoria('');
  };

  const handleDeleteCategoria = (cat: string) => {
    if (catalogs.categorias.length <= 1) return;
    onUpdateCatalogs({
      ...catalogs,
      categorias: catalogs.categorias.filter((c) => c !== cat),
    });
  };

  const handleAddUnidade = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newUnidade.trim();
    if (!trimmed) return;
    if (catalogs.unidades.some((u) => u.toLowerCase() === trimmed.toLowerCase())) {
      setNewUnidade('');
      return;
    }
    onUpdateCatalogs({ ...catalogs, unidades: [...catalogs.unidades, trimmed] });
    setNewUnidade('');
  };

  const handleDeleteUnidade = (unit: string) => {
    if (catalogs.unidades.length <= 1) return;
    onUpdateCatalogs({
      ...catalogs,
      unidades: catalogs.unidades.filter((u) => u !== unit),
    });
  };

  const handleRestoreDefaultsItems = () => {
    const mergedCats = Array.from(new Set([...catalogs.categorias, ...CATEGORIAS_PADRAO]));
    const mergedUnits = Array.from(new Set([...catalogs.unidades, ...UNIDADES_PADRAO]));
    onUpdateCatalogs({ ...catalogs, categorias: mergedCats, unidades: mergedUnits });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1
            className="text-2xl font-bold tracking-tight text-slate-900"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Cadastros da Obra
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            {state.config.numeroContrato} ·{' '}
            <span className="font-mono tabular-nums">{catalogs.nucleos.length}</span> núcleos ·{' '}
            <span className="font-mono tabular-nums">{catalogs.equipes.length}</span> equipes ·{' '}
            <span className="font-mono tabular-nums">{catalogs.normas.length}</span> normas ·{' '}
            <span className="font-mono tabular-nums">{catalogs.categorias.length}</span> categorias
          </p>
        </div>

        {/* Segmented Tab Controls */}
        <div
          role="tablist"
          aria-label="Categorias de cadastro"
          className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg"
        >
          {(
            [
              { id: 'nucleos', label: 'Núcleos / Frentes', icon: MapPin },
              { id: 'equipes', label: 'Equipes', icon: Users },
              { id: 'normas', label: 'Normas Técnicas', icon: BookOpen },
              { id: 'itens', label: 'Categorias e Unidades', icon: Layers },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                aria-selected={isActive}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: NÚCLEOS / FRENTES */}
      {activeTab === 'nucleos' && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Núcleos e Frentes de Serviço
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Frentes cadastradas aqui aparecem automaticamente na Planilha, Diário, RNCs e Mapa GPS.
              </p>
            </div>
            <button
              type="button"
              onClick={openCreateNucleo}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65] transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Novo Núcleo
            </button>
          </div>

          {nucleoFormOpen && (
            <form
              onSubmit={handleSaveNucleo}
              className="p-5 bg-slate-50 border-b border-slate-200 space-y-3"
            >
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-800">
                  {editingNucleoId ? 'Editar Núcleo / Frente' : 'Adicionar Novo Núcleo / Frente'}
                </p>
                <button
                  type="button"
                  onClick={() => setNucleoFormOpen(false)}
                  aria-label="Fechar formulário"
                  className="p-1 text-slate-400 hover:text-slate-700 rounded"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nome do Núcleo / Frente *
                  </label>
                  <input
                    type="text"
                    required
                    value={nucleoNome}
                    onChange={(e) => setNucleoNome(e.target.value)}
                    placeholder="Ex.: Núcleo Jardim Ana Estela"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0F4C81]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Endereço ou Referência
                  </label>
                  <input
                    type="text"
                    value={nucleoEndereco}
                    onChange={(e) => setNucleoEndereco(e.target.value)}
                    placeholder="Ex.: Rua das Acácias — Trecho 02"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0F4C81]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Responsável pela Frente
                  </label>
                  <input
                    type="text"
                    value={nucleoResponsavel}
                    onChange={(e) => setNucleoResponsavel(e.target.value)}
                    placeholder="Ex.: Pietro Aguiar"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0F4C81]"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setNucleoFormOpen(false)}
                  className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 text-xs font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65]"
                >
                  {editingNucleoId ? 'Salvar alterações' : 'Cadastrar núcleo'}
                </button>
              </div>
            </form>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-3 px-5">Núcleo / Frente</th>
                  <th className="py-3 px-4">Endereço / Referência</th>
                  <th className="py-3 px-4">Responsável</th>
                  <th className="py-3 px-4">Vínculos na Obra</th>
                  <th className="py-3 px-5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {catalogs.nucleos.map((nuc) => {
                  const usage = nucleoUsage.get(nuc.nome) ?? {
                    servicos: 0,
                    diarios: 0,
                    rncs: 0,
                  };
                  const isConfirming = confirmDeleteNucleoId === nuc.id;
                  return (
                    <tr key={nuc.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-5 font-medium text-slate-900">{nuc.nome}</td>
                      <td className="py-3.5 px-4 text-slate-600">
                        {nuc.endereco || <span className="text-slate-400">—</span>}
                      </td>
                      <td className="py-3.5 px-4 text-slate-600">
                        {nuc.responsavel || <span className="text-slate-400">—</span>}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
                        {usage.servicos} itens · {usage.diarios} diários · {usage.rncs} RNCs
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        {isConfirming ? (
                          <span className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleDeleteNucleo(nuc.id)}
                              className="px-2.5 py-1 text-xs font-medium text-white bg-red-700 rounded hover:bg-red-800"
                            >
                              Excluir
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteNucleoId(null)}
                              className="px-2 py-1 text-xs text-slate-600 hover:text-slate-900"
                            >
                              Cancelar
                            </button>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditNucleo(nuc)}
                              title="Editar núcleo"
                              className="p-1.5 text-slate-500 hover:text-[#0F4C81] hover:bg-slate-100 rounded"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              disabled={catalogs.nucleos.length <= 1}
                              onClick={() => setConfirmDeleteNucleoId(nuc.id)}
                              title={
                                catalogs.nucleos.length <= 1
                                  ? 'Mantenha ao menos um núcleo cadastrado'
                                  : 'Excluir núcleo'
                              }
                              className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-slate-400"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 2: EQUIPES / EMPREITEIRAS */}
      {activeTab === 'equipes' && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Equipes e Empreiteiras
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Disponíveis para seleção nos apontamentos do Diário de Obra e atribuição de RNCs.
              </p>
            </div>
            <button
              type="button"
              onClick={openCreateEquipe}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65] transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Nova Equipe
            </button>
          </div>

          {equipeFormOpen && (
            <form
              onSubmit={handleSaveEquipe}
              className="p-5 bg-slate-50 border-b border-slate-200 space-y-3"
            >
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-800">
                  {editingEquipeId ? 'Editar Equipe / Empreiteira' : 'Adicionar Nova Equipe / Empreiteira'}
                </p>
                <button
                  type="button"
                  onClick={() => setEquipeFormOpen(false)}
                  aria-label="Fechar formulário"
                  className="p-1 text-slate-400 hover:text-slate-700 rounded"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nome da Equipe / Empresa *
                  </label>
                  <input
                    type="text"
                    required
                    value={equipeNome}
                    onChange={(e) => setEquipeNome(e.target.value)}
                    placeholder="Ex.: Equipe Ômega — Drenagem"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0F4C81]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Encarregado / Líder
                  </label>
                  <input
                    type="text"
                    value={equipeEncarregado}
                    onChange={(e) => setEquipeEncarregado(e.target.value)}
                    placeholder="Ex.: José Roberto"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0F4C81]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Especialidade
                  </label>
                  <input
                    type="text"
                    value={equipeEspecialidade}
                    onChange={(e) => setEquipeEspecialidade(e.target.value)}
                    placeholder="Ex.: Terraplenagem e Asfalto"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0F4C81]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Telefone / WhatsApp
                  </label>
                  <input
                    type="text"
                    value={equipeContato}
                    onChange={(e) => setEquipeContato(e.target.value)}
                    placeholder="Ex.: (11) 99999-0000"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0F4C81]"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEquipeFormOpen(false)}
                  className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 text-xs font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65]"
                >
                  {editingEquipeId ? 'Salvar alterações' : 'Cadastrar equipe'}
                </button>
              </div>
            </form>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-3 px-5">Equipe / Subempreiteira</th>
                  <th className="py-3 px-4">Encarregado</th>
                  <th className="py-3 px-4">Especialidade</th>
                  <th className="py-3 px-4">Contato</th>
                  <th className="py-3 px-4">Histórico</th>
                  <th className="py-3 px-5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {catalogs.equipes.map((eq) => {
                  const usage = equipeUsage.get(eq.nome) ?? { diarios: 0, rncs: 0 };
                  const isConfirming = confirmDeleteEquipeId === eq.id;
                  return (
                    <tr key={eq.id} className="hover:bg-slate-50/70">
                      <td className="py-3.5 px-5 font-medium text-slate-900">{eq.nome}</td>
                      <td className="py-3.5 px-4 text-slate-600">
                        {eq.encarregado || <span className="text-slate-400">—</span>}
                      </td>
                      <td className="py-3.5 px-4 text-slate-600">
                        {eq.especialidade || <span className="text-slate-400">—</span>}
                      </td>
                      <td className="py-3.5 px-4 text-slate-600 font-mono text-xs whitespace-nowrap">
                        {eq.contato || <span className="text-slate-400 font-sans">—</span>}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
                        {usage.diarios} diários · {usage.rncs} RNCs
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        {isConfirming ? (
                          <span className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleDeleteEquipe(eq.id)}
                              className="px-2.5 py-1 text-xs font-medium text-white bg-red-700 rounded hover:bg-red-800"
                            >
                              Excluir
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteEquipeId(null)}
                              className="px-2 py-1 text-xs text-slate-600 hover:text-slate-900"
                            >
                              Cancelar
                            </button>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditEquipe(eq)}
                              title="Editar equipe"
                              className="p-1.5 text-slate-500 hover:text-[#0F4C81] hover:bg-slate-100 rounded"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              disabled={catalogs.equipes.length <= 1}
                              onClick={() => setConfirmDeleteEquipeId(eq.id)}
                              title={
                                catalogs.equipes.length <= 1
                                  ? 'Mantenha ao menos uma equipe cadastrada'
                                  : 'Excluir equipe'
                              }
                              className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-slate-400"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 3: NORMAS TÉCNICAS */}
      {activeTab === 'normas' && (
        <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Catálogo de Normas e Especificações Técnicas
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Utilizado na abertura de RNCs e como referência pelo diagnóstico automático de fotos.
              </p>
            </div>
            <button
              type="button"
              onClick={handleRestoreDefaultNormas}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restaurar normas padrão
            </button>
          </div>

          <form
            onSubmit={handleAddNorma}
            className="p-4 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row gap-2"
          >
            <input
              type="text"
              value={newNormaText}
              onChange={(e) => setNewNormaText(e.target.value)}
              placeholder="Ex.: ABNT NBR 15575 — Desempenho de Edificações Habitacionais"
              className="flex-1 px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0F4C81]"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65] whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Adicionar Norma
            </button>
          </form>

          <ul className="divide-y divide-slate-100">
            {catalogs.normas.map((norma, idx) => (
              <li
                key={`${norma}-${idx}`}
                className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <span className="text-xs font-mono tabular-nums text-slate-400 w-6 shrink-0">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  {editingNormaIdx === idx ? (
                    <input
                      type="text"
                      value={editingNormaText}
                      onChange={(e) => setEditingNormaText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleSaveEditNorma(idx);
                        }
                        if (e.key === 'Escape') {
                          setEditingNormaIdx(null);
                        }
                      }}
                      autoFocus
                      className="flex-1 px-2.5 py-1 text-sm bg-white border border-[#0F4C81] rounded focus:outline-none"
                    />
                  ) : (
                    <span className="text-sm text-slate-800 truncate">{norma}</span>
                  )}
                </div>

                <div className="inline-flex items-center gap-1 shrink-0">
                  {editingNormaIdx === idx ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handleSaveEditNorma(idx)}
                        title="Salvar norma"
                        className="p-1.5 text-emerald-700 hover:bg-emerald-50 rounded"
                      >
                        <Check className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingNormaIdx(null)}
                        title="Cancelar"
                        className="p-1.5 text-slate-500 hover:bg-slate-100 rounded"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingNormaIdx(idx);
                          setEditingNormaText(norma);
                        }}
                        title="Editar norma"
                        className="p-1.5 text-slate-500 hover:text-[#0F4C81] hover:bg-slate-100 rounded"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={catalogs.normas.length <= 1}
                        onClick={() => handleDeleteNorma(idx)}
                        title="Remover norma"
                        className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded disabled:opacity-35"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* TAB 4: CATEGORIAS E UNIDADES DE SERVIÇO */}
      {activeTab === 'itens' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-slate-500">
              Padronize as disciplinas e unidades exibidas ao cadastrar itens na Planilha de Medição.
            </p>
            <button
              type="button"
              onClick={handleRestoreDefaultsItems}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restaurar padrões
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Categorias */}
            <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200">
                <h2 className="text-base font-semibold text-slate-900">
                  Categorias / Disciplinas de Serviço
                </h2>
              </div>
              <form
                onSubmit={handleAddCategoria}
                className="p-4 bg-slate-50 border-b border-slate-200 flex gap-2"
              >
                <input
                  type="text"
                  value={newCategoria}
                  onChange={(e) => setNewCategoria(e.target.value)}
                  placeholder="Ex.: Drenagem Pluvial, Elétrica..."
                  className="flex-1 px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0F4C81]"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65] whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  Adicionar
                </button>
              </form>
              <ul className="divide-y divide-slate-100">
                {catalogs.categorias.map((cat) => (
                  <li
                    key={cat}
                    className="px-5 py-2.5 flex items-center justify-between text-sm text-slate-800 hover:bg-slate-50/70"
                  >
                    <span>{cat}</span>
                    <button
                      type="button"
                      disabled={catalogs.categorias.length <= 1}
                      onClick={() => handleDeleteCategoria(cat)}
                      title="Remover categoria"
                      className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded disabled:opacity-35"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>

            {/* Unidades */}
            <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200">
                <h2 className="text-base font-semibold text-slate-900">
                  Unidades de Medição
                </h2>
              </div>
              <form
                onSubmit={handleAddUnidade}
                className="p-4 bg-slate-50 border-b border-slate-200 flex gap-2"
              >
                <input
                  type="text"
                  value={newUnidade}
                  onChange={(e) => setNewUnidade(e.target.value)}
                  placeholder="Ex.: km, t, m³/km, mês..."
                  className="flex-1 px-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0F4C81]"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65] whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  Adicionar
                </button>
              </form>
              <ul className="divide-y divide-slate-100">
                {catalogs.unidades.map((unit) => (
                  <li
                    key={unit}
                    className="px-5 py-2.5 flex items-center justify-between text-sm hover:bg-slate-50/70"
                  >
                    <span className="font-mono font-medium text-slate-900">{unit}</span>
                    <button
                      type="button"
                      disabled={catalogs.unidades.length <= 1}
                      onClick={() => handleDeleteUnidade(unit)}
                      title="Remover unidade"
                      className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded disabled:opacity-35"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
