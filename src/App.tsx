import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  ClipboardList,
  Compass,
  Download,
  FileText,
  LayoutDashboard,
  Loader2,
  LogIn,
  LogOut,
  MapPin,
  Menu,
  MessageSquare,
  Plus,
  RefreshCw,
  Ruler,
  SlidersHorizontal,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import {
  onIdTokenChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import {
  AppSection,
  CatalogRenameBatch,
  ChatMessageItem,
  DailyLogEntry,
  FieldWorkspaceState,
  MeasurementBulletin,
  PlannedCurvePoint,
  ProjectCatalogs,
  ProjectConfig,
  ProjectSummary,
  RncRecord,
  RncSeverity,
  RncStatus,
  ServiceItem,
} from './types/field';
import {
  DEFAULT_PROJECT_CATALOGS,
  INITIAL_WORKSPACE_STATE,
  createDefaultCatalogsForNewProject,
} from './data/initialData';
import {
  computeGlobalMetrics,
  formatNumberBR,
  generateNextRncCode,
  generatePlannedCurve,
} from './utils/calculations';
import { generateTechnicalPdfReport, PdfReportOptions } from './utils/pdfReport';
import { auth, googleAuthProvider } from './lib/firebase';
import {
  clearCloudChatHistory,
  closeCloudBulletin,
  createCloudProject,
  deleteCloudProject,
  fetchCloudChatHistory,
  fetchCloudProjects,
  fetchCloudWorkspace,
  removeCloudLog,
  removeCloudRnc,
  removeCloudService,
  replaceCloudWorkspace,
  saveCloudCatalogs,
  saveCloudConfig,
  saveCloudLog,
  saveCloudPlannedCurve,
  saveCloudRnc,
  saveCloudService,
  saveCloudServicesBatch,
} from './lib/api';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import {
  enqueueOfflineMutation,
  flushOfflineQueue,
  loadOfflineQueue,
  OfflineMutation,
} from './utils/offlineQueue';
import {
  loadCachedWorkspaceForUser,
  saveCachedProjectsForUser,
  saveCachedWorkspaceForUser,
} from './utils/offlineDb';
import { DashboardView } from './components/DashboardView';
import { DailyLogView } from './components/DailyLogView';
import { MeasurementView } from './components/MeasurementView';
import { RncStatusFilterOption, RncView } from './components/RncView';
import { ReportView } from './components/ReportView';
import { FieldMapView } from './components/FieldMapView';
import { AssistantView } from './components/AssistantView';
import { CatalogsView } from './components/CatalogsView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { WelcomeView } from './components/WelcomeView';

const LEGACY_STORAGE_KEY = 'obracampo_workspace_v1';
const MULTI_STORAGE_KEY = 'obracampo_projects_v2';
const WELCOME_SEEN_KEY = 'obracampo_welcome_seen_v1';
const WELCOME_ALWAYS_KEY = 'obracampo_welcome_always_v1';

interface GuestProjectsStore {
  activeProjectId: string;
  projects: Record<string, FieldWorkspaceState>;
}

function normalizeWorkspaceState(raw: Partial<FieldWorkspaceState>): FieldWorkspaceState {
  const rawCat = raw.catalogs;
  const catalogs: ProjectCatalogs = {
    nucleos: Array.isArray(rawCat?.nucleos) ? rawCat.nucleos : DEFAULT_PROJECT_CATALOGS.nucleos,
    equipes: Array.isArray(rawCat?.equipes) ? rawCat.equipes : DEFAULT_PROJECT_CATALOGS.equipes,
    normas: Array.isArray(rawCat?.normas) ? rawCat.normas : DEFAULT_PROJECT_CATALOGS.normas,
    categorias: Array.isArray(rawCat?.categorias)
      ? rawCat.categorias
      : DEFAULT_PROJECT_CATALOGS.categorias,
    unidades: Array.isArray(rawCat?.unidades) ? rawCat.unidades : DEFAULT_PROJECT_CATALOGS.unidades,
  };

  return {
    projectId: raw.projectId || INITIAL_WORKSPACE_STATE.projectId,
    config: raw.config ? { ...INITIAL_WORKSPACE_STATE.config, ...raw.config } : INITIAL_WORKSPACE_STATE.config,
    catalogs,
    services: Array.isArray(raw.services) ? raw.services : INITIAL_WORKSPACE_STATE.services,
    logs: Array.isArray(raw.logs) ? raw.logs : INITIAL_WORKSPACE_STATE.logs,
    rncs: Array.isArray(raw.rncs) ? raw.rncs : INITIAL_WORKSPACE_STATE.rncs,
    bulletins: Array.isArray(raw.bulletins) ? raw.bulletins : INITIAL_WORKSPACE_STATE.bulletins,
    plannedCurve: Array.isArray(raw.plannedCurve) ? raw.plannedCurve : INITIAL_WORKSPACE_STATE.plannedCurve,
  };
}

function toProjectSummary(ws: FieldWorkspaceState): ProjectSummary {
  return {
    id: ws.projectId,
    nomeObra: ws.config.nomeObra,
    numeroContrato: ws.config.numeroContrato,
    contratante: ws.config.contratante,
    localizacao: ws.config.localizacao,
    boletimAtual: ws.config.boletimAtual,
  };
}

function loadGuestStore(): GuestProjectsStore {
  try {
    const rawMulti = localStorage.getItem(MULTI_STORAGE_KEY);
    if (rawMulti) {
      const parsed = JSON.parse(rawMulti) as GuestProjectsStore;
      if (parsed && parsed.projects && typeof parsed.projects === 'object') {
        const keys = Object.keys(parsed.projects);
        if (keys.length > 0) {
          const normalized: Record<string, FieldWorkspaceState> = {};
          for (const key of keys) {
            normalized[key] = normalizeWorkspaceState({ ...parsed.projects[key], projectId: key });
          }
          const activeId = normalized[parsed.activeProjectId] ? parsed.activeProjectId : keys[0];
          return { activeProjectId: activeId, projects: normalized };
        }
      }
    }

    const rawLegacy = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (rawLegacy) {
      const parsed = JSON.parse(rawLegacy) as Partial<FieldWorkspaceState>;
      const migrated = normalizeWorkspaceState(parsed);
      return {
        activeProjectId: migrated.projectId,
        projects: { [migrated.projectId]: migrated },
      };
    }
  } catch {
    // Fallback cleanly to initial dataset
  }

  return {
    activeProjectId: INITIAL_WORKSPACE_STATE.projectId,
    projects: {
      [INITIAL_WORKSPACE_STATE.projectId]: INITIAL_WORKSPACE_STATE,
    },
  };
}

const NAV_ITEMS: {
  id: AppSection;
  label: string;
  breadcrumb: string;
  icon: typeof LayoutDashboard;
}[] = [
  {
    id: 'dashboard',
    label: 'Painel e Curva S',
    breadcrumb: 'Painel Executivo',
    icon: LayoutDashboard,
  },
  {
    id: 'diario',
    label: 'Diário de Obra',
    breadcrumb: 'Diário de Obra',
    icon: ClipboardList,
  },
  {
    id: 'medicao',
    label: 'Boletim de Medição',
    breadcrumb: 'Medição e Planilha',
    icon: Ruler,
  },
  {
    id: 'rnc',
    label: 'Qualidade e RNC',
    breadcrumb: 'Não Conformidades (RNC)',
    icon: AlertTriangle,
  },
  {
    id: 'mapa',
    label: 'Mapa de Campo (GPS)',
    breadcrumb: 'Mapa das Frentes e RNCs',
    icon: MapPin,
  },
  {
    id: 'assistente',
    label: 'Consultor Gemini',
    breadcrumb: 'Consultor Técnico Gemini',
    icon: MessageSquare,
  },
  {
    id: 'cadastros',
    label: 'Cadastros',
    breadcrumb: 'Cadastros da Obra',
    icon: SlidersHorizontal,
  },
  {
    id: 'relatorio',
    label: 'Relatório PDF',
    breadcrumb: 'Relatório Técnico e Exportação',
    icon: FileText,
  },
];

export default function App() {
  const initialGuest = useMemo(() => loadGuestStore(), []);
  const [guestProjects, setGuestProjects] = useState<Record<string, FieldWorkspaceState>>(
    initialGuest.projects
  );
  const [workspace, setWorkspace] = useState<FieldWorkspaceState>(
    initialGuest.projects[initialGuest.activeProjectId] ?? INITIAL_WORKSPACE_STATE
  );
  const [cloudProjects, setCloudProjects] = useState<ProjectSummary[]>([]);
  const [switchingProject, setSwitchingProject] = useState(false);

  const [activeSection, setActiveSection] = useState<AppSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Welcome / Presentation Screen state (shown automatically on first access)
  const [alwaysShowWelcome, setAlwaysShowWelcome] = useState<boolean>(() => {
    try {
      return localStorage.getItem(WELCOME_ALWAYS_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [showWelcome, setShowWelcome] = useState<boolean>(() => {
    try {
      const alwaysShow = localStorage.getItem(WELCOME_ALWAYS_KEY) === '1';
      const hasSeen = localStorage.getItem(WELCOME_SEEN_KEY) === '1';
      return alwaysShow || !hasSeen;
    } catch {
      return true;
    }
  });

  // New Project Modal
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [projectBusy, setProjectBusy] = useState(false);
  const [confirmDeleteProject, setConfirmDeleteProject] = useState(false);
  const [newProjectForm, setNewProjectForm] = useState({
    nomeObra: '',
    numeroContrato: '',
    contratante: 'Prefeitura Municipal de Carapicuíba',
    localizacao: 'Carapicuíba — SP',
    responsavelTecnico: INITIAL_WORKSPACE_STATE.config.responsavelTecnico,
    boletimAtual: 'BM-01 (Mês 01)',
  });

  // Firebase Auth state (token kept strictly in memory, never in localStorage)
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const loadedUidRef = useRef<string | null>(null);
  const [cloudHydratedUid, setCloudHydratedUid] = useState<string | null>(null);

  // Offline / PWA Queue state
  const isOnline = useOnlineStatus();
  const [pendingQueueCount, setPendingQueueCount] = useState<number>(() => loadOfflineQueue().length);
  const [isFlushingQueue, setIsFlushingQueue] = useState(false);

  // Google Maps Platform Tier 1 quota banner state (Case A Demo Key)
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  // Gemini technical chat messages
  const [chatMessages, setChatMessages] = useState<ChatMessageItem[]>([]);

  // Shared modal triggers from header / dashboard shortcuts
  const [dailyModalOpen, setDailyModalOpen] = useState(false);
  const [rncModalOpen, setRncModalOpen] = useState(false);
  const [rncPresetFilter, setRncPresetFilter] = useState<{
    status?: RncStatusFilterOption;
    severity?: 'Todas' | RncSeverity;
    nonce: number;
  }>({ nonce: 0 });

  // Direct PDF generation state
  const [reportOptions, setReportOptions] = useState<PdfReportOptions>({
    includeMeasurement: true,
    includeDailyLogs: true,
    includeRncs: true,
    includeSignatures: true,
  });
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [pdfFeedback, setPdfFeedback] = useState<string | null>(null);

  const projectsList: ProjectSummary[] = useMemo(() => {
    if (currentUser) {
      if (cloudProjects.length > 0) return cloudProjects;
      return [toProjectSummary(workspace)];
    }
    return Object.values(guestProjects).map(toProjectSummary);
  }, [currentUser, cloudProjects, guestProjects, workspace]);

  // Listen for Google Maps Demo Key quota exceeded events
  useEffect(() => {
    const onQuotaExceeded = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  // Keep auth state and token synchronized
  useEffect(() => {
    const unsubscribe = onIdTokenChanged(auth, async (user) => {
      setCurrentUser(user);
      if (!user) {
        setAuthToken(null);
        setCloudProjects([]);
        loadedUidRef.current = null;
        setCloudHydratedUid(null);
        return;
      }

      if (loadedUidRef.current === user.uid) {
        try {
          const freshToken = await user.getIdToken();
          setAuthToken(freshToken);
        } catch {
          // Offline token refresh ignored gracefully
        }
        return;
      }

      loadedUidRef.current = user.uid;
      setSyncError(null);

      // Hydrate immediately from IndexedDB cache when offline (or before network completes)
      const cachedSnapshot = await loadCachedWorkspaceForUser(user.uid);
      if (cachedSnapshot && !navigator.onLine) {
        setCloudProjects(cachedSnapshot.projects);
        setWorkspace(normalizeWorkspaceState(cachedSnapshot.workspace));
        setCloudHydratedUid(user.uid);
        return;
      }

      try {
        const freshToken = await user.getIdToken();
        setAuthToken(freshToken);

        // Flush any pending offline changes before loading fresh state
        if (navigator.onLine && loadOfflineQueue().length > 0) {
          const flushed = await flushOfflineQueue(freshToken);
          setPendingQueueCount(flushed.remaining.length);
        }

        const [{ projects }, cloudWorkspace] = await Promise.all([
          fetchCloudProjects(freshToken),
          fetchCloudWorkspace(freshToken),
        ]);
        const cloudChat = await fetchCloudChatHistory(freshToken, cloudWorkspace.projectId);
        setCloudProjects(projects);
        setWorkspace(cloudWorkspace);
        setChatMessages(cloudChat.messages);
        setCloudHydratedUid(user.uid);

        void saveCachedProjectsForUser(user.uid, projects);
        void saveCachedWorkspaceForUser(user.uid, cloudWorkspace);
      } catch (err) {
        if (cachedSnapshot) {
          setCloudProjects(cachedSnapshot.projects);
          setWorkspace(normalizeWorkspaceState(cachedSnapshot.workspace));
          setCloudHydratedUid(user.uid);
        }
        if (navigator.onLine) {
          setSyncError(
            err instanceof Error
              ? err.message
              : 'Não foi possível carregar os dados salvos da sua conta.'
          );
        }
      }
    });

    return () => unsubscribe();
  }, []);

  // Automatically flush offline queue when reconnecting while signed in
  const handleManualFlushQueue = useCallback(async () => {
    if (!currentUser || !isOnline || isFlushingQueue) return;
    if (loadOfflineQueue().length === 0) {
      setPendingQueueCount(0);
      return;
    }

    setIsFlushingQueue(true);
    try {
      const freshToken = await currentUser.getIdToken();
      setAuthToken(freshToken);
      const result = await flushOfflineQueue(freshToken);
      setPendingQueueCount(result.remaining.length);
      if (result.remaining.length === 0) {
        setSyncError(null);
      }
    } catch {
      // Keep items queued for next retry
    } finally {
      setIsFlushingQueue(false);
    }
  }, [currentUser, isOnline, isFlushingQueue]);

  useEffect(() => {
    if (isOnline && currentUser && pendingQueueCount > 0) {
      void handleManualFlushQueue();
    }
  }, [isOnline, currentUser, pendingQueueCount, handleManualFlushQueue]);

  const persistIfSignedIn = useCallback(
    async (
      task: (token: string) => Promise<unknown>,
      offlineFallback?: Omit<OfflineMutation, 'id'>
    ) => {
      if (!currentUser) return;

      if (!navigator.onLine && offlineFallback) {
        const nextQueue = enqueueOfflineMutation(offlineFallback);
        setPendingQueueCount(nextQueue.length);
        return;
      }

      try {
        const freshToken = await currentUser.getIdToken();
        setAuthToken(freshToken);
        await task(freshToken);
        setSyncError(null);
      } catch (err) {
        const isLikelyNetworkError =
          !navigator.onLine ||
          (err instanceof TypeError) ||
          (err instanceof Error && /failed to fetch|network|load failed/i.test(err.message));

        if (isLikelyNetworkError && offlineFallback) {
          const nextQueue = enqueueOfflineMutation(offlineFallback);
          setPendingQueueCount(nextQueue.length);
          return;
        }

        setSyncError(
          err instanceof Error
            ? err.message
            : 'Falha ao salvar alteração na sua conta. Tente novamente.'
        );
      }
    },
    [currentUser]
  );

  // Sync guest multi-project store in localStorage when signed out
  useEffect(() => {
    if (currentUser) return;
    setGuestProjects((prev) => {
      const next = { ...prev, [workspace.projectId]: workspace };
      try {
        const payload: GuestProjectsStore = {
          activeProjectId: workspace.projectId,
          projects: next,
        };
        localStorage.setItem(MULTI_STORAGE_KEY, JSON.stringify(payload));
      } catch {
        // Ignore storage quota warnings gracefully
      }
      return next;
    });
  }, [workspace, currentUser]);

  // Mirror signed-in user workspace & projects into IndexedDB for real offline field access
  useEffect(() => {
    if (!currentUser || cloudHydratedUid !== currentUser.uid) return;
    void saveCachedWorkspaceForUser(currentUser.uid, workspace);
  }, [workspace, currentUser, cloudHydratedUid]);

  useEffect(() => {
    if (!currentUser || cloudHydratedUid !== currentUser.uid || cloudProjects.length === 0) return;
    void saveCachedProjectsForUser(currentUser.uid, cloudProjects);
  }, [cloudProjects, currentUser, cloudHydratedUid]);

  // Multi-obra switching, creation & deletion
  const handleSelectProject = async (nextProjectId: string) => {
    if (nextProjectId === workspace.projectId || switchingProject) return;

    if (!currentUser) {
      const target = guestProjects[nextProjectId];
      if (target) {
        setWorkspace(target);
        setChatMessages([]);
      }
      return;
    }

    setSwitchingProject(true);
    setSyncError(null);
    try {
      if (!navigator.onLine) {
        const cached = await loadCachedWorkspaceForUser(currentUser.uid, nextProjectId);
        if (cached) {
          setWorkspace(normalizeWorkspaceState(cached.workspace));
          setChatMessages([]);
          return;
        }
        setSyncError('Esta obra ainda não foi aberta com internet para ficar disponível offline.');
        return;
      }

      const freshToken = await currentUser.getIdToken();
      setAuthToken(freshToken);
      const [nextWorkspace, nextChat] = await Promise.all([
        fetchCloudWorkspace(freshToken, nextProjectId),
        fetchCloudChatHistory(freshToken, nextProjectId),
      ]);
      setWorkspace(nextWorkspace);
      setChatMessages(nextChat.messages);
    } catch (err) {
      const cached = await loadCachedWorkspaceForUser(currentUser.uid, nextProjectId);
      if (cached) {
        setWorkspace(normalizeWorkspaceState(cached.workspace));
        setChatMessages([]);
      } else {
        setSyncError(
          err instanceof Error ? err.message : 'Não foi possível alternar para a obra selecionada.'
        );
      }
    } finally {
      setSwitchingProject(false);
    }
  };

  const handleCreateProject = async (e: FormEvent) => {
    e.preventDefault();
    if (!newProjectForm.nomeObra.trim() || !newProjectForm.numeroContrato.trim() || projectBusy) {
      return;
    }

    setProjectBusy(true);
    setSyncError(null);
    try {
      if (currentUser) {
        const freshToken = await currentUser.getIdToken();
        setAuthToken(freshToken);
        const created = await createCloudProject(freshToken, {
          nomeObra: newProjectForm.nomeObra.trim(),
          numeroContrato: newProjectForm.numeroContrato.trim(),
          contratante: newProjectForm.contratante.trim() || 'Prefeitura Municipal',
          localizacao: newProjectForm.localizacao.trim() || 'Carapicuíba — SP',
          responsavelTecnico:
            newProjectForm.responsavelTecnico.trim() || workspace.config.responsavelTecnico,
          boletimAtual: newProjectForm.boletimAtual.trim() || 'BM-01 (Mês 01)',
        });
        setCloudProjects((prev) => [...prev, created.project]);
        setWorkspace(created.workspace);
        setChatMessages([]);
      } else {
        const nextId = `proj-${Date.now()}`;
        const today = new Date().toISOString().slice(0, 10);
        const nextEnd = new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10);
        const createdWorkspace: FieldWorkspaceState = {
          projectId: nextId,
          config: {
            ...INITIAL_WORKSPACE_STATE.config,
            nomeObra: newProjectForm.nomeObra.trim(),
            numeroContrato: newProjectForm.numeroContrato.trim(),
            contratante: newProjectForm.contratante.trim() || 'Prefeitura Municipal',
            localizacao: newProjectForm.localizacao.trim() || 'Carapicuíba — SP',
            responsavelTecnico:
              newProjectForm.responsavelTecnico.trim() || workspace.config.responsavelTecnico,
            boletimAtual: newProjectForm.boletimAtual.trim() || 'BM-01 (Mês 01)',
            dataInicio: today,
            dataPrevistaFim: nextEnd,
            latitude: undefined,
            longitude: undefined,
          },
          catalogs: createDefaultCatalogsForNewProject(
            newProjectForm.responsavelTecnico.trim() || workspace.config.responsavelTecnico
          ),
          services: [],
          logs: [],
          rncs: [],
          bulletins: [],
          plannedCurve: generatePlannedCurve(today, nextEnd),
        };
        setGuestProjects((prev) => ({ ...prev, [nextId]: createdWorkspace }));
        setWorkspace(createdWorkspace);
        setChatMessages([]);
      }

      setNewProjectForm({
        nomeObra: '',
        numeroContrato: '',
        contratante: workspace.config.contratante,
        localizacao: workspace.config.localizacao,
        responsavelTecnico: workspace.config.responsavelTecnico,
        boletimAtual: 'BM-01 (Mês 01)',
      });
      setProjectModalOpen(false);
      setConfirmDeleteProject(false);
    } catch (err) {
      setSyncError(
        err instanceof Error ? err.message : 'Não foi possível criar a nova obra.'
      );
    } finally {
      setProjectBusy(false);
    }
  };

  const handleDeleteActiveProject = async () => {
    if (projectsList.length <= 1 || projectBusy) return;
    const targetId = workspace.projectId;
    const fallbackProject = projectsList.find((p) => p.id !== targetId);
    if (!fallbackProject) return;

    setProjectBusy(true);
    setSyncError(null);
    try {
      if (currentUser) {
        const freshToken = await currentUser.getIdToken();
        setAuthToken(freshToken);
        await deleteCloudProject(freshToken, targetId);
        const [nextWorkspace, nextChat] = await Promise.all([
          fetchCloudWorkspace(freshToken, fallbackProject.id),
          fetchCloudChatHistory(freshToken, fallbackProject.id),
        ]);
        setCloudProjects((prev) => prev.filter((p) => p.id !== targetId));
        setWorkspace(nextWorkspace);
        setChatMessages(nextChat.messages);
      } else {
        const nextMap = { ...guestProjects };
        delete nextMap[targetId];
        const nextWs = nextMap[fallbackProject.id] ?? Object.values(nextMap)[0];
        setGuestProjects(nextMap);
        setWorkspace(nextWs);
        setChatMessages([]);
        try {
          localStorage.setItem(
            MULTI_STORAGE_KEY,
            JSON.stringify({ activeProjectId: nextWs.projectId, projects: nextMap })
          );
        } catch {
          // Ignore storage quota warning
        }
      }
      setConfirmDeleteProject(false);
      setProjectModalOpen(false);
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Falha ao excluir a obra.');
    } finally {
      setProjectBusy(false);
    }
  };

  const handleSignIn = async (): Promise<boolean> => {
    if (authBusy) return false;
    setAuthBusy(true);
    setSyncError(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      if (!message.includes('popup-closed-by-user') && !message.includes('cancelled-popup-request')) {
        setSyncError('Não foi possível concluir o login com Google.');
      }
      return false;
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    if (authBusy) return;
    setAuthBusy(true);
    try {
      await signOut(auth);
      setChatMessages([]);
      setSyncError(null);
      const guest = loadGuestStore();
      setGuestProjects(guest.projects);
      setWorkspace(guest.projects[guest.activeProjectId] ?? INITIAL_WORKSPACE_STATE);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGeneratePdf = async () => {
    if (isGeneratingPdf) return;
    setIsGeneratingPdf(true);
    setPdfFeedback(null);
    try {
      const filename = await generateTechnicalPdfReport(workspace, reportOptions);
      setPdfFeedback(`PDF baixado: ${filename}`);
      setTimeout(() => setPdfFeedback(null), 5000);
    } catch {
      setPdfFeedback('Falha ao gerar o arquivo PDF. Tente novamente.');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  const metrics = computeGlobalMetrics(workspace);
  const activeNav = NAV_ITEMS.find((item) => item.id === activeSection) ?? NAV_ITEMS[0];

  // Daily Logs CRUD
  const handleAddLog = (entry: Omit<DailyLogEntry, 'id'>) => {
    const newEntry: DailyLogEntry = {
      ...entry,
      id: `log-${Date.now()}`,
    };
    const pid = workspace.projectId;
    setWorkspace((prev) => ({ ...prev, logs: [newEntry, ...prev.logs] }));
    void persistIfSignedIn((token) => saveCloudLog(token, pid, newEntry), {
      projectId: pid,
      kind: 'save_log',
      payload: newEntry,
    });
  };

  const handleUpdateLog = (updated: DailyLogEntry) => {
    const existing = workspace.logs.find((l) => l.id === updated.id);
    if (existing?.boletimFechadoId) {
      setSyncError(
        `O apontamento pertence ao boletim fechado ${existing.boletimFechadoCodigo || ''} e não pode ser alterado.`
      );
      return;
    }
    const pid = workspace.projectId;
    setWorkspace((prev) => ({
      ...prev,
      logs: prev.logs.map((l) => (l.id === updated.id ? updated : l)),
    }));
    void persistIfSignedIn((token) => saveCloudLog(token, pid, updated), {
      projectId: pid,
      kind: 'save_log',
      payload: updated,
    });
  };

  const handleDeleteLog = (id: string) => {
    const existing = workspace.logs.find((l) => l.id === id);
    if (existing?.boletimFechadoId) {
      setSyncError(
        `O apontamento pertence ao boletim fechado ${existing.boletimFechadoCodigo || ''} e não pode ser excluído.`
      );
      return;
    }
    const pid = workspace.projectId;
    setWorkspace((prev) => ({
      ...prev,
      logs: prev.logs.filter((l) => l.id !== id),
    }));
    void persistIfSignedIn((token) => removeCloudLog(token, pid, id), {
      projectId: pid,
      kind: 'delete_log',
      payload: { id },
    });
  };

  const handleToggleLogStatus = (id: string) => {
    const target = workspace.logs.find((l) => l.id === id);
    if (!target || target.boletimFechadoId) return;
    const pid = workspace.projectId;
    const updated: DailyLogEntry = {
      ...target,
      statusConferencia: target.statusConferencia === 'Conferido' ? 'Pendente' : 'Conferido',
    };
    setWorkspace((prev) => ({
      ...prev,
      logs: prev.logs.map((l) => (l.id === id ? updated : l)),
    }));
    void persistIfSignedIn((token) => saveCloudLog(token, pid, updated), {
      projectId: pid,
      kind: 'save_log',
      payload: updated,
    });
  };

  // Services CRUD
  const handleAddService = (item: Omit<ServiceItem, 'id'>): ServiceItem => {
    const newItem: ServiceItem = {
      ...item,
      id: `srv-${Date.now()}`,
    };
    const pid = workspace.projectId;
    setWorkspace((prev) => ({ ...prev, services: [...prev.services, newItem] }));
    void persistIfSignedIn((token) => saveCloudService(token, pid, newItem), {
      projectId: pid,
      kind: 'save_service',
      payload: newItem,
    });
    return newItem;
  };

  const handleBatchImportServices = (items: Array<Omit<ServiceItem, 'id'>>) => {
    if (items.length === 0) return;
    const baseTs = Date.now();
    const created: ServiceItem[] = items.map((item, idx) => ({
      ...item,
      id: `srv-${baseTs}-${idx}`,
    }));
    const pid = workspace.projectId;
    setWorkspace((prev) => ({ ...prev, services: [...prev.services, ...created] }));
    void persistIfSignedIn((token) => saveCloudServicesBatch(token, pid, created), {
      projectId: pid,
      kind: 'batch_services',
      payload: created,
    });
  };

  const handleUpdateService = (updated: ServiceItem) => {
    const pid = workspace.projectId;
    setWorkspace((prev) => ({
      ...prev,
      services: prev.services.map((s) => (s.id === updated.id ? updated : s)),
    }));
    void persistIfSignedIn((token) => saveCloudService(token, pid, updated), {
      projectId: pid,
      kind: 'save_service',
      payload: updated,
    });
  };

  const handleDeleteService = (id: string) => {
    const linkedCount = workspace.logs.filter((l) => l.servicoId === id).length;
    if (linkedCount > 0) {
      setSyncError(
        `Não é possível excluir este serviço: existem ${linkedCount} apontamento(s) vinculado(s) no Diário de Obra.`
      );
      return;
    }
    const pid = workspace.projectId;
    setWorkspace((prev) => ({
      ...prev,
      services: prev.services.filter((s) => s.id !== id),
    }));
    void persistIfSignedIn((token) => removeCloudService(token, pid, id), {
      projectId: pid,
      kind: 'delete_service',
      payload: { id },
    });
  };

  // Close Measurement Bulletin (BM-01, BM-02, BM-03...)
  const handleCloseBulletin = (bulletin: MeasurementBulletin, proximoBoletim: string) => {
    const pid = workspace.projectId;
    setWorkspace((prev) => ({
      ...prev,
      config: { ...prev.config, boletimAtual: proximoBoletim },
      bulletins: [bulletin, ...prev.bulletins],
      logs: prev.logs.map((log) =>
        log.boletimFechadoId
          ? log
          : {
              ...log,
              boletimFechadoId: bulletin.id,
              boletimFechadoCodigo: bulletin.codigo,
            }
      ),
    }));

    setCloudProjects((prev) =>
      prev.map((p) => (p.id === pid ? { ...p, boletimAtual: proximoBoletim } : p))
    );

    void persistIfSignedIn(
      async (token) => {
        const res = await closeCloudBulletin(token, pid, bulletin, proximoBoletim);
        if (res.bulletin) {
          const authoritative = res.bulletin;
          setWorkspace((prev) =>
            prev.projectId === pid
              ? {
                  ...prev,
                  bulletins: prev.bulletins.map((b) =>
                    b.id === authoritative.id ? authoritative : b
                  ),
                }
              : prev
          );
        }
      },
      {
        projectId: pid,
        kind: 'close_bulletin',
        payload: { bulletin, proximoBoletim },
      }
    );
  };

  // RNC CRUD
  const handleAddRnc = (record: Omit<RncRecord, 'id' | 'codigo'>) => {
    const codigo = generateNextRncCode(workspace.rncs);
    const newRecord: RncRecord = {
      ...record,
      id: `rnc-${Date.now()}`,
      codigo,
    };
    const pid = workspace.projectId;
    setWorkspace((prev) => ({ ...prev, rncs: [newRecord, ...prev.rncs] }));
    void persistIfSignedIn((token) => saveCloudRnc(token, pid, newRecord), {
      projectId: pid,
      kind: 'save_rnc',
      payload: newRecord,
    });
  };

  const handleUpdateRnc = (updated: RncRecord) => {
    const pid = workspace.projectId;
    setWorkspace((prev) => ({
      ...prev,
      rncs: prev.rncs.map((r) => (r.id === updated.id ? updated : r)),
    }));
    void persistIfSignedIn((token) => saveCloudRnc(token, pid, updated), {
      projectId: pid,
      kind: 'save_rnc',
      payload: updated,
    });
  };

  const handleDeleteRnc = (id: string) => {
    const pid = workspace.projectId;
    setWorkspace((prev) => ({
      ...prev,
      rncs: prev.rncs.filter((r) => r.id !== id),
    }));
    void persistIfSignedIn((token) => removeCloudRnc(token, pid, id), {
      projectId: pid,
      kind: 'delete_rnc',
      payload: { id },
    });
  };

  const handleChangeRncStatus = (id: string, status: RncStatus) => {
    const target = workspace.rncs.find((r) => r.id === id);
    if (!target) return;
    const pid = workspace.projectId;
    const today = new Date().toISOString().slice(0, 10);
    const updated: RncRecord = {
      ...target,
      status,
      dataEncerramento: status === 'Encerrada' ? today : undefined,
    };
    setWorkspace((prev) => ({
      ...prev,
      rncs: prev.rncs.map((r) => (r.id === id ? updated : r)),
    }));
    void persistIfSignedIn((token) => saveCloudRnc(token, pid, updated), {
      projectId: pid,
      kind: 'save_rnc',
      payload: updated,
    });
  };

  // Config & Backup
  const handleUpdateConfig = (config: ProjectConfig) => {
    const pid = workspace.projectId;
    setWorkspace((prev) => ({ ...prev, config }));
    setCloudProjects((prev) =>
      prev.map((p) =>
        p.id === pid
          ? {
              ...p,
              nomeObra: config.nomeObra,
              numeroContrato: config.numeroContrato,
              contratante: config.contratante,
              localizacao: config.localizacao,
              boletimAtual: config.boletimAtual,
            }
          : p
      )
    );
    void persistIfSignedIn((token) => saveCloudConfig(token, pid, config), {
      projectId: pid,
      kind: 'save_config',
      payload: config,
    });
  };

  const handleUpdateCatalogs = (catalogs: ProjectCatalogs, renames?: CatalogRenameBatch) => {
    const pid = workspace.projectId;
    setWorkspace((prev) => {
      let nextServices = prev.services;
      let nextLogs = prev.logs;
      let nextRncs = prev.rncs;

      if (renames?.nucleo && renames.nucleo.from !== renames.nucleo.to) {
        const { from, to } = renames.nucleo;
        nextServices = nextServices.map((s) => (s.nucleo === from ? { ...s, nucleo: to } : s));
        nextLogs = nextLogs.map((l) => (l.nucleo === from ? { ...l, nucleo: to } : l));
        nextRncs = nextRncs.map((r) => (r.nucleo === from ? { ...r, nucleo: to } : r));
      }

      if (renames?.equipe && renames.equipe.from !== renames.equipe.to) {
        const { from, to } = renames.equipe;
        nextLogs = nextLogs.map((l) => (l.equipe === from ? { ...l, equipe: to } : l));
        nextRncs = nextRncs.map((r) =>
          r.equipeResponsavel === from ? { ...r, equipeResponsavel: to } : r
        );
      }

      return {
        ...prev,
        catalogs,
        services: nextServices,
        logs: nextLogs,
        rncs: nextRncs,
      };
    });

    void persistIfSignedIn((token) => saveCloudCatalogs(token, pid, catalogs, renames), {
      projectId: pid,
      kind: 'save_catalogs',
      payload: renames ? { catalogs, renames } : catalogs,
    });
  };

  const handleUpdatePlannedCurve = (curve: PlannedCurvePoint[]) => {
    const pid = workspace.projectId;
    setWorkspace((prev) => ({ ...prev, plannedCurve: curve }));
    void persistIfSignedIn((token) => saveCloudPlannedCurve(token, pid, curve), {
      projectId: pid,
      kind: 'save_curve',
      payload: curve,
    });
  };

  const handleInspectRncs = (filter: {
    status?: RncStatus | 'Vencidas';
    severity?: RncSeverity;
  }) => {
    setRncPresetFilter((prev) => ({
      status: filter.status ?? 'Todas',
      severity: filter.severity ?? 'Todas',
      nonce: prev.nonce + 1,
    }));
    setActiveSection('rnc');
    setMobileMenuOpen(false);
  };

  const handleImportWorkspace = (nextState: FieldWorkspaceState) => {
    const normalized = normalizeWorkspaceState({
      ...nextState,
      projectId: workspace.projectId,
    });
    setWorkspace(normalized);
    void persistIfSignedIn((token) => replaceCloudWorkspace(token, normalized.projectId, normalized));
  };

  const handleResetDemoData = () => {
    const resetState: FieldWorkspaceState = {
      ...INITIAL_WORKSPACE_STATE,
      projectId: workspace.projectId,
    };
    setWorkspace(resetState);
    void persistIfSignedIn((token) => replaceCloudWorkspace(token, resetState.projectId, resetState));
  };

  // Chat history handlers
  const handleAppendChatTurn = (userMsg: ChatMessageItem, modelMsg: ChatMessageItem) => {
    setChatMessages((prev) => [...prev, userMsg, modelMsg]);
  };

  const handleClearChatHistory = () => {
    const pid = workspace.projectId;
    setChatMessages([]);
    void persistIfSignedIn((token) => clearCloudChatHistory(token, pid));
  };

  const openQuickLogModal = () => {
    setActiveSection('diario');
    setDailyModalOpen(true);
  };

  const openQuickRncModal = () => {
    setActiveSection('rnc');
    setRncModalOpen(true);
  };

  const navigateTo = (section: AppSection) => {
    setActiveSection(section);
    setMobileMenuOpen(false);
  };

  const handleToggleAlwaysShowWelcome = (value: boolean) => {
    setAlwaysShowWelcome(value);
    try {
      if (value) {
        localStorage.setItem(WELCOME_ALWAYS_KEY, '1');
      } else {
        localStorage.removeItem(WELCOME_ALWAYS_KEY);
      }
    } catch {
      // Ignore storage warnings
    }
  };

  const handleEnterFromWelcome = (section: AppSection = 'dashboard') => {
    try {
      localStorage.setItem(WELCOME_SEEN_KEY, '1');
    } catch {
      // Ignore storage warnings
    }
    setActiveSection(section);
    setShowWelcome(false);
    window.scrollTo({ top: 0 });
  };

  const handleStartNewProjectFromWelcome = () => {
    try {
      localStorage.setItem(WELCOME_SEEN_KEY, '1');
    } catch {
      // Ignore storage warnings
    }
    setShowWelcome(false);
    setActiveSection('dashboard');
    setConfirmDeleteProject(false);
    setProjectModalOpen(true);
    window.scrollTo({ top: 0 });
  };

  const handleOpenWelcomeScreen = () => {
    setMobileMenuOpen(false);
    setShowWelcome(true);
    window.scrollTo({ top: 0 });
  };

  const renderProjectSwitcher = () => (
    <div className="px-3 py-3 border-b border-slate-200 bg-slate-50/70 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
          <Building2 className="w-3.5 h-3.5 text-slate-400" />
          Obra / Contrato
        </span>
        <button
          type="button"
          onClick={() => {
            setConfirmDeleteProject(false);
            setProjectModalOpen(true);
            setMobileMenuOpen(false);
          }}
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F4C81] hover:underline whitespace-nowrap shrink-0"
        >
          <Plus className="w-3 h-3" />
          Nova obra
        </button>
      </div>
      <select
        aria-label="Selecionar obra ativa"
        disabled={switchingProject}
        value={workspace.projectId}
        onChange={(e) => void handleSelectProject(e.target.value)}
        className="w-full px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-[#0F4C81] disabled:opacity-60"
      >
        {projectsList.map((proj) => (
          <option key={proj.id} value={proj.id}>
            {proj.numeroContrato} — {proj.nomeObra}
          </option>
        ))}
      </select>
    </div>
  );

  const renderAccountBlock = () => (
    <div className="pt-2.5 border-t border-slate-100 space-y-2">
      <button
        type="button"
        onClick={handleOpenWelcomeScreen}
        className="w-full inline-flex items-center justify-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap"
      >
        <Compass className="w-3.5 h-3.5 text-[#0F4C81]" />
        Apresentação do sistema
      </button>
      <PWAInstallButton />
      {currentUser ? (
        <div className="flex items-center justify-between gap-2 pt-1">
          <div className="min-w-0">
            <p className="font-medium text-slate-800 truncate">
              {currentUser.displayName || 'Conta Google'}
            </p>
            <p className="text-[11px] text-slate-500 truncate">{currentUser.email}</p>
          </div>
          <button
            type="button"
            disabled={authBusy}
            onClick={handleSignOut}
            title="Sair da conta"
            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sair
          </button>
        </div>
      ) : (
        <button
          type="button"
          disabled={authBusy}
          onClick={() => void handleSignIn()}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-800 bg-slate-50 border border-slate-300 rounded-md hover:bg-slate-100 disabled:opacity-60 transition-colors whitespace-nowrap"
        >
          {authBusy ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <LogIn className="w-3.5 h-3.5 text-[#0F4C81]" />
          )}
          Entrar com Google
        </button>
      )}
    </div>
  );

  const isFullBleedSection = activeSection === 'mapa';

  if (showWelcome) {
    return (
      <WelcomeView
        workspace={workspace}
        projectsCount={projectsList.length}
        currentUser={currentUser}
        authBusy={authBusy}
        alwaysShowOnStart={alwaysShowWelcome}
        onToggleAlwaysShow={handleToggleAlwaysShowWelcome}
        onEnterApp={handleEnterFromWelcome}
        onStartNewProject={handleStartNewProjectFromWelcome}
        onSignIn={handleSignIn}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Sidebar (256px) */}
      <aside className="no-print hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 z-30">
        <div className="h-16 px-6 flex items-center justify-between border-b border-slate-200">
          <button
            type="button"
            onClick={() => navigateTo('dashboard')}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            ObraCampo
          </button>
          {switchingProject && <Loader2 className="w-4 h-4 text-[#0F4C81] animate-spin" />}
        </div>

        {renderProjectSwitcher()}

        <nav aria-label="Navegação principal" className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateTo(item.id)}
                className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-[#0F4C81]/8 text-[#0F4C81]'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="inline-flex items-center gap-3 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? 'text-[#0F4C81]' : 'text-slate-400'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'rnc' && metrics.rncsAbertas > 0 && (
                  <span className="text-xs font-mono tabular-nums font-semibold text-red-700">
                    {metrics.rncsAbertas}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Quiet Contract & Account Footer in Sidebar */}
        <div className="p-4 border-t border-slate-200 space-y-2.5 text-xs">
          <div className="space-y-0.5">
            <p className="font-semibold text-slate-900 truncate">
              {workspace.config.responsavelTecnico}
            </p>
            <p className="text-slate-500 truncate">{workspace.config.boletimAtual}</p>
          </div>
          <div className="pt-2 border-t border-slate-100 space-y-1">
            <div className="flex items-center justify-between text-slate-500">
              <span>Avanço global</span>
              <span className="font-mono tabular-nums font-semibold text-slate-900">
                {formatNumberBR(metrics.avancoFisicoGlobal, 1)}%
              </span>
            </div>
            <div className="w-full h-1.5 bg-slate-100 rounded-sm overflow-hidden">
              <div
                className="h-full bg-[#0F4C81] transition-all duration-300"
                style={{ width: `${Math.min(100, metrics.avancoFisicoGlobal)}%` }}
              />
            </div>
          </div>
          {renderAccountBlock()}
        </div>
      </aside>

      {/* Mobile Drawer Navigation */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] bg-white h-full border-r border-slate-200 flex flex-col z-10">
            <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200">
              <span
                className="text-base font-bold tracking-tight text-slate-900"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                ObraCampo
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Fechar menu"
                className="p-2 text-slate-500 hover:text-slate-900 rounded-md"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderProjectSwitcher()}
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateTo(item.id)}
                    className={`w-full flex items-center justify-between px-3 py-3 text-sm font-medium rounded-md transition-colors ${
                      isActive
                        ? 'bg-[#0F4C81]/8 text-[#0F4C81]'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className="inline-flex items-center gap-3">
                      <Icon className="w-4 h-4" />
                      {item.label}
                    </span>
                    {item.id === 'rnc' && metrics.rncsAbertas > 0 && (
                      <span className="text-xs font-mono tabular-nums font-semibold text-red-700">
                        {metrics.rncsAbertas}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200 text-xs text-slate-600 space-y-2.5">
              <div>
                <p className="font-semibold text-slate-900">
                  {workspace.config.responsavelTecnico}
                </p>
                <p className="truncate">{workspace.config.boletimAtual}</p>
              </div>
              {renderAccountBlock()}
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Google Maps Platform Case A Demo Key Quota Exceeded Banner */}
        {mapsQuotaExceeded && (
          <div
            role="alert"
            className="no-print sticky top-0 z-50 bg-amber-50 border-b border-amber-300 px-4 lg:px-8 py-2.5 flex items-center justify-between gap-3 text-xs text-amber-950"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              <span>
                A chave gratuita do Google Maps atingiu o limite diário de solicitações. Para continuar sem interrupções, configure sua própria chave no Google Cloud.{' '}
                <a
                  href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold underline text-amber-900 hover:text-amber-700"
                >
                  Saiba como corrigir
                </a>
              </span>
            </div>
            <button
              type="button"
              onClick={() => setMapsQuotaExceeded(false)}
              aria-label="Fechar aviso de cota"
              className="p-1 text-amber-800 hover:bg-amber-100 rounded shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Clean Contextual Top Bar */}
        <header className="no-print sticky top-0 z-20 h-14 lg:h-16 bg-white border-b border-slate-200 px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir navegação"
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-md hover:bg-slate-100"
            >
              <Menu className="w-5 h-5" />
            </button>
            <nav aria-label="Localização atual" className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-500 font-mono text-xs truncate max-w-[200px]">
                {workspace.config.numeroContrato}
              </span>
              <span className="hidden sm:inline text-slate-300" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-slate-900 truncate">
                {activeNav.breadcrumb}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {activeSection === 'rnc' ? (
              <button
                type="button"
                onClick={() => setRncModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65] transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                Registrar RNC
              </button>
            ) : activeSection === 'relatorio' ? (
              <button
                type="button"
                disabled={isGeneratingPdf}
                onClick={handleGeneratePdf}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
              >
                {isGeneratingPdf ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                {isGeneratingPdf ? 'Gerando PDF...' : 'Baixar PDF'}
              </button>
            ) : (
              <button
                type="button"
                onClick={openQuickLogModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65] transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                Novo Apontamento
              </button>
            )}
          </div>
        </header>

        {/* Offline / Pending Sync Bar — rendered ONLY when offline or mutations are queued */}
        {(!isOnline || (currentUser && pendingQueueCount > 0)) && (
          <div className="no-print bg-amber-50 border-b border-amber-200 px-4 lg:px-8 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
            <div className="inline-flex items-center gap-2">
              <WifiOff className="w-3.5 h-3.5 text-amber-700 shrink-0" />
              {!isOnline ? (
                <span>
                  Modo offline ativo — apontamentos e RNCs ficam salvos no dispositivo
                  {pendingQueueCount > 0
                    ? ` (${pendingQueueCount} pendente${pendingQueueCount > 1 ? 's' : ''} de envio)`
                    : ''}.
                </span>
              ) : (
                <span>
                  {pendingQueueCount} alteração{pendingQueueCount > 1 ? 'ões' : ''} feita{pendingQueueCount > 1 ? 's' : ''} em modo offline aguardando sincronização.
                </span>
              )}
            </div>
            {isOnline && currentUser && pendingQueueCount > 0 && (
              <button
                type="button"
                disabled={isFlushingQueue}
                onClick={() => void handleManualFlushQueue()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-amber-950 bg-amber-200/70 hover:bg-amber-200 rounded transition-colors whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isFlushingQueue ? 'animate-spin' : ''}`} />
                {isFlushingQueue ? 'Sincronizando...' : 'Sincronizar agora'}
              </button>
            )}
          </div>
        )}

        {/* Non-intrusive sync error banner only when an error actually occurs */}
        {syncError && (
          <div className="no-print bg-red-50 border-b border-red-200 px-4 lg:px-8 py-2 flex items-center justify-between gap-3 text-xs text-red-700">
            <span>{syncError}</span>
            <button
              type="button"
              onClick={() => setSyncError(null)}
              className="font-medium underline shrink-0"
            >
              Fechar
            </button>
          </div>
        )}

        {/* Viewport Workspace */}
        <main
          className={
            isFullBleedSection
              ? 'flex-1 w-full min-w-0 p-0'
              : 'flex-1 w-full max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8'
          }
        >
          {activeSection === 'dashboard' && (
            <DashboardView
              state={workspace}
              onNavigate={navigateTo}
              onInspectRncs={handleInspectRncs}
              onUpdatePlannedCurve={handleUpdatePlannedCurve}
              onOpenNewLog={openQuickLogModal}
              onOpenNewRnc={openQuickRncModal}
            />
          )}

          {activeSection === 'diario' && (
            <DailyLogView
              logs={workspace.logs}
              services={workspace.services}
              catalogs={workspace.catalogs}
              onAddLog={handleAddLog}
              onUpdateLog={handleUpdateLog}
              onDeleteLog={handleDeleteLog}
              onToggleStatus={handleToggleLogStatus}
              onAddService={handleAddService}
              onNavigate={navigateTo}
              isModalOpen={dailyModalOpen}
              onOpenModal={() => setDailyModalOpen(true)}
              onCloseModal={() => setDailyModalOpen(false)}
            />
          )}

          {activeSection === 'medicao' && (
            <MeasurementView
              boletimAtual={workspace.config.boletimAtual}
              services={workspace.services}
              logs={workspace.logs}
              bulletins={workspace.bulletins}
              catalogs={workspace.catalogs}
              onAddService={handleAddService}
              onBatchImportServices={handleBatchImportServices}
              onUpdateService={handleUpdateService}
              onDeleteService={handleDeleteService}
              onCloseBulletin={handleCloseBulletin}
            />
          )}

          {activeSection === 'rnc' && (
            <RncView
              rncs={workspace.rncs}
              catalogs={workspace.catalogs}
              authToken={authToken}
              initialStatusFilter={rncPresetFilter.status}
              initialSeverityFilter={rncPresetFilter.severity}
              filterNonce={rncPresetFilter.nonce}
              onAddRnc={handleAddRnc}
              onUpdateRnc={handleUpdateRnc}
              onDeleteRnc={handleDeleteRnc}
              onChangeStatus={handleChangeRncStatus}
              isModalOpen={rncModalOpen}
              onOpenModal={() => setRncModalOpen(true)}
              onCloseModal={() => setRncModalOpen(false)}
            />
          )}

          {activeSection === 'mapa' && (
            <FieldMapView
              state={workspace}
              onUpdateRnc={handleUpdateRnc}
              onUpdateConfig={handleUpdateConfig}
              onNavigate={navigateTo}
            />
          )}

          {activeSection === 'assistente' && (
            <AssistantView
              workspace={workspace}
              messages={chatMessages}
              onAppendTurn={handleAppendChatTurn}
              onClearHistory={handleClearChatHistory}
              authToken={authToken}
              isSignedIn={Boolean(currentUser)}
            />
          )}

          {activeSection === 'cadastros' && (
            <CatalogsView
              state={workspace}
              onUpdateCatalogs={handleUpdateCatalogs}
            />
          )}

          {activeSection === 'relatorio' && (
            <ReportView
              state={workspace}
              projects={projectsList}
              switchingProject={switchingProject}
              onSelectProject={(id) => void handleSelectProject(id)}
              reportOptions={reportOptions}
              onChangeReportOptions={setReportOptions}
              isGeneratingPdf={isGeneratingPdf}
              pdfFeedback={pdfFeedback}
              onGeneratePdf={handleGeneratePdf}
              onUpdateConfig={handleUpdateConfig}
              onImportWorkspace={handleImportWorkspace}
              onResetDemoData={handleResetDemoData}
            />
          )}
        </main>
      </div>

      {/* Modal: Nova Obra / Gerenciar Contrato */}
      {projectModalOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-project-modal-title"
          onClick={() => setProjectModalOpen(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-lg max-w-lg w-full p-6 space-y-5 shadow-xl max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="new-project-modal-title" className="text-lg font-semibold text-slate-900">
                  Cadastrar Nova Obra / Contrato
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Cada contrato mantém planilha, diário, boletins, RNCs e mapa independentes.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProjectModalOpen(false)}
                aria-label="Fechar modal"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateProject} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nome da Obra *
                </label>
                <input
                  type="text"
                  required
                  value={newProjectForm.nomeObra}
                  onChange={(e) =>
                    setNewProjectForm((prev) => ({ ...prev, nomeObra: e.target.value }))
                  }
                  placeholder="Ex.: Pavimentação e Drenagem — Jardim Ana Estela"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#0F4C81]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nº do Contrato *
                  </label>
                  <input
                    type="text"
                    required
                    value={newProjectForm.numeroContrato}
                    onChange={(e) =>
                      setNewProjectForm((prev) => ({ ...prev, numeroContrato: e.target.value }))
                    }
                    placeholder="Ex.: CT-2025/089-PMC"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#0F4C81]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Boletim Inicial
                  </label>
                  <input
                    type="text"
                    value={newProjectForm.boletimAtual}
                    onChange={(e) =>
                      setNewProjectForm((prev) => ({ ...prev, boletimAtual: e.target.value }))
                    }
                    placeholder="BM-01 (Mês 01)"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#0F4C81]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Contratante / Órgão
                  </label>
                  <input
                    type="text"
                    value={newProjectForm.contratante}
                    onChange={(e) =>
                      setNewProjectForm((prev) => ({ ...prev, contratante: e.target.value }))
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
                    value={newProjectForm.localizacao}
                    onChange={(e) =>
                      setNewProjectForm((prev) => ({ ...prev, localizacao: e.target.value }))
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#0F4C81]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Responsável Técnico / Fiscal
                </label>
                <input
                  type="text"
                  value={newProjectForm.responsavelTecnico}
                  onChange={(e) =>
                    setNewProjectForm((prev) => ({
                      ...prev,
                      responsavelTecnico: e.target.value,
                    }))
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:border-[#0F4C81]"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setProjectModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={projectBusy}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65] disabled:opacity-60"
                >
                  {projectBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Criar e abrir obra
                </button>
              </div>
            </form>

            {projectsList.length > 1 && (
              <div className="pt-4 border-t border-slate-200 space-y-2">
                <p className="text-xs font-semibold text-slate-700">
                  Obra ativa: {workspace.config.numeroContrato} — {workspace.config.nomeObra}
                </p>
                {!confirmDeleteProject ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteProject(true)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 hover:underline"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Excluir esta obra ativa
                  </button>
                ) : (
                  <div className="p-3 bg-red-50 border border-red-200 rounded-md space-y-2">
                    <p className="text-xs text-red-800">
                      Esta ação remove todos os apontamentos, serviços, RNCs e boletins desta obra permanentemente.
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={projectBusy}
                        onClick={() => void handleDeleteActiveProject()}
                        className="px-3 py-1.5 text-xs font-medium text-white bg-red-700 rounded hover:bg-red-800 disabled:opacity-60"
                      >
                        Confirmar exclusão
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteProject(false)}
                        className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50"
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
