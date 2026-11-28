import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import type { GenerateContentResponse } from '@google/genai';
import { optionalAuth, requireAuth } from './src/middleware/auth.ts';
import type { AuthRequest } from './src/middleware/auth.ts';
import { NORMAS_CATALOGO } from './src/data/initialData.ts';
import {
  DEFAULT_PROJECT_ID,
  appendChatMessagesForUser,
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
  upsertDailyLogForUser,
  upsertRncForUser,
  upsertServiceForUser,
} from './src/db/workspaceRepository.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_CHAT_MODELS = new Set(['gemini-4-hydrogen', 'gemini-3.1-flash-lite']);
const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const VALID_RNC_CATEGORIES = new Set([
  'Execução de Obra',
  'Materiais e Especificação',
  'Segurança do Trabalho',
  'Combate a Incêndio e Regularização',
  'Meio Ambiente e Sinalização',
]);
const VALID_RNC_SEVERITIES = new Set(['Baixa', 'Média', 'Alta', 'Crítica']);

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
      const msg = error instanceof Error ? error.message : 'Erro ao excluir obra.';
      res.status(400).json({ error: msg });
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
      await updateProjectConfigForUser(req.user!.uid, projectId, body);
      res.json({ ok: true });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Erro ao atualizar contrato.';
      res.status(500).json({ error: msg });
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

      await updateProjectCatalogsForUser(req.user!.uid, projectId, sanitizedCatalogs);
      res.json({ ok: true });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Erro ao salvar cadastros da obra.';
      res.status(500).json({ error: msg });
    }
  });

  app.put('/api/workspace/services/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const item = req.body;
      const projectId = resolveProjectId(req);
      if (
        !item ||
        typeof item.codigo !== 'string' ||
        typeof item.descricao !== 'string' ||
        typeof item.qtdContratada !== 'number' ||
        !Number.isFinite(item.qtdContratada) ||
        item.qtdContratada < 0 ||
        typeof item.precoUnitario !== 'number' ||
        !Number.isFinite(item.precoUnitario) ||
        item.precoUnitario < 0
      ) {
        return res.status(400).json({ error: 'Dados do item de serviço inválidos.' });
      }
      await upsertServiceForUser(req.user!.uid, projectId, { ...item, id: req.params.id });
      res.json({ ok: true });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Erro ao salvar serviço.';
      res.status(500).json({ error: msg });
    }
  });

  app.delete('/api/workspace/services/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const projectId = resolveProjectId(req);
      await deleteServiceForUser(req.user!.uid, projectId, req.params.id);
      res.json({ ok: true });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Erro ao excluir serviço.';
      res.status(500).json({ error: msg });
    }
  });

  app.put('/api/workspace/logs/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const entry = req.body;
      const projectId = resolveProjectId(req);
      if (
        !entry ||
        typeof entry.data !== 'string' ||
        typeof entry.servicoId !== 'string' ||
        typeof entry.quantidadeExecutada !== 'number' ||
        !Number.isFinite(entry.quantidadeExecutada) ||
        entry.quantidadeExecutada < 0
      ) {
        return res.status(400).json({ error: 'Dados do apontamento inválidos.' });
      }
      await upsertDailyLogForUser(req.user!.uid, projectId, { ...entry, id: req.params.id });
      res.json({ ok: true });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Erro ao salvar apontamento.';
      res.status(500).json({ error: msg });
    }
  });

  app.delete('/api/workspace/logs/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const projectId = resolveProjectId(req);
      await deleteDailyLogForUser(req.user!.uid, projectId, req.params.id);
      res.json({ ok: true });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Erro ao excluir apontamento.';
      res.status(500).json({ error: msg });
    }
  });

  app.put('/api/workspace/rncs/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const record = req.body;
      const projectId = resolveProjectId(req);
      if (
        !record ||
        typeof record.codigo !== 'string' ||
        typeof record.localExato !== 'string' ||
        typeof record.descricao !== 'string' ||
        !isSafeImageUrl(record.fotoUrl) ||
        !isValidOptionalCoord(record.latitude, record.longitude)
      ) {
        return res.status(400).json({ error: 'Dados da RNC inválidos.' });
      }
      await upsertRncForUser(req.user!.uid, projectId, { ...record, id: req.params.id });
      res.json({ ok: true });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Erro ao salvar RNC.';
      res.status(500).json({ error: msg });
    }
  });

  app.delete('/api/workspace/rncs/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const projectId = resolveProjectId(req);
      await deleteRncForUser(req.user!.uid, projectId, req.params.id);
      res.json({ ok: true });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Erro ao excluir RNC.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/workspace/bulletins', requireAuth, async (req: AuthRequest, res) => {
    try {
      const projectId = resolveProjectId(req);
      const { bulletin, proximoBoletim } = req.body ?? {};
      if (
        !bulletin ||
        typeof bulletin.id !== 'string' ||
        typeof bulletin.codigo !== 'string' ||
        typeof bulletin.dataFechamento !== 'string' ||
        typeof bulletin.valorAnterior !== 'number' ||
        !Number.isFinite(bulletin.valorAnterior) ||
        typeof bulletin.valorPeriodo !== 'number' ||
        !Number.isFinite(bulletin.valorPeriodo) ||
        typeof bulletin.valorAcumulado !== 'number' ||
        !Number.isFinite(bulletin.valorAcumulado) ||
        typeof proximoBoletim !== 'string' ||
        !proximoBoletim.trim()
      ) {
        return res.status(400).json({ error: 'Dados do boletim de medição inválidos.' });
      }

      await closeMeasurementBulletinForUser(
        req.user!.uid,
        projectId,
        {
          id: bulletin.id,
          codigo: bulletin.codigo.trim(),
          periodoLabel:
            typeof bulletin.periodoLabel === 'string' ? bulletin.periodoLabel.trim() : '',
          dataFechamento: bulletin.dataFechamento,
          observacoes:
            typeof bulletin.observacoes === 'string' ? bulletin.observacoes.trim() : '',
          valorAnterior: bulletin.valorAnterior,
          valorPeriodo: bulletin.valorPeriodo,
          valorAcumulado: bulletin.valorAcumulado,
          itensSnapshot: Array.isArray(bulletin.itensSnapshot) ? bulletin.itensSnapshot : [],
        },
        proximoBoletim.trim()
      );
      res.status(201).json({ ok: true });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Erro ao fechar boletim de medição.';
      res.status(500).json({ error: msg });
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

  // --- Gemini Vision RNC Photo Diagnostic Route ---
  app.post('/api/rnc/analyze-photo', optionalAuth, async (req: AuthRequest, res) => {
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
      const errMsg =
        error instanceof Error
          ? error.message
          : 'Erro ao analisar a foto com o Gemini. Tente novamente.';
      res.status(502).json({ error: errMsg });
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

  app.post('/api/chat', optionalAuth, async (req: AuthRequest, res) => {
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
      const errMsg =
        error instanceof Error ? error.message : 'Erro ao consultar o assistente técnico.';
      res.status(502).json({ error: errMsg });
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
