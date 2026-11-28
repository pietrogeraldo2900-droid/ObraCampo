import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { db } from './index.ts';
import {
  chatMessages,
  dailyLogs,
  measurementBulletins,
  projects,
  rncs,
  services,
  users,
} from './schema.ts';
import {
  DEFAULT_PROJECT_CATALOGS,
  INITIAL_WORKSPACE_STATE,
  createDefaultCatalogsForNewProject,
} from '../data/initialData.ts';
import { generatePlannedCurve } from '../utils/calculations.ts';
import type {
  CatalogRenameBatch,
  DailyLogEntry,
  FieldWorkspaceState,
  MeasurementBulletin,
  MeasurementBulletinItemSnapshot,
  PlannedCurvePoint,
  ProjectCatalogs,
  ProjectConfig,
  ProjectSummary,
  RncCategory,
  RncRecord,
  RncSeverity,
  RncStatus,
  ServiceItem,
  VerificationStatus,
  WeatherCondition,
} from '../types/field.ts';

export const DEFAULT_PROJECT_ID = 'proj-principal';

export class DomainError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'DomainError';
    this.statusCode = statusCode;
  }
}

export async function getOrCreateUser(uid: string, email: string, displayName?: string) {
  try {
    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName: displayName ?? null,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          displayName: displayName ?? null,
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Failed to upsert user:', error);
    throw new Error('Não foi possível sincronizar o perfil do usuário.', { cause: error });
  }
}

export async function seedInitialWorkspaceForUser(
  uid: string,
  projectKey = DEFAULT_PROJECT_ID
): Promise<void> {
  try {
    const cfg = INITIAL_WORKSPACE_STATE.config;
    await db
      .insert(projects)
      .values({
        projectKey,
        userUid: uid,
        nomeObra: cfg.nomeObra,
        numeroContrato: cfg.numeroContrato,
        contratante: cfg.contratante,
        localizacao: cfg.localizacao,
        responsavelTecnico: cfg.responsavelTecnico,
        cargoResponsavel: cfg.cargoResponsavel,
        registroConselho: cfg.registroConselho,
        boletimAtual: cfg.boletimAtual,
        dataInicio: cfg.dataInicio,
        dataPrevistaFim: cfg.dataPrevistaFim,
        latitude: cfg.latitude ?? null,
        longitude: cfg.longitude ?? null,
        plannedCurveJson: JSON.stringify(INITIAL_WORKSPACE_STATE.plannedCurve),
        catalogsJson: JSON.stringify(DEFAULT_PROJECT_CATALOGS),
      })
      .onConflictDoNothing();

    const existingServices = await db
      .select({ id: services.id })
      .from(services)
      .where(and(eq(services.userUid, uid), eq(services.projectId, projectKey)));

    if (existingServices.length === 0) {
      const uidPrefix = `${uid.slice(0, 8)}-${projectKey.slice(0, 12)}`;
      const idMap = new Map<string, string>();
      const bulletinIdMap = new Map<string, string>();

      const serviceValues = INITIAL_WORKSPACE_STATE.services.map((s) => {
        const scopedId = `${uidPrefix}-${s.id}`;
        idMap.set(s.id, scopedId);
        return {
          id: scopedId,
          userUid: uid,
          projectId: projectKey,
          codigo: s.codigo,
          nucleo: s.nucleo,
          descricao: s.descricao,
          unidade: s.unidade,
          qtdContratada: s.qtdContratada,
          precoUnitario: s.precoUnitario,
          categoria: s.categoria,
        };
      });

      if (serviceValues.length > 0) {
        await db.insert(services).values(serviceValues).onConflictDoNothing();
      }

      const bulletinValues = INITIAL_WORKSPACE_STATE.bulletins.map((b) => {
        const scopedBulletinId = `${uidPrefix}-${b.id}`;
        bulletinIdMap.set(b.id, scopedBulletinId);
        const remappedSnapshot = b.itensSnapshot.map((item) => ({
          ...item,
          servicoId: idMap.get(item.servicoId) ?? item.servicoId,
        }));
        return {
          id: scopedBulletinId,
          userUid: uid,
          projectId: projectKey,
          codigo: b.codigo,
          periodoLabel: b.periodoLabel,
          dataFechamento: b.dataFechamento,
          observacoes: b.observacoes,
          valorAnterior: b.valorAnterior,
          valorPeriodo: b.valorPeriodo,
          valorAcumulado: b.valorAcumulado,
          snapshotJson: JSON.stringify(remappedSnapshot),
        };
      });

      if (bulletinValues.length > 0) {
        await db.insert(measurementBulletins).values(bulletinValues).onConflictDoNothing();
      }

      const logValues = INITIAL_WORKSPACE_STATE.logs.map((l) => ({
        id: `${uidPrefix}-${l.id}`,
        userUid: uid,
        projectId: projectKey,
        data: l.data,
        nucleo: l.nucleo,
        equipe: l.equipe,
        servicoId: idMap.get(l.servicoId) ?? l.servicoId,
        quantidadeExecutada: l.quantidadeExecutada,
        efetivo: l.efetivo,
        clima: l.clima,
        observacoes: l.observacoes,
        statusConferencia: l.statusConferencia,
        boletimFechadoId: l.boletimFechadoId
          ? bulletinIdMap.get(l.boletimFechadoId) ?? l.boletimFechadoId
          : null,
        boletimFechadoCodigo: l.boletimFechadoCodigo ?? null,
      }));

      if (logValues.length > 0) {
        await db.insert(dailyLogs).values(logValues).onConflictDoNothing();
      }

      const rncValues = INITIAL_WORKSPACE_STATE.rncs.map((r) => ({
        id: `${uidPrefix}-${r.id}`,
        userUid: uid,
        projectId: projectKey,
        codigo: r.codigo,
        dataRegistro: r.dataRegistro,
        nucleo: r.nucleo,
        localExato: r.localExato,
        equipeResponsavel: r.equipeResponsavel,
        categoria: r.categoria,
        normaReferencia: r.normaReferencia,
        severidade: r.severidade,
        status: r.status,
        descricao: r.descricao,
        acaoCorretiva: r.acaoCorretiva,
        responsavelAcao: r.responsavelAcao,
        prazo: r.prazo,
        dataEncerramento: r.dataEncerramento ?? null,
        fotoUrl: r.fotoUrl ?? null,
        fotoLegenda: r.fotoLegenda ?? null,
        latitude: r.latitude ?? null,
        longitude: r.longitude ?? null,
      }));

      if (rncValues.length > 0) {
        await db.insert(rncs).values(rncValues).onConflictDoNothing();
      }
    }
  } catch (error) {
    console.error('Failed to seed workspace:', error);
    throw new Error('Falha ao inicializar os dados da obra.', { cause: error });
  }
}

