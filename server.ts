import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import type { GenerateContentResponse } from '@google/genai';
import { requireAuth } from './src/middleware/auth.ts';
import type { AuthRequest } from './src/middleware/auth.ts';
import { NORMAS_CATALOGO } from './src/data/initialData.ts';
import type { CatalogRenameBatch } from './src/types/field.ts';
import {
  DEFAULT_PROJECT_ID,
  DomainError,
  appendChatMessagesForUser,
  batchUpsertServicesForUser,
  clearChatHistoryForUser,
  closeMeasurementBulletinForUser,
  createProjectForUser,
  deleteDailyLogForUser,
  deleteProjectForUser,
  deleteRncForUser,
  deleteServiceForUser,
  getChatHistoryForUser,
  getOrCreateUser,
  getUserWorkspace,
  listProjectsForUser,
  replaceFullWorkspaceForUser,
  updateProjectCatalogsForUser,
  updateProjectConfigForUser,
  updateProjectPlannedCurveForUser,
  upsertDailyLogForUser,
  upsertRncForUser,
  upsertServiceForUser,
} from './src/db/workspaceRepository.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_CHAT_MODELS = new Set(['gemini-4-hydrogen', 'gemini-3.1-flash-lite']);
const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const VALID_WEATHER = new Set(['Ensolarado', 'Nublado', 'Chuva Leve', 'Chuva Forte']);
const VALID_VERIFICATION = new Set(['Conferido', 'Pendente']);
const VALID_RNC_STATUS = new Set(['Aberta', 'Em Tratativa', 'Encerrada']);
const VALID_RNC_CATEGORIES = new Set([
  'Execução de Obra',
  'Materiais e Especificação',
  'Segurança do Trabalho',
  'Combate a Incêndio e Regularização',
  'Meio Ambiente e Sinalização',
]);
const VALID_RNC_SEVERITIES = new Set(['Baixa', 'Média', 'Alta', 'Crítica']);

function createRateLimiter(options: { windowMs: number; maxRequests: number; message: string }) {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  return (req: AuthRequest, res: express.Response, next: express.NextFunction) => {
    const now = Date.now();
    const key = req.user?.uid || req.ip || 'anonymous';
    const current = buckets.get(key);
    if (!current || current.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      if (buckets.size > 1000) {
        for (const [k, v] of buckets.entries()) {
          if (v.resetAt <= now) buckets.delete(k);
        }
      }
      return next();
    }
    if (current.count >= options.maxRequests) {
      const retrySec = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      return res.status(429).json({ error: options.message });
    }
    current.count += 1;
    return next();
  };
}

function clampString(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.trim().slice(0, maxLen);
}

function handleRouteError(res: express.Response, error: unknown, fallbackMessage: string) {
  if (error instanceof DomainError) {
    return res.status(error.statusCode).json({ error: error.message });
  }
  console.error(fallbackMessage, error);
  return res.status(500).json({ error: fallbackMessage });
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY não configurada no servidor. Verifique Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function resolveProjectId(req: AuthRequest): string {
  const fromQuery = typeof req.query.projectId === 'string' ? req.query.projectId.trim() : '';
  const fromBody =
    req.body && typeof req.body.projectId === 'string' ? req.body.projectId.trim() : '';
  const candidate = fromQuery || fromBody || DEFAULT_PROJECT_ID;
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(candidate)) {
    return DEFAULT_PROJECT_ID;
  }
  return candidate;
}

function buildSystemInstruction(workspaceContext?: string): string {
  const base = [
    'Você é o Engenheiro Consultor Técnico do sistema ObraCampo, atuando como especialista sênior em Fiscalização de Obras, Saneamento Básico, Planejamento (Curva S e Medições), Qualidade (RNC/SGQ), Manutenção Civil e Regularização de Edificações no Brasil.',
    'Domine e cite com precisão quando aplicável: normas ABNT (NBR 9649, NBR 12218, NBR 9050, NBR 15575), Normas Regulamentadoras (NR-10, NR-18, NR-33, NR-35), Instruções Técnicas do Corpo de Bombeiros de São Paulo (IT-20, IT-22, AVCB/CLCB) e boas práticas de boletins de medição e diário de obra.',
    'Regras de resposta:',
    '- Responda sempre em português brasileiro claro, técnico e objetivo.',
    '- Estruture recomendações em tópicos práticos, listas de verificação ou minutas formais prontas para uso em campo/reunião.',
    '- Baseie análises numéricas exclusivamente nos dados reais da obra fornecidos no contexto abaixo; nunca invente medições ou datas inexistentes.',
    '- Se o usuário pedir um texto formal (ex: notificação de RNC, ata de medição, justificativa técnica), entregue pronto para copiar e enviar.',
  ].join('\n');

  if (workspaceContext && workspaceContext.trim().length > 0) {
    return `${base}\n\n--- CONTEXTO ATUAL DA OBRA NO OBRACAMPO ---\n${workspaceContext.slice(0, 6000)}`;
  }
  return base;
}

