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
import type {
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
    const defaultCurve: PlannedCurvePoint[] = [
      { semana: 'Mês 1', dataLimite: cfg.dataInicio, previstoPct: 15 },
      { semana: 'Mês 2', dataLimite: cfg.dataInicio, previstoPct: 35 },
      { semana: 'Mês 3', dataLimite: cfg.dataPrevistaFim, previstoPct: 65 },
      { semana: 'Conclusão', dataLimite: cfg.dataPrevistaFim, previstoPct: 100 },
    ];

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
    const existing = await db
      .select({ projectKey: projects.projectKey })
      .from(projects)
      .where(eq(projects.userUid, uid));

    if (existing.length <= 1) {
      throw new Error('Mantenha pelo menos uma obra ativa na conta.');
    }

    await db
      .delete(dailyLogs)
      .where(and(eq(dailyLogs.userUid, uid), eq(dailyLogs.projectId, projectKey)));
    await db
      .delete(rncs)
      .where(and(eq(rncs.userUid, uid), eq(rncs.projectId, projectKey)));
    await db
      .delete(services)
      .where(and(eq(services.userUid, uid), eq(services.projectId, projectKey)));
    await db
      .delete(measurementBulletins)
      .where(
        and(eq(measurementBulletins.userUid, uid), eq(measurementBulletins.projectId, projectKey))
      );
    await db
      .delete(chatMessages)
      .where(and(eq(chatMessages.userUid, uid), eq(chatMessages.projectId, projectKey)));
    await db
      .delete(projects)
      .where(and(eq(projects.userUid, uid), eq(projects.projectKey, projectKey)));
  } catch (error) {
    if (error instanceof Error && error.message.includes('pelo menos uma obra')) {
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
  catalogs: ProjectCatalogs
): Promise<void> {
  try {
    await db
      .update(projects)
      .set({
        catalogsJson: JSON.stringify(catalogs),
        updatedAt: new Date(),
      })
      .where(and(eq(projects.userUid, uid), eq(projects.projectKey, projectId)));
  } catch (error) {
    console.error('Failed to update project catalogs:', error);
    throw new Error('Não foi possível salvar os cadastros da obra.', { cause: error });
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
    await db
      .delete(services)
      .where(and(eq(services.id, id), eq(services.userUid, uid), eq(services.projectId, projectId)));
  } catch (error) {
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
    await db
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
        boletimFechadoId: entry.boletimFechadoId ?? null,
        boletimFechadoCodigo: entry.boletimFechadoCodigo ?? null,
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
          boletimFechadoId: entry.boletimFechadoId ?? null,
          boletimFechadoCodigo: entry.boletimFechadoCodigo ?? null,
        },
        setWhere: and(eq(dailyLogs.userUid, uid), eq(dailyLogs.projectId, projectId)),
      });
  } catch (error) {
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
    await db
      .delete(dailyLogs)
      .where(
        and(eq(dailyLogs.id, id), eq(dailyLogs.userUid, uid), eq(dailyLogs.projectId, projectId))
      );
  } catch (error) {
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
  bulletin: MeasurementBulletin,
  proximoBoletim: string
): Promise<void> {
  try {
    await db.insert(measurementBulletins).values({
      id: bulletin.id,
      userUid: uid,
      projectId,
      codigo: bulletin.codigo,
      periodoLabel: bulletin.periodoLabel,
      dataFechamento: bulletin.dataFechamento,
      observacoes: bulletin.observacoes,
      valorAnterior: bulletin.valorAnterior,
      valorPeriodo: bulletin.valorPeriodo,
      valorAcumulado: bulletin.valorAcumulado,
      snapshotJson: JSON.stringify(bulletin.itensSnapshot),
    });

    await db
      .update(dailyLogs)
      .set({
        boletimFechadoId: bulletin.id,
        boletimFechadoCodigo: bulletin.codigo,
      })
      .where(
        and(
          eq(dailyLogs.userUid, uid),
          eq(dailyLogs.projectId, projectId),
          isNull(dailyLogs.boletimFechadoId)
        )
      );

    await db
      .update(projects)
      .set({
        boletimAtual: proximoBoletim,
        updatedAt: new Date(),
      })
      .where(and(eq(projects.userUid, uid), eq(projects.projectKey, projectId)));
  } catch (error) {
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
    await db
      .delete(dailyLogs)
      .where(and(eq(dailyLogs.userUid, uid), eq(dailyLogs.projectId, projectId)));
    await db.delete(rncs).where(and(eq(rncs.userUid, uid), eq(rncs.projectId, projectId)));
    await db
      .delete(services)
      .where(and(eq(services.userUid, uid), eq(services.projectId, projectId)));
    await db
      .delete(measurementBulletins)
      .where(
        and(eq(measurementBulletins.userUid, uid), eq(measurementBulletins.projectId, projectId))
      );

    const cfg = nextState.config;
    await db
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
        plannedCurveJson: JSON.stringify(nextState.plannedCurve),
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
          plannedCurveJson: JSON.stringify(nextState.plannedCurve),
          catalogsJson: JSON.stringify(nextState.catalogs ?? DEFAULT_PROJECT_CATALOGS),
          updatedAt: new Date(),
        },
      });

    const uidPrefix = `${uid.slice(0, 8)}-${Date.now().toString(36)}`;
    const idMap = new Map<string, string>();
    const bulletinIdMap = new Map<string, string>();

    if (nextState.services.length > 0) {
      await db.insert(services).values(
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
      await db.insert(measurementBulletins).values(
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
      await db.insert(dailyLogs).values(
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
        }))
      );
    }

    if (nextState.rncs.length > 0) {
      await db.insert(rncs).values(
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
          latitude: r.latitude ?? null,
          longitude: r.longitude ?? null,
        }))
      );
    }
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