export async function listProjectsForUser(
  uid: string,
  email: string,
  displayName?: string
): Promise<ProjectSummary[]> {
  try {
    await getOrCreateUser(uid, email, displayName);
    let rows = await db
      .select()
      .from(projects)
      .where(eq(projects.userUid, uid))
      .orderBy(asc(projects.id));

    if (rows.length === 0) {
      await seedInitialWorkspaceForUser(uid, DEFAULT_PROJECT_ID);
      rows = await db
        .select()
        .from(projects)
        .where(eq(projects.userUid, uid))
        .orderBy(asc(projects.id));
    }

    return rows.map((row) => ({
      id: row.projectKey,
      nomeObra: row.nomeObra,
      numeroContrato: row.numeroContrato,
      contratante: row.contratante,
      localizacao: row.localizacao,
      boletimAtual: row.boletimAtual,
    }));
  } catch (error) {
    console.error('Failed to list projects:', error);
    throw new Error('Não foi possível listar as obras da conta.', { cause: error });
  }
}

export async function createProjectForUser(
  uid: string,
  email: string,
  displayName: string | undefined,
  cfg: ProjectConfig
): Promise<{ project: ProjectSummary; workspace: FieldWorkspaceState }> {
  try {
    await getOrCreateUser(uid, email, displayName);
    const projectKey = `proj-${Date.now().toString(36)}`;
    const defaultCurve: PlannedCurvePoint[] = generatePlannedCurve(
      cfg.dataInicio,
      cfg.dataPrevistaFim
    );

    await db.insert(projects).values({
      projectKey,
      userUid: uid,
      nomeObra: cfg.nomeObra,
      numeroContrato: cfg.numeroContrato,
      contratante: cfg.contratante,
      localizacao: cfg.localizacao,
      responsavelTecnico: cfg.responsavelTecnico,
      cargoResponsavel: cfg.cargoResponsavel,
      registroConselho: cfg.registroConselho,
      boletimAtual: cfg.boletimAtual || 'BM-01',
      dataInicio: cfg.dataInicio,
      dataPrevistaFim: cfg.dataPrevistaFim,
      latitude: cfg.latitude ?? null,
      longitude: cfg.longitude ?? null,
      plannedCurveJson: JSON.stringify(defaultCurve),
      catalogsJson: JSON.stringify(createDefaultCatalogsForNewProject(cfg.responsavelTecnico)),
    });

    const workspace = await getUserWorkspace(uid, email, displayName, projectKey);
    return {
      project: {
        id: projectKey,
        nomeObra: workspace.config.nomeObra,
        numeroContrato: workspace.config.numeroContrato,
        contratante: workspace.config.contratante,
        localizacao: workspace.config.localizacao,
        boletimAtual: workspace.config.boletimAtual,
      },
      workspace,
    };
  } catch (error) {
    console.error('Failed to create project:', error);
    throw new Error('Não foi possível cadastrar a nova obra.', { cause: error });
  }
}

export async function deleteProjectForUser(uid: string, projectKey: string): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      const existing = await tx
        .select({ projectKey: projects.projectKey })
        .from(projects)
        .where(eq(projects.userUid, uid));

      if (existing.length <= 1) {
        throw new DomainError(400, 'Mantenha pelo menos uma obra ativa na conta.');
      }

      if (!existing.some((p) => p.projectKey === projectKey)) {
        throw new DomainError(404, 'Obra não encontrada na conta.');
      }

      await tx
        .delete(dailyLogs)
        .where(and(eq(dailyLogs.userUid, uid), eq(dailyLogs.projectId, projectKey)));
      await tx
        .delete(rncs)
        .where(and(eq(rncs.userUid, uid), eq(rncs.projectId, projectKey)));
      await tx
        .delete(services)
        .where(and(eq(services.userUid, uid), eq(services.projectId, projectKey)));
      await tx
        .delete(measurementBulletins)
        .where(
          and(
            eq(measurementBulletins.userUid, uid),
            eq(measurementBulletins.projectId, projectKey)
          )
        );
      await tx
        .delete(chatMessages)
        .where(and(eq(chatMessages.userUid, uid), eq(chatMessages.projectId, projectKey)));
      await tx
        .delete(projects)
        .where(and(eq(projects.userUid, uid), eq(projects.projectKey, projectKey)));
    });
  } catch (error) {
    if (error instanceof DomainError) {
      throw error;
    }
    console.error('Failed to delete project:', error);
    throw new Error('Não foi possível excluir a obra.', { cause: error });
  }
}

