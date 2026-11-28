export type AppSection =
  | 'dashboard'
  | 'mapa'
  | 'diario'
  | 'medicao'
  | 'rnc'
  | 'assistente'
  | 'cadastros'
  | 'relatorio';

export type ChatModelId = 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite';

export interface ChatMessageItem {
  id: string;
  role: 'user' | 'model';
  content: string;
  modelUsed: string;
  createdAt: string;
}

export type WeatherCondition = 'Ensolarado' | 'Nublado' | 'Chuva Leve' | 'Chuva Forte';

export type VerificationStatus = 'Conferido' | 'Pendente';

export type RncSeverity = 'Baixa' | 'Média' | 'Alta' | 'Crítica';

export type RncStatus = 'Aberta' | 'Em Tratativa' | 'Encerrada';

export type RncCategory =
  | 'Execução de Obra'
  | 'Materiais e Especificação'
  | 'Segurança do Trabalho'
  | 'Combate a Incêndio e Regularização'
  | 'Meio Ambiente e Sinalização';

export interface ProjectConfig {
  nomeObra: string;
  numeroContrato: string;
  contratante: string;
  localizacao: string;
  responsavelTecnico: string;
  cargoResponsavel: string;
  registroConselho: string;
  boletimAtual: string;
  dataInicio: string;
  dataPrevistaFim: string;
  latitude?: number;
  longitude?: number;
}

export interface ProjectSummary {
  id: string;
  nomeObra: string;
  numeroContrato: string;
  contratante: string;
  localizacao: string;
  boletimAtual: string;
}

export interface ServiceItem {
  id: string;
  codigo: string;
  nucleo: string;
  descricao: string;
  unidade: string;
  qtdContratada: number;
  precoUnitario: number;
  categoria: string;
}

export interface DailyLogEntry {
  id: string;
  data: string; // YYYY-MM-DD
  nucleo: string;
  equipe: string;
  servicoId: string;
  quantidadeExecutada: number;
  efetivo: number;
  clima: WeatherCondition;
  observacoes: string;
  statusConferencia: VerificationStatus;
  boletimFechadoId?: string;
  boletimFechadoCodigo?: string;
  fotoUrl?: string;
  fotoLegenda?: string;
  latitude?: number;
  longitude?: number;
}

export interface RncRecord {
  id: string;
  codigo: string;
  dataRegistro: string; // YYYY-MM-DD
  nucleo: string;
  localExato: string;
  equipeResponsavel: string;
  categoria: RncCategory;
  normaReferencia: string;
  severidade: RncSeverity;
  status: RncStatus;
  descricao: string;
  acaoCorretiva: string;
  responsavelAcao: string;
  prazo: string; // YYYY-MM-DD
  dataEncerramento?: string;
  fotoUrl?: string;
  fotoLegenda?: string;
  fotoCorrecaoUrl?: string;
  fotoCorrecaoLegenda?: string;
  latitude?: number;
  longitude?: number;
}

export interface RncPhotoAnalysisResult {
  categoria: RncCategory;
  normaReferencia: string;
  severidade: RncSeverity;
  descricao: string;
  acaoCorretiva: string;
  fotoLegenda: string;
}

export interface MeasurementBulletinItemSnapshot {
  servicoId: string;
  codigo: string;
  descricao: string;
  unidade: string;
  nucleo?: string;
  qtdContratada?: number;
  precoUnitario?: number;
  qtdAnterior: number;
  qtdPeriodo: number;
  qtdAcumulada: number;
  valorPeriodo: number;
  valorAcumulado: number;
}

export interface MeasurementBulletin {
  id: string;
  codigo: string;
  periodoLabel: string;
  dataFechamento: string; // YYYY-MM-DD
  observacoes: string;
  valorAnterior: number;
  valorPeriodo: number;
  valorAcumulado: number;
  itensSnapshot: MeasurementBulletinItemSnapshot[];
}

export interface PlannedCurvePoint {
  semana: string;
  dataLimite: string; // YYYY-MM-DD
  previstoPct: number;
}

export interface NucleoCatalogItem {
  id: string;
  nome: string;
  endereco?: string;
  responsavel?: string;
}

export interface EquipeCatalogItem {
  id: string;
  nome: string;
  encarregado?: string;
  especialidade?: string;
  contato?: string;
}

export interface ProjectCatalogs {
  nucleos: NucleoCatalogItem[];
  equipes: EquipeCatalogItem[];
  normas: string[];
  categorias: string[];
  unidades: string[];
}

export interface CatalogRenameBatch {
  nucleo?: { from: string; to: string };
  equipe?: { from: string; to: string };
}

export interface FieldWorkspaceState {
  projectId: string;
  config: ProjectConfig;
  catalogs: ProjectCatalogs;
  services: ServiceItem[];
  logs: DailyLogEntry[];
  rncs: RncRecord[];
  bulletins: MeasurementBulletin[];
  plannedCurve: PlannedCurvePoint[];
}
