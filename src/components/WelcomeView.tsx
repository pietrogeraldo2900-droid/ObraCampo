import { useState } from 'react';
import {
  ArrowRight,
  Building2,
  Compass,
  Loader2,
  LogIn,
  Plus,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { AppSection, FieldWorkspaceState } from '../types/field';
import {
  computeGlobalMetrics,
  formatCurrencyBRL,
  formatNumberBR,
} from '../utils/calculations';
import heroSiteImg from '../assets/images/hero_obracampo_site_1795813825595.jpg';
import fieldInspectionImg from '../assets/images/field_tablet_inspection_1795813825380.jpg';
import blueprintDeskImg from '../assets/images/blueprint_measurement_desk_1795813824625.jpg';

interface WelcomeViewProps {
  workspace: FieldWorkspaceState;
  projectsCount: number;
  currentUser: User | null;
  authBusy: boolean;
  alwaysShowOnStart: boolean;
  onToggleAlwaysShow: (value: boolean) => void;
  onEnterApp: (section?: AppSection) => void;
  onStartNewProject: () => void;
  onSignIn: () => Promise<boolean>;
}

const CORE_MODULES_GROUP_A: Array<{
  num: string;
  section: AppSection;
  title: string;
  description: string;
}> = [
  {
    num: '01.',
    section: 'dashboard',
    title: 'Painel Executivo e Curva S Editável',
    description:
      'Acompanhamento físico-financeiro previsto × realizado com linha de base ajustável, produção diária de 30 dias e gráficos interativos de RNC.',
  },
  {
    num: '02.',
    section: 'diario',
    title: 'Diário de Obra com Foto e GPS',
    description:
      'Registro diário por núcleo, equipe, efetivo, clima, quantitativo executado, evidência fotográfica e coordenadas GPS de campo.',
  },
  {
    num: '03.',
    section: 'rnc',
    title: 'Qualidade, RNC (Antes × Depois) e Prazos',
    description:
      'Controle de não conformidades com comparativo fotográfico Antes × Depois, alertas de prazo vencido, normas ABNT/NR e diagnóstico visual.',
  },
];

const CORE_MODULES_GROUP_B: Array<{
  num: string;
  section: AppSection;
  title: string;
  description: string;
}> = [
  {
    num: '04.',
    section: 'mapa',
    title: 'Mapa GPS da Obra e RNCs',
    description:
      'Visualização georreferenciada da localização da obra e das ocorrências técnicas (RNCs) sobre mapa interativo para conferência espacial.',
  },
  {
    num: '05.',
    section: 'cadastros',
    title: 'Cadastros Estruturados da Obra',
    description:
      'Personalize núcleos, frentes de serviço, equipes executoras, normas de referência e categorias técnicas por contrato.',
  },
  {
    num: '06.',
    section: 'relatorio',
    title: 'Relatório PDF e Consultor Técnico',
    description:
      'Emissão de relatório técnico filtrado por obra, boletim, núcleo e fiscal, além de consultas rápidas sobre os dados do contrato.',
  },
];

const WORKFLOW_STEPS = [
  {
    step: '01.',
    title: 'Estruture o contrato',
    detail:
      'Cadastre a obra, defina núcleos, equipes e importe a planilha orçamentária via Excel (.xlsx) ou CSV em segundos.',
  },
  {
    step: '02.',
    title: 'Aponte a produção em campo',
    detail:
      'Registre quantitativos, fotos, GPS, efetivo e RNCs (Antes × Depois) com cache offline e sincronização automática.',
  },
  {
    step: '03.',
    title: 'Feche medições e trate RNCs',
    detail:
      'Acompanhe a Curva S, identifique alertas de aditivo e encerre boletins de medição mensais com histórico travado.',
  },
  {
    step: '04.',
    title: 'Emita o relatório técnico',
    detail:
      'Exporte o PDF consolidado com memória de cálculo, diário e pendências pronto para protocolo e auditoria.',
  },
];

export function WelcomeView({
  workspace,
  projectsCount,
  currentUser,
  authBusy,
  alwaysShowOnStart,
  onToggleAlwaysShow,
  onEnterApp,
  onStartNewProject,
  onSignIn,
}: WelcomeViewProps) {
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [deskImgFailed, setDeskImgFailed] = useState(false);
  const [fieldImgFailed, setFieldImgFailed] = useState(false);

  const metrics = computeGlobalMetrics(workspace);

  const handleGoogleSignIn = async () => {
    const signedIn = await onSignIn();
    if (signedIn) {
      onEnterApp('dashboard');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs border-b border-slate-200">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            ObraCampo
          </button>

          <nav
            aria-label="Seções da apresentação"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600"
          >
            <a
              href="#modulos"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Módulos
            </a>
            <a
              href="#fluxo"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Fluxo em Campo
            </a>
            <a
              href="#indicadores"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Indicadores
            </a>
            <a
              href="#comecar"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Primeiros Passos
            </a>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => onEnterApp('dashboard')}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65] transition-colors whitespace-nowrap shrink-0"
            >
              Acessar Sistema
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero Section: Asymmetric Split + Full-Width Live Indicators Strip */}
        <section className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 pt-10 lg:pt-14 pb-12 lg:pb-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
            {/* Editorial Value Proposition */}
            <div className="lg:col-span-5 flex flex-col justify-between gap-8">
              <div className="space-y-5">
                <p className="text-xs font-medium text-slate-500">
                  Engenharia Civil · Fiscalização de Obras · Medição Contratual
                </p>

                <h1
                  className="font-bold tracking-tight text-slate-900 leading-[1.08]"
                  style={{ fontSize: 'clamp(2.25rem, 3.6vw, 3.35rem)' }}
                >
                  Fiscalização de obras do canteiro ao boletim de medição.
                </h1>

                <p className="text-base text-slate-600 leading-relaxed max-w-[52ch]">
                  Centralize diário de obra, planilha orçamentária, fechamento de boletins,
                  controle de não conformidades (RNC) e mapa georreferenciado em um único
                  ambiente técnico — com operação offline em campo e sincronização na nuvem.
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => onEnterApp('dashboard')}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65] transition-colors whitespace-nowrap shrink-0"
                  >
                    Acessar Painel da Obra
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  {currentUser ? (
                    <button
                      type="button"
                      onClick={onStartNewProject}
                      className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-4 h-4 text-[#0F4C81]" />
                      Cadastrar Nova Obra
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={authBusy}
                      onClick={() => void handleGoogleSignIn()}
                      className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
                    >
                      {authBusy ? (
                        <Loader2 className="w-4 h-4 animate-spin text-[#0F4C81]" />
                      ) : (
                        <LogIn className="w-4 h-4 text-[#0F4C81]" />
                      )}
                      Entrar com Google
                    </button>
                  )}
                </div>
              </div>

              <div className="pt-5 border-t border-slate-200 text-xs text-slate-500 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <span>Multi-contratos</span>
                <span aria-hidden="true">·</span>
                <span>Curva S e Boletins (BM)</span>
                <span aria-hidden="true">·</span>
                <span>Relatório PDF e Excel (CSV)</span>
                <span aria-hidden="true">·</span>
                <span>PWA Offline</span>
              </div>
            </div>

            {/* Hero Focal Photograph (16:9 / Full-Height Stretch) */}
            <div className="lg:col-span-7">
              <div className="relative rounded-lg overflow-hidden border border-slate-200 bg-slate-900 min-h-[280px] sm:min-h-[360px] lg:h-full">
                {!heroImgFailed ? (
                  <img
                    src={heroSiteImg}
                    alt="Equipe técnica de engenharia civil fiscalizando obra de drenagem e pavimentação urbana"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full min-h-[320px] bg-gradient-to-br from-slate-800 via-slate-900 to-[#0F4C81] flex flex-col items-center justify-center p-8 text-center text-slate-200">
                    <Building2 className="w-10 h-10 text-slate-300 mb-3" />
                    <p className="text-sm font-semibold">ObraCampo — Fiscalização de Obras</p>
                    <p className="text-xs text-slate-300 mt-1">
                      Acompanhamento físico-financeiro, RNCs e medições contratuais
                    </p>
                  </div>
                )}
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-transparent p-5 sm:p-6">
                  <p className="text-xs text-slate-300 font-mono tabular-nums">
                    {workspace.config.numeroContrato} · {workspace.config.boletimAtual}
                  </p>
                  <p className="text-sm sm:text-base font-semibold text-white mt-0.5 leading-snug">
                    {workspace.config.nomeObra}
                  </p>
                  <p className="text-xs text-slate-300 mt-1">
                    {workspace.config.localizacao} · Responsável:{' '}
                    {workspace.config.responsavelTecnico}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Full-Width 4-Column Live System Summary Strip */}
          <div
            id="indicadores"
            className="mt-10 bg-white border border-slate-200 rounded-lg grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 scroll-mt-24"
          >
            <div className="p-5 space-y-1">
              <p className="text-xs font-medium text-slate-500">Contratos no Ambiente</p>
              <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
                {projectsCount} {projectsCount === 1 ? 'obra ativa' : 'obras ativas'}
              </p>
              <p className="text-xs text-slate-500 truncate">
                {currentUser
                  ? `Conta: ${currentUser.displayName || currentUser.email}`
                  : 'Modo demonstração local pronto para uso'}
              </p>
            </div>

            <div className="p-5 space-y-1">
              <p className="text-xs font-medium text-slate-500">Avanço Físico Global</p>
              <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
                {formatNumberBR(metrics.avancoFisicoGlobal, 1)}%
              </p>
              <p className="text-xs text-slate-500 font-mono tabular-nums">
                {formatCurrencyBRL(metrics.valorTotalMedido)} medido acumulado
              </p>
            </div>

            <div className="p-5 space-y-1">
              <p className="text-xs font-medium text-slate-500">Produção e Planilha</p>
              <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
                {workspace.logs.length} apont.
              </p>
              <p className="text-xs text-slate-500 font-mono tabular-nums">
                {workspace.services.length} serviços em {metrics.nucleoSummaries.length} núcleos
              </p>
            </div>

            <div className="p-5 space-y-1">
              <p className="text-xs font-medium text-slate-500">Controle de Qualidade (RNC)</p>
              <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900">
                {workspace.rncs.length} registros
              </p>
              <p className="text-xs text-slate-500">
                {metrics.rncsAbertas > 0
                  ? `${metrics.rncsAbertas} em aberto ou tratamento`
                  : 'Nenhuma pendência em aberto'}
              </p>
            </div>
          </div>
        </section>

        {/* Core Capabilities — Asymmetric Editorial Bento Grid */}
        <section
          id="modulos"
          className="border-t border-slate-200 bg-white py-14 lg:py-20 scroll-mt-16"
        >
          <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
            <div className="max-w-2xl space-y-2">
              <p className="text-xs font-medium text-[#0F4C81]">Estrutura da Plataforma</p>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                Módulos integrados para fiscalização técnica e medição de obras
              </h2>
              <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                Cada etapa da obra conversa com a mesma base de dados: um apontamento no diário
                atualiza automaticamente a planilha contratual, a Curva S e o relatório final.
              </p>
            </div>

            {/* Asymmetric Row 1: 7-col Visual Spotlight + 5-col Numbered Modules */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              <div className="lg:col-span-7 bg-slate-50 border border-slate-200 rounded-lg overflow-hidden flex flex-col justify-between">
                <div className="aspect-[16/9] w-full bg-slate-200 overflow-hidden">
                  {!deskImgFailed ? (
                    <img
                      src={blueprintDeskImg}
                      alt="Mesa técnica de engenharia com projetos, escalímetro e capacete de obra"
                      referrerPolicy="no-referrer"
                      onError={() => setDeskImgFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full bg-slate-800 flex items-center justify-center text-slate-300 text-sm">
                      Planilha Contratual e Boletins de Medição
                    </div>
                  )}
                </div>
                <div className="p-6 space-y-4">
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-slate-500">
                      Medição Contratual · Fechamento por BM · Alertas de Aditivo
                    </p>
                    <h3 className="text-xl font-semibold text-slate-900">
                      Da planilha orçamentária ao Boletim de Medição sem retrabalho
                    </h3>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      Confronte quantidades executadas com o saldo contratual em tempo real,
                      receba alertas automáticos ao se aproximar do limite de cada item e encerre
                      boletins mensais (BM-01, BM-02, BM-03) mantendo o histórico auditável.
                    </p>
                  </div>
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => onEnterApp('medicao')}
                      className="inline-flex items-center gap-1.5 text-sm font-medium text-[#0F4C81] hover:underline whitespace-nowrap shrink-0"
                    >
                      Abrir Boletim de Medição
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-6 flex flex-col justify-between">
                <div className="divide-y divide-slate-200">
                  {CORE_MODULES_GROUP_A.map((mod) => (
                    <button
                      key={mod.section}
                      type="button"
                      onClick={() => onEnterApp(mod.section)}
                      className="w-full text-left py-5 first:pt-1 last:pb-1 group transition-colors"
                    >
                      <div className="flex items-baseline justify-between gap-3">
                        <h3 className="text-base font-semibold text-slate-900 group-hover:text-[#0F4C81] transition-colors">
                          <span className="font-mono text-sm text-[#0F4C81] mr-2">{mod.num}</span>
                          {mod.title}
                        </h3>
                        <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-[#0F4C81] group-hover:translate-x-0.5 transition-all shrink-0" />
                      </div>
                      <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                        {mod.description}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Asymmetric Row 2: 5-col Numbered Modules + 7-col Field Mobility Spotlight */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-6 flex flex-col justify-between order-2 lg:order-1">
                <div className="divide-y divide-slate-200">
                  {CORE_MODULES_GROUP_B.map((mod) => (
                    <button
                      key={mod.section}
                      type="button"
                      onClick={() => onEnterApp(mod.section)}
                      className="w-full text-left py-5 first:pt-1 last:pb-1 group transition-colors"
                    >
                      <div className="flex items-baseline justify-between gap-3">
                        <h3 className="text-base font-semibold text-slate-900 group-hover:text-[#0F4C81] transition-colors">
                          <span className="font-mono text-sm text-[#0F4C81] mr-2">{mod.num}</span>
                          {mod.title}
                        </h3>
                        <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-[#0F4C81] group-hover:translate-x-0.5 transition-all shrink-0" />
                      </div>
                      <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                        {mod.description}
                      </p>
                    </button>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-7 bg-slate-50 border border-slate-200 rounded-lg overflow-hidden flex flex-col justify-between order-1 lg:order-2">
                <div className="aspect-[16/9] w-full bg-slate-200 overflow-hidden">
                  {!fieldImgFailed ? (
                    <img
                      src={fieldInspectionImg}
                      alt="Fiscal de obra registrando apontamentos em tablet resistente no canteiro"
                      referrerPolicy="no-referrer"
                      onError={() => setFieldImgFailed(true)}
                      className="w-full h-full object-cover object-top"
                    />
                  ) : (
                    <div className="w-full h-full bg-slate-800 flex items-center justify-center text-slate-300 text-sm">
                      Operação em Campo — Diário de Obra e GPS
                    </div>
                  )}
                </div>
                <div className="p-6 space-y-4">
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-slate-500">
                      Operação em Canteiro · Fila Offline PWA · Evidências com GPS
                    </p>
                    <h3 className="text-xl font-semibold text-slate-900">
                      Projetado para funcionar no canteiro, com ou sem sinal de internet
                    </h3>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      Instale o ObraCampo no celular ou tablet, lance apontamentos diários e
                      registre fotos de RNC mesmo em áreas sem cobertura. Assim que a conexão
                      retornar, os dados são sincronizados automaticamente na sua conta.
                    </p>
                  </div>
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => onEnterApp('diario')}
                      className="inline-flex items-center gap-1.5 text-sm font-medium text-[#0F4C81] hover:underline whitespace-nowrap shrink-0"
                    >
                      Abrir Diário de Obra
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Operational 4-Step Workflow */}
        <section id="fluxo" className="py-14 lg:py-20 scroll-mt-16">
          <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
            <div className="max-w-2xl space-y-2">
              <p className="text-xs font-medium text-[#0F4C81]">Como Funciona</p>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                Fluxo contínuo em quatro etapas
              </h2>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
              {WORKFLOW_STEPS.map((item) => (
                <div key={item.step} className="p-6 space-y-2.5">
                  <p className="text-sm font-mono font-semibold text-[#0F4C81]">{item.step}</p>
                  <h3 className="text-base font-semibold text-slate-900">{item.title}</h3>
                  <p className="text-sm text-slate-600 leading-relaxed">{item.detail}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Conversion / Quick Start Entry Block */}
        <section id="comecar" className="pb-16 lg:pb-20 scroll-mt-16">
          <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="bg-white border border-slate-200 rounded-lg p-6 sm:p-8 lg:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-7 space-y-4">
                <p className="text-xs font-medium text-[#0F4C81]">Primeiros Passos</p>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
                  Escolha como deseja iniciar no ObraCampo
                </h2>
                <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-[58ch]">
                  Você pode explorar imediatamente a obra carregada com dados completos de
                  demonstração ou cadastrar um novo contrato do zero com seus próprios núcleos,
                  equipes e planilha contratual.
                </p>

                <label className="inline-flex items-center gap-2.5 pt-2 text-xs text-slate-600 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={alwaysShowOnStart}
                    onChange={(e) => onToggleAlwaysShow(e.target.checked)}
                    className="rounded border-slate-300 text-[#0F4C81] focus:ring-[#0F4C81]"
                  />
                  Mostrar esta tela de apresentação sempre ao abrir o sistema
                </label>
              </div>

              <div className="lg:col-span-5 flex flex-col gap-3">
                <button
                  type="button"
                  onClick={() => onEnterApp('dashboard')}
                  className="w-full inline-flex items-center justify-between gap-3 px-5 py-3 text-sm font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65] transition-colors whitespace-nowrap"
                >
                  <span>Explorar Painel Executivo</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={onStartNewProject}
                  className="w-full inline-flex items-center justify-between gap-3 px-5 py-3 text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap"
                >
                  <span>Cadastrar Nova Obra / Contrato</span>
                  <Plus className="w-4 h-4 text-[#0F4C81] shrink-0" />
                </button>

                {!currentUser ? (
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => void handleGoogleSignIn()}
                    className="w-full inline-flex items-center justify-between gap-3 px-5 py-3 text-sm font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100 disabled:opacity-60 transition-colors whitespace-nowrap"
                  >
                    <span>Entrar com Google e sincronizar</span>
                    {authBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[#0F4C81] shrink-0" />
                    ) : (
                      <LogIn className="w-4 h-4 text-slate-500 shrink-0" />
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onEnterApp('relatorio')}
                    className="w-full inline-flex items-center justify-between gap-3 px-5 py-3 text-sm font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100 transition-colors whitespace-nowrap"
                  >
                    <span>Gerar Relatório Técnico em PDF</span>
                    <Compass className="w-4 h-4 text-slate-500 shrink-0" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span
              className="text-sm font-bold text-slate-900"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              ObraCampo
            </span>
            <span aria-hidden="true">·</span>
            <span>Gestão técnica de obras, medições e qualidade em campo</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <button
              type="button"
              onClick={() => onEnterApp('dashboard')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap"
            >
              Painel
            </button>
            <button
              type="button"
              onClick={() => onEnterApp('diario')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap"
            >
              Diário
            </button>
            <button
              type="button"
              onClick={() => onEnterApp('medicao')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap"
            >
              Medição
            </button>
            <button
              type="button"
              onClick={() => onEnterApp('rnc')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap"
            >
              RNC
            </button>
            <button
              type="button"
              onClick={() => onEnterApp('relatorio')}
              className="hover:text-slate-900 transition-colors whitespace-nowrap"
            >
              Relatório PDF
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