export async function getUserWorkspace(
  uid: string,
  email: string,
  displayName?: string,
  requestedProjectId?: string
): Promise<FieldWorkspaceState> {
  try {
    await getOrCreateUser(uid, email, displayName);

    let allUserProjects = await db
      .select()
      .from(projects)
      .where(eq(projects.userUid, uid))
      .orderBy(asc(projects.id));

    if (allUserProjects.length === 0) {
      await seedInitialWorkspaceForUser(uid, DEFAULT_PROJECT_ID);
      allUserProjects = await db
        .select()
        .from(projects)
        .where(eq(projects.userUid, uid))
        .orderBy(asc(projects.id));
    }

    const projectRow =
      (requestedProjectId
        ? allUserProjects.find((p) => p.projectKey === requestedProjectId)
        : undefined) ?? allUserProjects[0];

    const projectId = projectRow?.projectKey ?? DEFAULT_PROJECT_ID;

    const [serviceRows, logRows, rncRows, bulletinRows] = await Promise.all([
      db
        .select()
        .from(services)
        .where(and(eq(services.userUid, uid), eq(services.projectId, projectId)))
        .orderBy(asc(services.codigo)),
      db
        .select()
        .from(dailyLogs)
        .where(and(eq(dailyLogs.userUid, uid), eq(dailyLogs.projectId, projectId))),
      db
        .select()
        .from(rncs)
        .where(and(eq(rncs.userUid, uid), eq(rncs.projectId, projectId))),
      db
        .select()
        .from(measurementBulletins)
        .where(
          and(
            eq(measurementBulletins.userUid, uid),
            eq(measurementBulletins.projectId, projectId)
          )
        )
        .orderBy(desc(measurementBulletins.dataFechamento), desc(measurementBulletins.createdAt)),
    ]);

    let plannedCurve: PlannedCurvePoint[] = INITIAL_WORKSPACE_STATE.plannedCurve;
    if (projectRow?.plannedCurveJson) {
      try {
        plannedCurve = JSON.parse(projectRow.plannedCurveJson) as PlannedCurvePoint[];
      } catch {
        plannedCurve = INITIAL_WORKSPACE_STATE.plannedCurve;
      }
    }

    let catalogs: ProjectCatalogs = DEFAULT_PROJECT_CATALOGS;
    if (projectRow?.catalogsJson) {
      try {
        const parsed = JSON.parse(projectRow.catalogsJson) as Partial<ProjectCatalogs>;
        catalogs = {
          nucleos: Array.isArray(parsed.nucleos) ? parsed.nucleos : DEFAULT_PROJECT_CATALOGS.nucleos,
          equipes: Array.isArray(parsed.equipes) ? parsed.equipes : DEFAULT_PROJECT_CATALOGS.equipes,
          normas: Array.isArray(parsed.normas) ? parsed.normas : DEFAULT_PROJECT_CATALOGS.normas,
          categorias: Array.isArray(parsed.categorias)
            ? parsed.categorias
            : DEFAULT_PROJECT_CATALOGS.categorias,
          unidades: Array.isArray(parsed.unidades)
            ? parsed.unidades
            : DEFAULT_PROJECT_CATALOGS.unidades,
        };
      } catch {
        catalogs = DEFAULT_PROJECT_CATALOGS;
      }
    }

    return {
      projectId,
      config: projectRow
        ? {
            nomeObra: projectRow.nomeObra,
            numeroContrato: projectRow.numeroContrato,
            contratante: projectRow.contratante,
            localizacao: projectRow.localizacao,
            responsavelTecnico: projectRow.responsavelTecnico,
            cargoResponsavel: projectRow.cargoResponsavel,
            registroConselho: projectRow.registroConselho,
            boletimAtual: projectRow.boletimAtual,
            dataInicio: projectRow.dataInicio,
            dataPrevistaFim: projectRow.dataPrevistaFim,
            latitude: projectRow.latitude ?? undefined,
            longitude: projectRow.longitude ?? undefined,
          }
        : INITIAL_WORKSPACE_STATE.config,
      catalogs,
      services: serviceRows.map((s) => ({
        id: s.id,
        codigo: s.codigo,
        nucleo: s.nucleo,
        descricao: s.descricao,
        unidade: s.unidade,
        qtdContratada: s.qtdContratada,
        precoUnitario: s.precoUnitario,
        categoria: s.categoria,
      })),
      logs: logRows.map((l) => ({
        id: l.id,
        data: l.data,
        nucleo: l.nucleo,
        equipe: l.equipe,
        servicoId: l.servicoId,
        quantidadeExecutada: l.quantidadeExecutada,
        efetivo: l.efetivo,
        clima: l.clima as WeatherCondition,
        observacoes: l.observacoes,
        statusConferencia: l.statusConferencia as VerificationStatus,
        boletimFechadoId: l.boletimFechadoId ?? undefined,
        boletimFechadoCodigo: l.boletimFechadoCodigo ?? undefined,
        fotoUrl: l.fotoUrl ?? undefined,
        fotoLegenda: l.fotoLegenda ?? undefined,
        latitude: l.latitude ?? undefined,
        longitude: l.longitude ?? undefined,
      })),
      rncs: rncRows.map((r) => ({
        id: r.id,
        codigo: r.codigo,
        dataRegistro: r.dataRegistro,
        nucleo: r.nucleo,
        localExato: r.localExato,
        equipeResponsavel: r.equipeResponsavel,
        categoria: r.categoria as RncCategory,
        normaReferencia: r.normaReferencia,
        severidade: r.severidade as RncSeverity,
        status: r.status as RncStatus,
        descricao: r.descricao,
        acaoCorretiva: r.acaoCorretiva,
        responsavelAcao: r.responsavelAcao,
        prazo: r.prazo,
        dataEncerramento: r.dataEncerramento ?? undefined,
        fotoUrl: r.fotoUrl ?? undefined,
        fotoLegenda: r.fotoLegenda ?? undefined,
        fotoCorrecaoUrl: r.fotoCorrecaoUrl ?? undefined,
        fotoCorrecaoLegenda: r.fotoCorrecaoLegenda ?? undefined,
        latitude: r.latitude ?? undefined,
        longitude: r.longitude ?? undefined,
      })),
      bulletins: bulletinRows.map((b) => {
        let itensSnapshot: MeasurementBulletinItemSnapshot[] = [];
        try {
          itensSnapshot = JSON.parse(b.snapshotJson) as MeasurementBulletinItemSnapshot[];
        } catch {
          itensSnapshot = [];
        }
        return {
          id: b.id,
          codigo: b.codigo,
          periodoLabel: b.periodoLabel,
          dataFechamento: b.dataFechamento,
          observacoes: b.observacoes,
          valorAnterior: b.valorAnterior,
          valorPeriodo: b.valorPeriodo,
          valorAcumulado: b.valorAcumulado,
          itensSnapshot,
        };
      }),
      plannedCurve,
    };
  } catch (error) {
    console.error('Failed to load workspace from PostgreSQL:', error);
    throw new Error('Não foi possível carregar os dados da obra.', { cause: error });
  }
}

