import { relations } from 'drizzle-orm';
import {
  doublePrecision,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  uid: text('uid').primaryKey(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const projects = pgTable(
  'projects',
  {
    id: serial('id').primaryKey(),
    projectKey: text('project_key').notNull().default('proj-principal'),
    userUid: text('user_uid')
      .references(() => users.uid, { onDelete: 'cascade' })
      .notNull(),
    nomeObra: text('nome_obra').notNull(),
    numeroContrato: text('numero_contrato').notNull(),
    contratante: text('contratante').notNull(),
    localizacao: text('localizacao').notNull(),
    responsavelTecnico: text('responsavel_tecnico').notNull(),
    cargoResponsavel: text('cargo_responsavel').notNull(),
    registroConselho: text('registro_conselho').notNull(),
    boletimAtual: text('boletim_atual').notNull(),
    dataInicio: text('data_inicio').notNull(),
    dataPrevistaFim: text('data_prevista_fim').notNull(),
    latitude: doublePrecision('latitude'),
    longitude: doublePrecision('longitude'),
    plannedCurveJson: text('planned_curve_json').notNull(),
    catalogsJson: text('catalogs_json'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('projects_user_project_key_idx').on(table.userUid, table.projectKey)]
);

export const services = pgTable('services', {
  id: text('id').primaryKey(),
  userUid: text('user_uid')
    .references(() => users.uid, { onDelete: 'cascade' })
    .notNull(),
  projectId: text('project_id').notNull().default('proj-principal'),
  codigo: text('codigo').notNull(),
  nucleo: text('nucleo').notNull(),
  descricao: text('descricao').notNull(),
  unidade: text('unidade').notNull(),
  qtdContratada: doublePrecision('qtd_contratada').notNull(),
  precoUnitario: doublePrecision('preco_unitario').notNull(),
  categoria: text('categoria').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const dailyLogs = pgTable('daily_logs', {
  id: text('id').primaryKey(),
  userUid: text('user_uid')
    .references(() => users.uid, { onDelete: 'cascade' })
    .notNull(),
  projectId: text('project_id').notNull().default('proj-principal'),
  data: text('data').notNull(),
  nucleo: text('nucleo').notNull(),
  equipe: text('equipe').notNull(),
  servicoId: text('servico_id').notNull(),
  quantidadeExecutada: doublePrecision('quantidade_executada').notNull(),
  efetivo: integer('efetivo').notNull(),
  clima: text('clima').notNull(),
  observacoes: text('observacoes').notNull(),
  statusConferencia: text('status_conferencia').notNull(),
  boletimFechadoId: text('boletim_fechado_id'),
  boletimFechadoCodigo: text('boletim_fechado_codigo'),
  fotoUrl: text('foto_url'),
  fotoLegenda: text('foto_legenda'),
  latitude: doublePrecision('latitude'),
  longitude: doublePrecision('longitude'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const rncs = pgTable('rncs', {
  id: text('id').primaryKey(),
  userUid: text('user_uid')
    .references(() => users.uid, { onDelete: 'cascade' })
    .notNull(),
  projectId: text('project_id').notNull().default('proj-principal'),
  codigo: text('codigo').notNull(),
  dataRegistro: text('data_registro').notNull(),
  nucleo: text('nucleo').notNull(),
  localExato: text('local_exato').notNull(),
  equipeResponsavel: text('equipe_responsavel').notNull(),
  categoria: text('categoria').notNull(),
  normaReferencia: text('norma_referencia').notNull(),
  severidade: text('severidade').notNull(),
  status: text('status').notNull(),
  descricao: text('descricao').notNull(),
  acaoCorretiva: text('acao_corretiva').notNull(),
  responsavelAcao: text('responsavel_acao').notNull(),
  prazo: text('prazo').notNull(),
  dataEncerramento: text('data_encerramento'),
  fotoUrl: text('foto_url'),
  fotoLegenda: text('foto_legenda'),
  fotoCorrecaoUrl: text('foto_correcao_url'),
  fotoCorrecaoLegenda: text('foto_correcao_legenda'),
  latitude: doublePrecision('latitude'),
  longitude: doublePrecision('longitude'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const measurementBulletins = pgTable('measurement_bulletins', {
  id: text('id').primaryKey(),
  userUid: text('user_uid')
    .references(() => users.uid, { onDelete: 'cascade' })
    .notNull(),
  projectId: text('project_id').notNull().default('proj-principal'),
  codigo: text('codigo').notNull(),
  periodoLabel: text('periodo_label').notNull(),
  dataFechamento: text('data_fechamento').notNull(),
  observacoes: text('observacoes').notNull(),
  valorAnterior: doublePrecision('valor_anterior').notNull(),
  valorPeriodo: doublePrecision('valor_periodo').notNull(),
  valorAcumulado: doublePrecision('valor_acumulado').notNull(),
  snapshotJson: text('snapshot_json').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const chatMessages = pgTable('chat_messages', {
  id: serial('id').primaryKey(),
  userUid: text('user_uid')
    .references(() => users.uid, { onDelete: 'cascade' })
    .notNull(),
  projectId: text('project_id').notNull().default('proj-principal'),
  role: text('role').notNull(),
  content: text('content').notNull(),
  modelUsed: text('model_used').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  projects: many(projects),
  services: many(services),
  dailyLogs: many(dailyLogs),
  rncs: many(rncs),
  measurementBulletins: many(measurementBulletins),
  chatMessages: many(chatMessages),
}));

export const projectsRelations = relations(projects, ({ one }) => ({
  owner: one(users, {
    fields: [projects.userUid],
    references: [users.uid],
  }),
}));

export const servicesRelations = relations(services, ({ one }) => ({
  owner: one(users, {
    fields: [services.userUid],
    references: [users.uid],
  }),
}));

export const dailyLogsRelations = relations(dailyLogs, ({ one }) => ({
  owner: one(users, {
    fields: [dailyLogs.userUid],
    references: [users.uid],
  }),
}));

export const rncsRelations = relations(rncs, ({ one }) => ({
  owner: one(users, {
    fields: [rncs.userUid],
    references: [users.uid],
  }),
}));

export const measurementBulletinsRelations = relations(measurementBulletins, ({ one }) => ({
  owner: one(users, {
    fields: [measurementBulletins.userUid],
    references: [users.uid],
  }),
}));

export const chatMessagesRelations = relations(chatMessages, ({ one }) => ({
  owner: one(users, {
    fields: [chatMessages.userUid],
    references: [users.uid],
  }),
}));