function isSafeImageUrl(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return true;
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return (
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('/src/assets/') ||
    trimmed.startsWith('/assets/') ||
    trimmed.startsWith('https://')
  );
}

function isValidOptionalCoord(lat: unknown, lng: unknown): boolean {
  if (lat === undefined || lat === null) {
    return lng === undefined || lng === null;
  }
  if (typeof lat !== 'number' || typeof lng !== 'number') return false;
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '10mb' }));

  // --- Multi-Project Routes ---
  app.get('/api/projects', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email || `${uid}@obracampo.local`;
      const name = typeof req.user!.name === 'string' ? req.user!.name : undefined;
      const projectsList = await listProjectsForUser(uid, email, name);
      res.json({ projects: projectsList });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Erro ao listar obras.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/projects', requireAuth, async (req: AuthRequest, res) => {
    try {
      const body = req.body;
      if (
        !body ||
        typeof body.nomeObra !== 'string' ||
        body.nomeObra.trim().length === 0 ||
        typeof body.numeroContrato !== 'string' ||
        body.numeroContrato.trim().length === 0
      ) {
        return res.status(400).json({ error: 'Informe o nome da obra e o número do contrato.' });
      }
      if (!isValidOptionalCoord(body.latitude, body.longitude)) {
        return res.status(400).json({ error: 'Coordenadas geográficas inválidas.' });
      }
      const uid = req.user!.uid;
      const email = req.user!.email || `${uid}@obracampo.local`;
      const name = typeof req.user!.name === 'string' ? req.user!.name : undefined;
      const today = new Date().toISOString().slice(0, 10);
      const endDate = new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10);

      const created = await createProjectForUser(uid, email, name, {
        nomeObra: body.nomeObra.trim(),
        numeroContrato: body.numeroContrato.trim(),
        contratante: typeof body.contratante === 'string' && body.contratante.trim() ? body.contratante.trim() : 'Contratante não informado',
        localizacao: typeof body.localizacao === 'string' && body.localizacao.trim() ? body.localizacao.trim() : 'Brasil',
        responsavelTecnico:
          typeof body.responsavelTecnico === 'string' && body.responsavelTecnico.trim()
            ? body.responsavelTecnico.trim()
            : name || 'Responsável Técnico',
        cargoResponsavel:
          typeof body.cargoResponsavel === 'string' && body.cargoResponsavel.trim()
            ? body.cargoResponsavel.trim()
            : 'Técnico em Edificações · Fiscal de Obras',
        registroConselho:
          typeof body.registroConselho === 'string' && body.registroConselho.trim()
            ? body.registroConselho.trim()
            : 'CFT / CREA',
        boletimAtual:
          typeof body.boletimAtual === 'string' && body.boletimAtual.trim()
            ? body.boletimAtual.trim()
            : 'BM-01',
        dataInicio: typeof body.dataInicio === 'string' && body.dataInicio ? body.dataInicio : today,
        dataPrevistaFim:
          typeof body.dataPrevistaFim === 'string' && body.dataPrevistaFim
            ? body.dataPrevistaFim
            : endDate,
        latitude: typeof body.latitude === 'number' ? body.latitude : undefined,
        longitude: typeof body.longitude === 'number' ? body.longitude : undefined,
      });

      res.status(201).json(created);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Erro ao criar obra.';
      res.status(500).json({ error: msg });
    }
  });

  app.delete('/api/projects/:projectId', requireAuth, async (req: AuthRequest, res) => {
    try {
      const targetProjectId = req.params.projectId;
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(targetProjectId)) {
        return res.status(400).json({ error: 'Identificador da obra inválido.' });
      }
      await deleteProjectForUser(req.user!.uid, targetProjectId);
      res.json({ ok: true });
    } catch (error) {
      handleRouteError(res, error, 'Erro ao excluir obra.');
    }
  });

  // --- Authenticated Cloud SQL Workspace Routes (Scoped by Project) ---
  app.get('/api/workspace', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email || `${uid}@obracampo.local`;
      const name = typeof req.user!.name === 'string' ? req.user!.name : undefined;
      const projectId =
        typeof req.query.projectId === 'string' && req.query.projectId.trim()
          ? resolveProjectId(req)
          : undefined;
      const workspace = await getUserWorkspace(uid, email, name, projectId);
      res.json(workspace);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Erro ao carregar dados da obra.';
      res.status(500).json({ error: msg });
    }
  });

  app.put('/api/workspace/config', requireAuth, async (req: AuthRequest, res) => {
    try {
      const body = req.body;
      const projectId = resolveProjectId(req);
      if (!body || typeof body.nomeObra !== 'string' || typeof body.numeroContrato !== 'string') {
        return res.status(400).json({ error: 'Dados de configuração do contrato inválidos.' });
      }
      if (!isValidOptionalCoord(body.latitude, body.longitude)) {
        return res.status(400).json({ error: 'Coordenadas geográficas inválidas.' });
      }
      await updateProjectConfigForUser(req.user!.uid, projectId, {
        nomeObra: clampString(body.nomeObra, 200),
        numeroContrato: clampString(body.numeroContrato, 120),
        contratante: clampString(body.contratante, 160),
        localizacao: clampString(body.localizacao, 200),
        responsavelTecnico: clampString(body.responsavelTecnico, 140),
        cargoResponsavel: clampString(body.cargoResponsavel, 140),
        registroConselho: clampString(body.registroConselho, 80),
        boletimAtual: clampString(body.boletimAtual, 80, 'BM-01'),
        dataInicio: clampString(body.dataInicio, 20),
        dataPrevistaFim: clampString(body.dataPrevistaFim, 20),
        latitude: typeof body.latitude === 'number' ? body.latitude : undefined,
        longitude: typeof body.longitude === 'number' ? body.longitude : undefined,
      });
      res.json({ ok: true });
    } catch (error) {
      handleRouteError(res, error, 'Erro ao atualizar contrato.');
    }
  });

  app.put('/api/workspace/catalogs', requireAuth, async (req: AuthRequest, res) => {
    try {
      const body = req.body;
      const projectId = resolveProjectId(req);
      if (
        !body ||
        !Array.isArray(body.nucleos) ||
        !Array.isArray(body.equipes) ||
        !Array.isArray(body.normas) ||
        !Array.isArray(body.categorias) ||
        !Array.isArray(body.unidades)
      ) {
        return res.status(400).json({ error: 'Estrutura de cadastros da obra inválida.' });
      }

      const nucleosInput: unknown[] = body.nucleos;
      const cleanNucleos = nucleosInput
        .filter(
          (n: unknown): n is Record<string, unknown> =>
            Boolean(n) && typeof n === 'object' && typeof (n as { nome?: unknown }).nome === 'string'
        )
        .map((n: Record<string, unknown>, idx: number) => ({
          id:
            typeof n.id === 'string' && n.id.trim()
              ? n.id.trim().slice(0, 64)
              : `nuc-${Date.now()}-${idx}`,
          nome: String(n.nome).trim().slice(0, 120),
          endereco: typeof n.endereco === 'string' ? n.endereco.trim().slice(0, 200) : '',
          responsavel: typeof n.responsavel === 'string' ? n.responsavel.trim().slice(0, 120) : '',
        }))
        .filter((n) => n.nome.length > 0)
        .slice(0, 100);

      const equipesInput: unknown[] = body.equipes;
      const cleanEquipes = equipesInput
        .filter(
          (eqItem: unknown): eqItem is Record<string, unknown> =>
            Boolean(eqItem) &&
            typeof eqItem === 'object' &&
            typeof (eqItem as { nome?: unknown }).nome === 'string'
        )
        .map((eqItem: Record<string, unknown>, idx: number) => ({
          id:
            typeof eqItem.id === 'string' && eqItem.id.trim()
              ? eqItem.id.trim().slice(0, 64)
              : `eq-${Date.now()}-${idx}`,
          nome: String(eqItem.nome).trim().slice(0, 120),
          encarregado:
            typeof eqItem.encarregado === 'string' ? eqItem.encarregado.trim().slice(0, 120) : '',
          especialidade:
            typeof eqItem.especialidade === 'string'
              ? eqItem.especialidade.trim().slice(0, 160)
              : '',
          contato: typeof eqItem.contato === 'string' ? eqItem.contato.trim().slice(0, 80) : '',
        }))
        .filter((eqItem) => eqItem.nome.length > 0)
        .slice(0, 100);

      const cleanStringList = (arr: unknown[], maxLen: number, maxItems: number): string[] => {
        const seen = new Set<string>();
        const out: string[] = [];
        for (const item of arr) {
          if (typeof item !== 'string') continue;
          const trimmed = item.trim().slice(0, maxLen);
          if (!trimmed || seen.has(trimmed)) continue;
          seen.add(trimmed);
          out.push(trimmed);
          if (out.length >= maxItems) break;
        }
        return out;
      };

      const sanitizedCatalogs = {
        nucleos: cleanNucleos,
        equipes: cleanEquipes,
        normas: cleanStringList(body.normas, 200, 120),
        categorias: cleanStringList(body.categorias, 80, 60),
        unidades: cleanStringList(body.unidades, 24, 40),
      };

      let renames: CatalogRenameBatch | undefined;
      if (body.renames && typeof body.renames === 'object') {
        const rawRenames = body.renames as Record<string, unknown>;
        const parsedRenames: CatalogRenameBatch = {};
        if (
          rawRenames.nucleo &&
          typeof rawRenames.nucleo === 'object' &&
          typeof (rawRenames.nucleo as { from?: unknown }).from === 'string' &&
          typeof (rawRenames.nucleo as { to?: unknown }).to === 'string'
        ) {
          const from = clampString((rawRenames.nucleo as { from: string }).from, 120);
          const to = clampString((rawRenames.nucleo as { to: string }).to, 120);
          if (from && to && from !== to) parsedRenames.nucleo = { from, to };
        }
        if (
          rawRenames.equipe &&
          typeof rawRenames.equipe === 'object' &&
          typeof (rawRenames.equipe as { from?: unknown }).from === 'string' &&
          typeof (rawRenames.equipe as { to?: unknown }).to === 'string'
        ) {
          const from = clampString((rawRenames.equipe as { from: string }).from, 120);
          const to = clampString((rawRenames.equipe as { to: string }).to, 120);
          if (from && to && from !== to) parsedRenames.equipe = { from, to };
        }
        if (parsedRenames.nucleo || parsedRenames.equipe) {
          renames = parsedRenames;
        }
      }

      await updateProjectCatalogsForUser(req.user!.uid, projectId, sanitizedCatalogs, renames);
      res.json({ ok: true });
    } catch (error) {
      handleRouteError(res, error, 'Erro ao salvar cadastros da obra.');
    }
  });

  app.put('/api/workspace/curve', requireAuth, async (req: AuthRequest, res) => {
    try {
      const projectId = resolveProjectId(req);
      const rawCurve = req.body?.plannedCurve;
      if (!Array.isArray(rawCurve) || rawCurve.length < 2 || rawCurve.length > 36) {
        return res.status(400).json({
          error: 'Informe entre 2 e 36 marcos válidos para a Curva S prevista.',
        });
      }
      const sanitizedCurve = rawCurve
        .filter(
          (pt: unknown): pt is { semana: string; dataLimite: string; previstoPct: number } =>
            Boolean(pt) &&
            typeof pt === 'object' &&
            typeof (pt as { semana?: unknown }).semana === 'string' &&
            typeof (pt as { dataLimite?: unknown }).dataLimite === 'string' &&
            /^\d{4}-\d{2}-\d{2}$/.test((pt as { dataLimite: string }).dataLimite.trim()) &&
            typeof (pt as { previstoPct?: unknown }).previstoPct === 'number' &&
            Number.isFinite((pt as { previstoPct: number }).previstoPct)
        )
        .map((pt) => ({
          semana: clampString(pt.semana, 40, 'Marco'),
          dataLimite: pt.dataLimite.trim(),
          previstoPct: Math.max(0, Math.min(100, Number(pt.previstoPct.toFixed(1)))),
        }))
        .sort((a, b) => a.dataLimite.localeCompare(b.dataLimite));

      if (sanitizedCurve.length < 2) {
        return res.status(400).json({ error: 'Dados dos marcos da Curva S inválidos.' });
      }

      await updateProjectPlannedCurveForUser(req.user!.uid, projectId, sanitizedCurve);
      res.json({ ok: true });
    } catch (error) {
      handleRouteError(res, error, 'Erro ao salvar Curva S.');
    }
  });

  app.post('/api/workspace/services/batch', requireAuth, async (req: AuthRequest, res) => {
    try {
      const projectId = resolveProjectId(req);
      const rawItems = req.body?.items;
      if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > 300) {
        return res
          .status(400)
          .json({ error: 'Envie entre 1 e 300 itens válidos para importação em lote.' });
      }

      const sanitizedItems = rawItems
        .filter(
          (item: unknown): item is Record<string, unknown> =>
            Boolean(item) &&
            typeof item === 'object' &&
            typeof (item as { codigo?: unknown }).codigo === 'string' &&
            (item as { codigo: string }).codigo.trim().length > 0 &&
            typeof (item as { descricao?: unknown }).descricao === 'string' &&
            (item as { descricao: string }).descricao.trim().length > 0 &&
            typeof (item as { qtdContratada?: unknown }).qtdContratada === 'number' &&
            Number.isFinite((item as { qtdContratada: number }).qtdContratada) &&
            (item as { qtdContratada: number }).qtdContratada > 0 &&
            typeof (item as { precoUnitario?: unknown }).precoUnitario === 'number' &&
            Number.isFinite((item as { precoUnitario: number }).precoUnitario) &&
            (item as { precoUnitario: number }).precoUnitario > 0
        )
        .map((item, idx) => ({
          id:
            typeof item.id === 'string' && item.id.trim()
              ? clampString(item.id, 80)
              : `srv-imp-${Date.now()}-${idx}`,
          codigo: clampString(item.codigo, 40).toUpperCase(),
          nucleo: clampString(item.nucleo, 120, 'Frente Principal'),
          descricao: clampString(item.descricao, 300),
          unidade: clampString(item.unidade, 24, 'un'),
          qtdContratada: Number(item.qtdContratada),
          precoUnitario: Number(item.precoUnitario),
          categoria: clampString(item.categoria, 80, 'Civil'),
        }));

      if (sanitizedItems.length === 0) {
        return res.status(400).json({ error: 'Nenhum item válido encontrado na planilha.' });
      }

      const count = await batchUpsertServicesForUser(req.user!.uid, projectId, sanitizedItems);
      res.status(201).json({ ok: true, count });
    } catch (error) {
      handleRouteError(res, error, 'Erro ao importar itens da planilha.');
    }
  });

  app.put('/api/workspace/services/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const item = req.body;
      const projectId = resolveProjectId(req);
      if (
        !item ||
        typeof item.codigo !== 'string' ||
        !item.codigo.trim() ||
        typeof item.descricao !== 'string' ||
        !item.descricao.trim() ||
        typeof item.qtdContratada !== 'number' ||
        !Number.isFinite(item.qtdContratada) ||
        item.qtdContratada <= 0 ||
        typeof item.precoUnitario !== 'number' ||
        !Number.isFinite(item.precoUnitario) ||
        item.precoUnitario <= 0
      ) {
        return res.status(400).json({
          error: 'Dados do item de serviço inválidos. Quantidade e preço unitário devem ser maiores que zero.',
        });
      }
      await upsertServiceForUser(req.user!.uid, projectId, {
        id: clampString(req.params.id, 80),
        codigo: clampString(item.codigo, 40).toUpperCase(),
        nucleo: clampString(item.nucleo, 120, 'Frente Principal'),
        descricao: clampString(item.descricao, 300),
        unidade: clampString(item.unidade, 24, 'un'),
        qtdContratada: item.qtdContratada,
        precoUnitario: item.precoUnitario,
        categoria: clampString(item.categoria, 80, 'Civil'),
      });
      res.json({ ok: true });
    } catch (error) {
      handleRouteError(res, error, 'Erro ao salvar serviço.');
    }
  });

  app.delete('/api/workspace/services/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const projectId = resolveProjectId(req);
      await deleteServiceForUser(req.user!.uid, projectId, req.params.id);
      res.json({ ok: true });
    } catch (error) {
      handleRouteError(res, error, 'Erro ao excluir serviço.');
    }
  });

  app.put('/api/workspace/logs/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const entry = req.body;
      const projectId = resolveProjectId(req);
      if (
        !entry ||
        typeof entry.data !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(entry.data.trim()) ||
        typeof entry.servicoId !== 'string' ||
        !entry.servicoId.trim() ||
        typeof entry.quantidadeExecutada !== 'number' ||
        !Number.isFinite(entry.quantidadeExecutada) ||
        entry.quantidadeExecutada <= 0 ||
        !isSafeImageUrl(entry.fotoUrl) ||
        !isValidOptionalCoord(entry.latitude, entry.longitude)
      ) {
        return res.status(400).json({ error: 'Dados do apontamento inválidos.' });
      }
      const clima =
        typeof entry.clima === 'string' && VALID_WEATHER.has(entry.clima)
          ? entry.clima
          : 'Ensolarado';
      const statusConferencia =
        typeof entry.statusConferencia === 'string' &&
        VALID_VERIFICATION.has(entry.statusConferencia)
          ? entry.statusConferencia
          : 'Pendente';
      const efetivo =
        typeof entry.efetivo === 'number' && Number.isFinite(entry.efetivo)
          ? Math.max(1, Math.min(2000, Math.round(entry.efetivo)))
          : 1;

      await upsertDailyLogForUser(req.user!.uid, projectId, {
        id: clampString(req.params.id, 80),
        data: entry.data.trim(),
        nucleo: clampString(entry.nucleo, 120, 'Frente Principal'),
        equipe: clampString(entry.equipe, 120, 'Equipe de Campo'),
        servicoId: clampString(entry.servicoId, 80),
        quantidadeExecutada: entry.quantidadeExecutada,
        efetivo,
        clima,
        observacoes: clampString(entry.observacoes, 2000),
        statusConferencia,
        fotoUrl: typeof entry.fotoUrl === 'string' && entry.fotoUrl ? entry.fotoUrl : undefined,
        fotoLegenda:
          typeof entry.fotoLegenda === 'string' && entry.fotoLegenda.trim()
            ? clampString(entry.fotoLegenda, 300)
            : undefined,
        latitude: typeof entry.latitude === 'number' ? entry.latitude : undefined,
        longitude: typeof entry.longitude === 'number' ? entry.longitude : undefined,
      });
      res.json({ ok: true });
    } catch (error) {
      handleRouteError(res, error, 'Erro ao salvar apontamento.');
    }
  });

  app.delete('/api/workspace/logs/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const projectId = resolveProjectId(req);
      await deleteDailyLogForUser(req.user!.uid, projectId, req.params.id);
      res.json({ ok: true });
    } catch (error) {
      handleRouteError(res, error, 'Erro ao excluir apontamento.');
    }
  });

  app.put('/api/workspace/rncs/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const record = req.body;
      const projectId = resolveProjectId(req);
      if (
        !record ||
        typeof record.codigo !== 'string' ||
        !record.codigo.trim() ||
        typeof record.localExato !== 'string' ||
        !record.localExato.trim() ||
        typeof record.descricao !== 'string' ||
        !record.descricao.trim() ||
        !isSafeImageUrl(record.fotoUrl) ||
        !isSafeImageUrl(record.fotoCorrecaoUrl) ||
        !isValidOptionalCoord(record.latitude, record.longitude)
      ) {
        return res.status(400).json({ error: 'Dados da RNC inválidos.' });
      }
      const categoria =
        typeof record.categoria === 'string' && VALID_RNC_CATEGORIES.has(record.categoria)
          ? record.categoria
          : 'Execução de Obra';
      const severidade =
        typeof record.severidade === 'string' && VALID_RNC_SEVERITIES.has(record.severidade)
          ? record.severidade
          : 'Alta';
      const status =
        typeof record.status === 'string' && VALID_RNC_STATUS.has(record.status)
          ? record.status
          : 'Aberta';

      await upsertRncForUser(req.user!.uid, projectId, {
        id: clampString(req.params.id, 80),
        codigo: clampString(record.codigo, 40),
        dataRegistro: clampString(record.dataRegistro, 20, new Date().toISOString().slice(0, 10)),
        nucleo: clampString(record.nucleo, 120, 'Frente Principal'),
        localExato: clampString(record.localExato, 240),
        equipeResponsavel: clampString(record.equipeResponsavel, 120),
        categoria,
        normaReferencia: clampString(record.normaReferencia, 200),
        severidade,
        status,
        descricao: clampString(record.descricao, 2500),
        acaoCorretiva: clampString(record.acaoCorretiva, 2500),
        responsavelAcao: clampString(record.responsavelAcao, 140),
        prazo: clampString(record.prazo, 20),
        dataEncerramento:
          typeof record.dataEncerramento === 'string' && record.dataEncerramento.trim()
            ? clampString(record.dataEncerramento, 20)
            : undefined,
        fotoUrl: typeof record.fotoUrl === 'string' && record.fotoUrl ? record.fotoUrl : undefined,
        fotoLegenda:
          typeof record.fotoLegenda === 'string' && record.fotoLegenda.trim()
            ? clampString(record.fotoLegenda, 300)
            : undefined,
        fotoCorrecaoUrl:
          typeof record.fotoCorrecaoUrl === 'string' && record.fotoCorrecaoUrl
            ? record.fotoCorrecaoUrl
            : undefined,
        fotoCorrecaoLegenda:
          typeof record.fotoCorrecaoLegenda === 'string' && record.fotoCorrecaoLegenda.trim()
            ? clampString(record.fotoCorrecaoLegenda, 300)
            : undefined,
        latitude: typeof record.latitude === 'number' ? record.latitude : undefined,
        longitude: typeof record.longitude === 'number' ? record.longitude : undefined,
      });
      res.json({ ok: true });
    } catch (error) {
      handleRouteError(res, error, 'Erro ao salvar RNC.');
    }
  });

  app.delete('/api/workspace/rncs/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const projectId = resolveProjectId(req);
      await deleteRncForUser(req.user!.uid, projectId, req.params.id);
      res.json({ ok: true });
    } catch (error) {
      handleRouteError(res, error, 'Erro ao excluir RNC.');
    }
  });

  app.post('/api/workspace/bulletins', requireAuth, async (req: AuthRequest, res) => {
    try {
      const projectId = resolveProjectId(req);
      const { bulletin, proximoBoletim } = req.body ?? {};
      if (
        !bulletin ||
        typeof bulletin.id !== 'string' ||
        !bulletin.id.trim() ||
        typeof bulletin.codigo !== 'string' ||
        !bulletin.codigo.trim() ||
        typeof bulletin.dataFechamento !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(bulletin.dataFechamento.trim()) ||
        typeof proximoBoletim !== 'string' ||
        !proximoBoletim.trim()
      ) {
        return res.status(400).json({ error: 'Dados do boletim de medição inválidos.' });
      }

      const createdBulletin = await closeMeasurementBulletinForUser(
        req.user!.uid,
        projectId,
        {
          id: clampString(bulletin.id, 80),
          codigo: clampString(bulletin.codigo, 40).toUpperCase(),
          periodoLabel: clampString(bulletin.periodoLabel, 120),
          dataFechamento: bulletin.dataFechamento.trim(),
          observacoes: clampString(bulletin.observacoes, 1500),
        },
        clampString(proximoBoletim, 80)
      );
      res.status(201).json({ ok: true, bulletin: createdBulletin });
    } catch (error) {
      handleRouteError(res, error, 'Erro ao fechar boletim de medição.');
    }
  });

  app.put('/api/workspace/import', requireAuth, async (req: AuthRequest, res) => {
    try {
      const nextState = req.body;
      const projectId = resolveProjectId(req);
      if (
        !nextState ||
        !nextState.config ||
        !Array.isArray(nextState.services) ||
        !Array.isArray(nextState.logs) ||
        !Array.isArray(nextState.rncs) ||
        !nextState.rncs.every(
          (r: { fotoUrl?: unknown; latitude?: unknown; longitude?: unknown }) =>
            isSafeImageUrl(r?.fotoUrl) && isValidOptionalCoord(r?.latitude, r?.longitude)
        )
      ) {
        return res.status(400).json({ error: 'Estrutura de backup inválida.' });
      }
      const email = req.user!.email || `${req.user!.uid}@obracampo.local`;
      const name = typeof req.user!.name === 'string' ? req.user!.name : undefined;
      await getOrCreateUser(req.user!.uid, email, name);
      await replaceFullWorkspaceForUser(req.user!.uid, projectId, nextState);
      const reloaded = await getUserWorkspace(req.user!.uid, email, name, projectId);
      res.json(reloaded);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Erro ao importar dados.';
      res.status(500).json({ error: msg });
    }
  });

  const visionRateLimiter = createRateLimiter({
    windowMs: 5 * 60 * 1000,
    maxRequests: 12,
    message: 'Limite temporário de análises fotográficas atingido. Aguarde alguns minutos e tente novamente.',
  });

  const chatRateLimiter = createRateLimiter({
    windowMs: 5 * 60 * 1000,
    maxRequests: 25,
    message: 'Limite temporário de mensagens ao consultor atingido. Aguarde alguns minutos e tente novamente.',
  });

  // --- Gemini Vision RNC Photo Diagnostic Route (Authenticated + Rate-Limited) ---
  app.post(
    '/api/rnc/analyze-photo',
    requireAuth,
    visionRateLimiter,
    async (req: AuthRequest, res) => {
    try {
      const { imageDataUrl, nucleo, localExato, normasCatalogo } = req.body ?? {};
      if (typeof imageDataUrl !== 'string' || !imageDataUrl.startsWith('data:image/')) {
        return res.status(400).json({ error: 'Envie uma fotografia válida para análise técnica.' });
      }

      const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/.exec(
        imageDataUrl.trim()
      );
      if (!match) {
        return res.status(400).json({ error: 'Formato de imagem não suportado.' });
      }

      const mimeType = match[1].toLowerCase();
      const base64Data = match[2];

      if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
        return res.status(400).json({
          error: 'Use imagens no formato JPG, PNG ou WebP para diagnóstico automático.',
        });
      }
      if (base64Data.length > 7_000_000) {
        return res.status(413).json({
          error: 'A imagem excede o limite de tamanho permitido (5 MB).',
        });
      }

      const effectiveNormas =
        Array.isArray(normasCatalogo) &&
        normasCatalogo.some((n) => typeof n === 'string' && n.trim().length > 0)
          ? normasCatalogo
              .filter((n): n is string => typeof n === 'string' && n.trim().length > 0)
              .map((n) => n.trim().slice(0, 180))
              .slice(0, 50)
          : NORMAS_CATALOGO;

      const contextHints = [
        typeof nucleo === 'string' && nucleo.trim() ? `Núcleo/Frente: ${nucleo.trim().slice(0, 120)}` : '',
        typeof localExato === 'string' && localExato.trim()
          ? `Local informado: ${localExato.trim().slice(0, 180)}`
          : '',
      ]
        .filter(Boolean)
        .join('\n');

      const prompt = [
        'Você é um engenheiro fiscal de obras sênior atuando no Brasil (saneamento, infraestrutura urbana, edificações e segurança do trabalho).',
        'Analise objetivamente a fotografia de vistoria de campo anexa para preencher uma RNC (Registro de Não Conformidade).',
        'Use EXCLUSIVAMENTE uma das categorias: "Execução de Obra", "Materiais e Especificação", "Segurança do Trabalho", "Combate a Incêndio e Regularização", "Meio Ambiente e Sinalização".',
        'Use EXCLUSIVAMENTE uma das severidades: "Baixa", "Média", "Alta", "Crítica".',
        `Para normaReferencia, prefira exatamente uma opção deste catálogo quando aplicável:\n- ${effectiveNormas.join('\n- ')}`,
        'Escreva em português brasileiro técnico, claro e direto, pronto para vistoria formal.',
        contextHints ? `\nContexto adicional:\n${contextHints}` : '',
      ].join('\n');

      const ai = getGeminiClient();
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [
          {
            role: 'user',
            parts: [
              { text: prompt },
              {
                inlineData: {
                  mimeType,
                  data: base64Data,
                },
              },
            ],
          },
        ],
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              categoria: { type: Type.STRING },
              normaReferencia: { type: Type.STRING },
              severidade: { type: Type.STRING },
              descricao: { type: Type.STRING },
              acaoCorretiva: { type: Type.STRING },
              fotoLegenda: { type: Type.STRING },
            },
            required: [
              'categoria',
              'normaReferencia',
              'severidade',
              'descricao',
              'acaoCorretiva',
              'fotoLegenda',
            ],
          },
        },
      });

      const rawText = response.text?.trim();
      if (!rawText) {
        return res.status(502).json({
          error: 'O modelo não retornou diagnóstico para esta imagem. Tente outra foto mais nítida.',
        });
      }

      const parsed = JSON.parse(rawText) as Record<string, unknown>;
      const categoria =
        typeof parsed.categoria === 'string' && VALID_RNC_CATEGORIES.has(parsed.categoria)
          ? parsed.categoria
          : 'Execução de Obra';
      const severidade =
        typeof parsed.severidade === 'string' && VALID_RNC_SEVERITIES.has(parsed.severidade)
          ? parsed.severidade
          : 'Alta';

      res.json({
        categoria,
        normaReferencia:
          typeof parsed.normaReferencia === 'string' && parsed.normaReferencia.trim()
            ? parsed.normaReferencia.trim()
            : NORMAS_CATALOGO[0],
        severidade,
        descricao:
          typeof parsed.descricao === 'string' && parsed.descricao.trim()
            ? parsed.descricao.trim()
            : '',
        acaoCorretiva:
          typeof parsed.acaoCorretiva === 'string' && parsed.acaoCorretiva.trim()
            ? parsed.acaoCorretiva.trim()
            : '',
        fotoLegenda:
          typeof parsed.fotoLegenda === 'string' && parsed.fotoLegenda.trim()
            ? parsed.fotoLegenda.trim()
            : 'Registro fotográfico de campo analisado em vistoria.',
      });
    } catch (error) {
      console.error('Gemini RNC photo analysis error:', error);
      res.status(502).json({
        error: 'Não foi possível concluir a análise automática da fotografia agora. Tente novamente em instantes.',
      });
    }
  });

  // --- Gemini Multi-Turn Chatbot Routes ---
  app.get('/api/chat/history', requireAuth, async (req: AuthRequest, res) => {
    try {
      const projectId = resolveProjectId(req);
      const rows = await getChatHistoryForUser(req.user!.uid, projectId);
      res.json({
        messages: rows.map((row) => ({
          id: String(row.id),
          role: row.role === 'user' ? 'user' : 'model',
          content: row.content,
          modelUsed: row.modelUsed,
          createdAt: row.createdAt.toISOString(),
        })),
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Erro ao buscar histórico.';
      res.status(500).json({ error: msg });
    }
  });

  app.delete('/api/chat/history', requireAuth, async (req: AuthRequest, res) => {
    try {
      const projectId = resolveProjectId(req);
      await clearChatHistoryForUser(req.user!.uid, projectId);
      res.json({ ok: true });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Erro ao limpar histórico.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/chat', requireAuth, chatRateLimiter, async (req: AuthRequest, res) => {
    try {
      const { message, model, history, workspaceContext } = req.body ?? {};
      const projectId = resolveProjectId(req);
      if (typeof message !== 'string' || message.trim().length === 0) {
        return res.status(400).json({ error: 'Digite uma mensagem técnica para continuar.' });
      }

      const selectedModel =
        typeof model === 'string' && ALLOWED_CHAT_MODELS.has(model)
          ? model
          : 'gemini-4-hydrogen';

      const sanitizedHistory: { role: 'user' | 'model'; parts: { text: string }[] }[] =
        Array.isArray(history)
          ? history
              .slice(-16)
              .filter(
                (item) =>
                  item &&
                  (item.role === 'user' || item.role === 'model') &&
                  typeof item.content === 'string' &&
                  item.content.trim().length > 0
              )
              .map((item) => ({
                role: item.role as 'user' | 'model',
                parts: [{ text: item.content.slice(0, 4000) }],
              }))
          : [];

      const ai = getGeminiClient();
      const chat = ai.chats.create({
        model: selectedModel,
        history: sanitizedHistory,
        config: {
          systemInstruction: buildSystemInstruction(
            typeof workspaceContext === 'string' ? workspaceContext : undefined
          ),
        },
      });

      const response: GenerateContentResponse = await chat.sendMessage({
        message: message.trim().slice(0, 4000),
      });

      const replyText =
        response.text?.trim() ||
        'Não foi possível gerar uma resposta para esta consulta. Tente reformular sua pergunta.';

      if (req.user) {
        const email = req.user.email || `${req.user.uid}@obracampo.local`;
        const name = typeof req.user.name === 'string' ? req.user.name : undefined;
        await getOrCreateUser(req.user.uid, email, name);
        await appendChatMessagesForUser(
          req.user.uid,
          projectId,
          message.trim(),
          replyText,
          selectedModel
        );
      }

      res.json({
        reply: replyText,
        model: selectedModel,
      });
    } catch (error) {
      console.error('Gemini chat endpoint error:', error);
      res.status(502).json({
        error: 'Não foi possível consultar o assistente técnico no momento. Tente novamente em instantes.',
      });
    }
  });

  // --- Vite Dev Middleware or Static Production Build ---
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`ObraCampo server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