export async function updateProjectConfigForUser(
  uid: string,
  projectId: string,
  cfg: ProjectConfig
): Promise<void> {
  try {
    await db
      .update(projects)
      .set({
        nomeObra: cfg.nomeObra,
        numeroContrato: cfg.numeroContrato,
        contratante: cfg.contratante,
        localizacao: cfg.localizacao,
        responsavelTecnico: cfg.responsavelTecnico,
        cargoResponsavel: cfg.cargoResponsavel,
        registroConselho: cfg.registroConselho,
        boletimAtual: cfg.boletimAtual,
        dataInicio: cfg.dataInicio,
        dataPrevistaFim: cfg.dataPrevistaFim,
        latitude: cfg.latitude ?? null,
        longitude: cfg.longitude ?? null,
        updatedAt: new Date(),
      })
      .where(and(eq(projects.userUid, uid), eq(projects.projectKey, projectId)));
  } catch (error) {
    console.error('Failed to update project config:', error);
    throw new Error('Não foi possível atualizar os dados do contrato.', { cause: error });
  }
}

export async function updateProjectCatalogsForUser(
  uid: string,
  projectId: string,
  catalogs: ProjectCatalogs,
  renames?: CatalogRenameBatch
): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      await tx
        .update(projects)
        .set({
          catalogsJson: JSON.stringify(catalogs),
          updatedAt: new Date(),
        })
        .where(and(eq(projects.userUid, uid), eq(projects.projectKey, projectId)));

      if (renames?.nucleo && renames.nucleo.from !== renames.nucleo.to) {
        const { from, to } = renames.nucleo;
        await tx
          .update(services)
          .set({ nucleo: to })
          .where(
            and(
              eq(services.userUid, uid),
              eq(services.projectId, projectId),
              eq(services.nucleo, from)
            )
          );
        await tx
          .update(dailyLogs)
          .set({ nucleo: to })
          .where(
            and(
              eq(dailyLogs.userUid, uid),
              eq(dailyLogs.projectId, projectId),
              eq(dailyLogs.nucleo, from)
            )
          );
        await tx
          .update(rncs)
          .set({ nucleo: to })
          .where(
            and(
              eq(rncs.userUid, uid),
              eq(rncs.projectId, projectId),
              eq(rncs.nucleo, from)
            )
          );
      }

      if (renames?.equipe && renames.equipe.from !== renames.equipe.to) {
        const { from, to } = renames.equipe;
        await tx
          .update(dailyLogs)
          .set({ equipe: to })
          .where(
            and(
              eq(dailyLogs.userUid, uid),
              eq(dailyLogs.projectId, projectId),
              eq(dailyLogs.equipe, from)
            )
          );
        await tx
          .update(rncs)
          .set({ equipeResponsavel: to })
          .where(
            and(
              eq(rncs.userUid, uid),
              eq(rncs.projectId, projectId),
              eq(rncs.equipeResponsavel, from)
            )
          );
      }
    });
  } catch (error) {
    console.error('Failed to update project catalogs:', error);
    throw new Error('Não foi possível salvar os cadastros da obra.', { cause: error });
  }
}

export async function updateProjectPlannedCurveForUser(
  uid: string,
  projectId: string,
  plannedCurve: PlannedCurvePoint[]
): Promise<void> {
  try {
    await db
      .update(projects)
      .set({
        plannedCurveJson: JSON.stringify(plannedCurve),
        updatedAt: new Date(),
      })
      .where(and(eq(projects.userUid, uid), eq(projects.projectKey, projectId)));
  } catch (error) {
    console.error('Failed to update planned curve:', error);
    throw new Error('Não foi possível salvar a Curva S da obra.', { cause: error });
  }
}

export async function batchUpsertServicesForUser(
  uid: string,
  projectId: string,
  items: ServiceItem[]
): Promise<number> {
  if (items.length === 0) return 0;
  try {
    await db.transaction(async (tx) => {
      for (const item of items) {
        await tx
          .insert(services)
          .values({
            id: item.id,
            userUid: uid,
            projectId,
            codigo: item.codigo,
            nucleo: item.nucleo,
            descricao: item.descricao,
            unidade: item.unidade,
            qtdContratada: item.qtdContratada,
            precoUnitario: item.precoUnitario,
            categoria: item.categoria,
          })
          .onConflictDoUpdate({
            target: services.id,
            set: {
              codigo: item.codigo,
              nucleo: item.nucleo,
              descricao: item.descricao,
              unidade: item.unidade,
              qtdContratada: item.qtdContratada,
              precoUnitario: item.precoUnitario,
              categoria: item.categoria,
            },
            setWhere: and(eq(services.userUid, uid), eq(services.projectId, projectId)),
          });
      }
    });
    return items.length;
  } catch (error) {
    console.error('Failed to batch import services:', error);
    throw new Error('Não foi possível importar os itens da planilha.', { cause: error });
  }
}

export async function upsertServiceForUser(
  uid: string,
  projectId: string,
  item: ServiceItem
): Promise<void> {
  try {
    await db
      .insert(services)
      .values({
        id: item.id,
        userUid: uid,
        projectId,
        codigo: item.codigo,
        nucleo: item.nucleo,
        descricao: item.descricao,
        unidade: item.unidade,
        qtdContratada: item.qtdContratada,
        precoUnitario: item.precoUnitario,
        categoria: item.categoria,
      })
      .onConflictDoUpdate({
        target: services.id,
        set: {
          codigo: item.codigo,
          nucleo: item.nucleo,
          descricao: item.descricao,
          unidade: item.unidade,
          qtdContratada: item.qtdContratada,
          precoUnitario: item.precoUnitario,
          categoria: item.categoria,
        },
        setWhere: and(eq(services.userUid, uid), eq(services.projectId, projectId)),
      });
  } catch (error) {
    console.error('Failed to upsert service:', error);
    throw new Error('Não foi possível salvar o item da planilha.', { cause: error });
  }
}

export async function deleteServiceForUser(
  uid: string,
  projectId: string,
  id: string
): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      const linkedLogs = await tx
        .select({ id: dailyLogs.id })
        .from(dailyLogs)
        .where(
          and(
            eq(dailyLogs.userUid, uid),
            eq(dailyLogs.projectId, projectId),
            eq(dailyLogs.servicoId, id)
          )
        );

      if (linkedLogs.length > 0) {
        throw new DomainError(
          409,
          `Não é possível excluir este serviço: existem ${linkedLogs.length} apontamento(s) vinculado(s) no Diário de Obra.`
        );
      }

      await tx
        .delete(services)
        .where(and(eq(services.id, id), eq(services.userUid, uid), eq(services.projectId, projectId)));
    });
  } catch (error) {
    if (error instanceof DomainError) {
      throw error;
    }
    console.error('Failed to delete service:', error);
    throw new Error('Não foi possível excluir o item da planilha.', { cause: error });
  }
}

export async function upsertDailyLogForUser(
  uid: string,
  projectId: string,
  entry: DailyLogEntry
): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      const existing = await tx
        .select({ id: dailyLogs.id, boletimFechadoId: dailyLogs.boletimFechadoId })
        .from(dailyLogs)
        .where(
          and(
            eq(dailyLogs.id, entry.id),
            eq(dailyLogs.userUid, uid),
            eq(dailyLogs.projectId, projectId)
          )
        );

      if (existing.length > 0 && existing[0].boletimFechadoId) {
        throw new DomainError(
          409,
          'Este apontamento pertence a um boletim de medição já fechado e está bloqueado para edição.'
        );
      }

      await tx
        .insert(dailyLogs)
        .values({
          id: entry.id,
          userUid: uid,
          projectId,
          data: entry.data,
          nucleo: entry.nucleo,
          equipe: entry.equipe,
          servicoId: entry.servicoId,
          quantidadeExecutada: entry.quantidadeExecutada,
          efetivo: entry.efetivo,
          clima: entry.clima,
          observacoes: entry.observacoes,
          statusConferencia: entry.statusConferencia,
          boletimFechadoId: null,
          boletimFechadoCodigo: null,
          fotoUrl: entry.fotoUrl ?? null,
          fotoLegenda: entry.fotoLegenda ?? null,
          latitude: entry.latitude ?? null,
          longitude: entry.longitude ?? null,
        })
        .onConflictDoUpdate({
          target: dailyLogs.id,
          set: {
            data: entry.data,
            nucleo: entry.nucleo,
            equipe: entry.equipe,
            servicoId: entry.servicoId,
            quantidadeExecutada: entry.quantidadeExecutada,
            efetivo: entry.efetivo,
            clima: entry.clima,
            observacoes: entry.observacoes,
            statusConferencia: entry.statusConferencia,
            fotoUrl: entry.fotoUrl ?? null,
            fotoLegenda: entry.fotoLegenda ?? null,
            latitude: entry.latitude ?? null,
            longitude: entry.longitude ?? null,
          },
          setWhere: and(
            eq(dailyLogs.userUid, uid),
            eq(dailyLogs.projectId, projectId),
            isNull(dailyLogs.boletimFechadoId)
          ),
        });
    });
  } catch (error) {
    if (error instanceof DomainError) {
      throw error;
    }
    console.error('Failed to upsert daily log:', error);
    throw new Error('Não foi possível salvar o apontamento diário.', { cause: error });
  }
}

export async function deleteDailyLogForUser(
  uid: string,
  projectId: string,
  id: string
): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      const existing = await tx
        .select({ id: dailyLogs.id, boletimFechadoId: dailyLogs.boletimFechadoId })
        .from(dailyLogs)
        .where(
          and(eq(dailyLogs.id, id), eq(dailyLogs.userUid, uid), eq(dailyLogs.projectId, projectId))
        );

      if (existing.length > 0 && existing[0].boletimFechadoId) {
        throw new DomainError(
          409,
          'Este apontamento pertence a um boletim de medição já fechado e não pode ser excluído.'
        );
      }

      await tx
        .delete(dailyLogs)
        .where(
          and(
            eq(dailyLogs.id, id),
            eq(dailyLogs.userUid, uid),
            eq(dailyLogs.projectId, projectId),
            isNull(dailyLogs.boletimFechadoId)
          )
        );
    });
  } catch (error) {
    if (error instanceof DomainError) {
      throw error;
    }
    console.error('Failed to delete daily log:', error);
    throw new Error('Não foi possível excluir o apontamento.', { cause: error });
  }
}

export async function upsertRncForUser(
  uid: string,
  projectId: string,
  record: RncRecord
): Promise<void> {
  try {
    await db
      .insert(rncs)
      .values({
        id: record.id,
        userUid: uid,
        projectId,
        codigo: record.codigo,
        dataRegistro: record.dataRegistro,
        nucleo: record.nucleo,
        localExato: record.localExato,
        equipeResponsavel: record.equipeResponsavel,
        categoria: record.categoria,
        normaReferencia: record.normaReferencia,
        severidade: record.severidade,
        status: record.status,
        descricao: record.descricao,
        acaoCorretiva: record.acaoCorretiva,
        responsavelAcao: record.responsavelAcao,
        prazo: record.prazo,
        dataEncerramento: record.dataEncerramento ?? null,
        fotoUrl: record.fotoUrl ?? null,
        fotoLegenda: record.fotoLegenda ?? null,
        fotoCorrecaoUrl: record.fotoCorrecaoUrl ?? null,
        fotoCorrecaoLegenda: record.fotoCorrecaoLegenda ?? null,
        latitude: record.latitude ?? null,
        longitude: record.longitude ?? null,
      })
      .onConflictDoUpdate({
        target: rncs.id,
        set: {
          codigo: record.codigo,
          dataRegistro: record.dataRegistro,
          nucleo: record.nucleo,
          localExato: record.localExato,
          equipeResponsavel: record.equipeResponsavel,
          categoria: record.categoria,
          normaReferencia: record.normaReferencia,
          severidade: record.severidade,
          status: record.status,
          descricao: record.descricao,
          acaoCorretiva: record.acaoCorretiva,
          responsavelAcao: record.responsavelAcao,
          prazo: record.prazo,
          dataEncerramento: record.dataEncerramento ?? null,
          fotoUrl: record.fotoUrl ?? null,
          fotoLegenda: record.fotoLegenda ?? null,
          fotoCorrecaoUrl: record.fotoCorrecaoUrl ?? null,
          fotoCorrecaoLegenda: record.fotoCorrecaoLegenda ?? null,
          latitude: record.latitude ?? null,
          longitude: record.longitude ?? null,
        },
        setWhere: and(eq(rncs.userUid, uid), eq(rncs.projectId, projectId)),
      });
  } catch (error) {
    console.error('Failed to upsert RNC:', error);
    throw new Error('Não foi possível salvar a RNC.', { cause: error });
  }
}

export async function deleteRncForUser(
  uid: string,
  projectId: string,
  id: string
): Promise<void> {
  try {
    await db
      .delete(rncs)
      .where(and(eq(rncs.id, id), eq(rncs.userUid, uid), eq(rncs.projectId, projectId)));
  } catch (error) {
    console.error('Failed to delete RNC:', error);
    throw new Error('Não foi possível excluir a RNC.', { cause: error });
  }
}

export async function closeMeasurementBulletinForUser(
  uid: string,
  projectId: string,
  bulletinInput: Pick<
    MeasurementBulletin,
    'id' | 'codigo' | 'periodoLabel' | 'dataFechamento' | 'observacoes'
  >,
  proximoBoletim: string
): Promise<MeasurementBulletin> {
  try {
    return await db.transaction(async (tx) => {
      const [serviceRows, logRows] = await Promise.all([
        tx
          .select()
          .from(services)
          .where(and(eq(services.userUid, uid), eq(services.projectId, projectId)))
          .orderBy(asc(services.codigo)),
        tx
          .select()
          .from(dailyLogs)
          .where(and(eq(dailyLogs.userUid, uid), eq(dailyLogs.projectId, projectId))),
      ]);

      const openLogs = logRows.filter((l) => !l.boletimFechadoId);
      if (openLogs.length === 0) {
        throw new DomainError(
          400,
          'Não existem apontamentos em aberto para encerrar um novo boletim de medição.'
        );
      }

      let valorAnterior = 0;
      let valorPeriodo = 0;
      let valorAcumulado = 0;
      const itensSnapshot: MeasurementBulletinItemSnapshot[] = [];

      for (const srv of serviceRows) {
        const srvLogs = logRows.filter((l) => l.servicoId === srv.id);
        const qtdAnterior = srvLogs
          .filter((l) => Boolean(l.boletimFechadoId))
          .reduce((acc, l) => acc + l.quantidadeExecutada, 0);
        const qtdPeriodo = srvLogs
          .filter((l) => !l.boletimFechadoId)
          .reduce((acc, l) => acc + l.quantidadeExecutada, 0);
        const qtdAcumulada = qtdAnterior + qtdPeriodo;

        const vAnt = qtdAnterior * srv.precoUnitario;
        const vPer = qtdPeriodo * srv.precoUnitario;
        const vAcum = qtdAcumulada * srv.precoUnitario;

        valorAnterior += vAnt;
        valorPeriodo += vPer;
        valorAcumulado += vAcum;

        if (qtdPeriodo > 0 || qtdAcumulada > 0) {
          itensSnapshot.push({
            servicoId: srv.id,
            codigo: srv.codigo,
            descricao: srv.descricao,
            unidade: srv.unidade,
            nucleo: srv.nucleo,
            qtdContratada: srv.qtdContratada,
            precoUnitario: srv.precoUnitario,
            qtdAnterior: Number(qtdAnterior.toFixed(4)),
            qtdPeriodo: Number(qtdPeriodo.toFixed(4)),
            qtdAcumulada: Number(qtdAcumulada.toFixed(4)),
            valorPeriodo: Number(vPer.toFixed(2)),
            valorAcumulado: Number(vAcum.toFixed(2)),
          });
        }
      }

      const authoritativeBulletin: MeasurementBulletin = {
        id: bulletinInput.id,
        codigo: bulletinInput.codigo,
        periodoLabel: bulletinInput.periodoLabel,
        dataFechamento: bulletinInput.dataFechamento,
        observacoes:
          bulletinInput.observacoes ||
          `Fechamento consolidado de ${openLogs.length} apontamento(s) do período.`,
        valorAnterior: Number(valorAnterior.toFixed(2)),
        valorPeriodo: Number(valorPeriodo.toFixed(2)),
        valorAcumulado: Number(valorAcumulado.toFixed(2)),
        itensSnapshot,
      };

      await tx.insert(measurementBulletins).values({
        id: authoritativeBulletin.id,
        userUid: uid,
        projectId,
        codigo: authoritativeBulletin.codigo,
        periodoLabel: authoritativeBulletin.periodoLabel,
        dataFechamento: authoritativeBulletin.dataFechamento,
        observacoes: authoritativeBulletin.observacoes,
        valorAnterior: authoritativeBulletin.valorAnterior,
        valorPeriodo: authoritativeBulletin.valorPeriodo,
        valorAcumulado: authoritativeBulletin.valorAcumulado,
        snapshotJson: JSON.stringify(authoritativeBulletin.itensSnapshot),
      });

      await tx
        .update(dailyLogs)
        .set({
          boletimFechadoId: authoritativeBulletin.id,
          boletimFechadoCodigo: authoritativeBulletin.codigo,
        })
        .where(
          and(
            eq(dailyLogs.userUid, uid),
            eq(dailyLogs.projectId, projectId),
            isNull(dailyLogs.boletimFechadoId)
          )
        );

      await tx
        .update(projects)
        .set({
          boletimAtual: proximoBoletim,
          updatedAt: new Date(),
        })
        .where(and(eq(projects.userUid, uid), eq(projects.projectKey, projectId)));

      return authoritativeBulletin;
    });
  } catch (error) {
    if (error instanceof DomainError) {
      throw error;
    }
    console.error('Failed to close measurement bulletin:', error);
    throw new Error('Não foi possível fechar o boletim de medição.', { cause: error });
  }
}

export async function replaceFullWorkspaceForUser(
  uid: string,
  projectId: string,
  nextState: FieldWorkspaceState
): Promise<void> {
  try {
    await db.transaction(async (tx) => {
      await tx
        .delete(dailyLogs)
        .where(and(eq(dailyLogs.userUid, uid), eq(dailyLogs.projectId, projectId)));
      await tx.delete(rncs).where(and(eq(rncs.userUid, uid), eq(rncs.projectId, projectId)));
      await tx
        .delete(services)
        .where(and(eq(services.userUid, uid), eq(services.projectId, projectId)));
      await tx
        .delete(measurementBulletins)
        .where(
          and(eq(measurementBulletins.userUid, uid), eq(measurementBulletins.projectId, projectId))
        );

      const cfg = nextState.config;
      const curveToSave =
        Array.isArray(nextState.plannedCurve) && nextState.plannedCurve.length > 0
          ? nextState.plannedCurve
          : generatePlannedCurve(cfg.dataInicio, cfg.dataPrevistaFim);

      await tx
        .insert(projects)
        .values({
          projectKey: projectId,
          userUid: uid,
          nomeObra: cfg.nomeObra,
          numeroContrato: cfg.numeroContrato,
          contratante: cfg.contratante,
          localizacao: cfg.localizacao,
          responsavelTecnico: cfg.responsavelTecnico,
          cargoResponsavel: cfg.cargoResponsavel,
          registroConselho: cfg.registroConselho,
          boletimAtual: cfg.boletimAtual,
          dataInicio: cfg.dataInicio,
          dataPrevistaFim: cfg.dataPrevistaFim,
          latitude: cfg.latitude ?? null,
          longitude: cfg.longitude ?? null,
          plannedCurveJson: JSON.stringify(curveToSave),
          catalogsJson: JSON.stringify(nextState.catalogs ?? DEFAULT_PROJECT_CATALOGS),
        })
        .onConflictDoUpdate({
          target: [projects.userUid, projects.projectKey],
          set: {
            nomeObra: cfg.nomeObra,
            numeroContrato: cfg.numeroContrato,
            contratante: cfg.contratante,
            localizacao: cfg.localizacao,
            responsavelTecnico: cfg.responsavelTecnico,
            cargoResponsavel: cfg.cargoResponsavel,
            registroConselho: cfg.registroConselho,
            boletimAtual: cfg.boletimAtual,
            dataInicio: cfg.dataInicio,
            dataPrevistaFim: cfg.dataPrevistaFim,
            latitude: cfg.latitude ?? null,
            longitude: cfg.longitude ?? null,
            plannedCurveJson: JSON.stringify(curveToSave),
            catalogsJson: JSON.stringify(nextState.catalogs ?? DEFAULT_PROJECT_CATALOGS),
            updatedAt: new Date(),
          },
        });

      const uidPrefix = `${uid.slice(0, 8)}-${Date.now().toString(36)}`;
      const idMap = new Map<string, string>();
      const bulletinIdMap = new Map<string, string>();

      if (nextState.services.length > 0) {
        await tx.insert(services).values(
          nextState.services.map((s, idx) => {
            const newId = `${uidPrefix}-s${idx}`;
            idMap.set(s.id, newId);
            return {
              id: newId,
              userUid: uid,
              projectId,
              codigo: s.codigo,
              nucleo: s.nucleo,
              descricao: s.descricao,
              unidade: s.unidade,
              qtdContratada: s.qtdContratada,
              precoUnitario: s.precoUnitario,
              categoria: s.categoria,
            };
          })
        );
      }

      const incomingBulletins = Array.isArray(nextState.bulletins) ? nextState.bulletins : [];
      if (incomingBulletins.length > 0) {
        await tx.insert(measurementBulletins).values(
          incomingBulletins.map((b, idx) => {
            const newId = `${uidPrefix}-b${idx}`;
            bulletinIdMap.set(b.id, newId);
            const mappedItems = (b.itensSnapshot ?? []).map((item) => ({
              ...item,
              servicoId: idMap.get(item.servicoId) ?? item.servicoId,
            }));
            return {
              id: newId,
              userUid: uid,
              projectId,
              codigo: b.codigo,
              periodoLabel: b.periodoLabel,
              dataFechamento: b.dataFechamento,
              observacoes: b.observacoes,
              valorAnterior: b.valorAnterior,
              valorPeriodo: b.valorPeriodo,
              valorAcumulado: b.valorAcumulado,
              snapshotJson: JSON.stringify(mappedItems),
            };
          })
        );
      }

      if (nextState.logs.length > 0) {
        await tx.insert(dailyLogs).values(
          nextState.logs.map((l, idx) => ({
            id: `${uidPrefix}-l${idx}`,
            userUid: uid,
            projectId,
            data: l.data,
            nucleo: l.nucleo,
            equipe: l.equipe,
            servicoId: idMap.get(l.servicoId) ?? l.servicoId,
            quantidadeExecutada: l.quantidadeExecutada,
            efetivo: l.efetivo,
            clima: l.clima,
            observacoes: l.observacoes,
            statusConferencia: l.statusConferencia,
            boletimFechadoId: l.boletimFechadoId
              ? bulletinIdMap.get(l.boletimFechadoId) ?? l.boletimFechadoId
              : null,
            boletimFechadoCodigo: l.boletimFechadoCodigo ?? null,
            fotoUrl: l.fotoUrl ?? null,
            fotoLegenda: l.fotoLegenda ?? null,
            latitude: l.latitude ?? null,
            longitude: l.longitude ?? null,
          }))
        );
      }

      if (nextState.rncs.length > 0) {
        await tx.insert(rncs).values(
          nextState.rncs.map((r, idx) => ({
            id: `${uidPrefix}-r${idx}`,
            userUid: uid,
            projectId,
            codigo: r.codigo,
            dataRegistro: r.dataRegistro,
            nucleo: r.nucleo,
            localExato: r.localExato,
            equipeResponsavel: r.equipeResponsavel,
            categoria: r.categoria,
            normaReferencia: r.normaReferencia,
            severidade: r.severidade,
            status: r.status,
            descricao: r.descricao,
            acaoCorretiva: r.acaoCorretiva,
            responsavelAcao: r.responsavelAcao,
            prazo: r.prazo,
            dataEncerramento: r.dataEncerramento ?? null,
            fotoUrl: r.fotoUrl ?? null,
            fotoLegenda: r.fotoLegenda ?? null,
            fotoCorrecaoUrl: r.fotoCorrecaoUrl ?? null,
            fotoCorrecaoLegenda: r.fotoCorrecaoLegenda ?? null,
            latitude: r.latitude ?? null,
            longitude: r.longitude ?? null,
          }))
        );
      }
    });
  } catch (error) {
    console.error('Failed to replace workspace:', error);
    throw new Error('Não foi possível importar ou restaurar os dados.', { cause: error });
  }
}

export async function getChatHistoryForUser(uid: string, projectId = DEFAULT_PROJECT_ID) {
  try {
    return await db
      .select()
      .from(chatMessages)
      .where(and(eq(chatMessages.userUid, uid), eq(chatMessages.projectId, projectId)))
      .orderBy(asc(chatMessages.id));
  } catch (error) {
    console.error('Failed to load chat history:', error);
    throw new Error('Não foi possível carregar o histórico de conversas.', { cause: error });
  }
}

export async function appendChatMessagesForUser(
  uid: string,
  projectId: string,
  userContent: string,
  modelContent: string,
  modelUsed: string
) {
  try {
    await db.insert(chatMessages).values([
      { userUid: uid, projectId, role: 'user', content: userContent, modelUsed },
      { userUid: uid, projectId, role: 'model', content: modelContent, modelUsed },
    ]);
  } catch (error) {
    console.error('Failed to save chat messages:', error);
    throw new Error('Não foi possível salvar a conversa.', { cause: error });
  }
}

export async function clearChatHistoryForUser(uid: string, projectId = DEFAULT_PROJECT_ID) {
  try {
    await db
      .delete(chatMessages)
      .where(and(eq(chatMessages.userUid, uid), eq(chatMessages.projectId, projectId)));
  } catch (error) {
    console.error('Failed to clear chat history:', error);
    throw new Error('Não foi possível limpar o histórico.', { cause: error });
  }
}
