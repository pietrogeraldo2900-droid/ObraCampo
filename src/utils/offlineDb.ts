import { FieldWorkspaceState, ProjectSummary } from '../types/field';

const DB_NAME = 'obracampo_offline_cache_v1';
const DB_VERSION = 1;
const STORE_NAME = 'kv';

function openCacheDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openCacheDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSet<T>(key: string, value: T): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export interface CachedUserSnapshot {
  projects: ProjectSummary[];
  workspace: FieldWorkspaceState;
  updatedAt: number;
}

export async function saveCachedProjectsForUser(
  uid: string,
  projects: ProjectSummary[]
): Promise<void> {
  await idbSet(`projects:${uid}`, { projects, updatedAt: Date.now() });
}

export async function saveCachedWorkspaceForUser(
  uid: string,
  workspace: FieldWorkspaceState
): Promise<void> {
  await Promise.all([
    idbSet(`workspace:${uid}:${workspace.projectId}`, { workspace, updatedAt: Date.now() }),
    idbSet(`lastProject:${uid}`, workspace.projectId),
  ]);
}

export async function loadCachedWorkspaceForUser(
  uid: string,
  requestedProjectId?: string
): Promise<CachedUserSnapshot | null> {
  const [projectsEntry, lastProjectId] = await Promise.all([
    idbGet<{ projects: ProjectSummary[]; updatedAt: number }>(`projects:${uid}`),
    idbGet<string>(`lastProject:${uid}`),
  ]);

  const targetId = requestedProjectId || lastProjectId || projectsEntry?.projects?.[0]?.id;
  if (!targetId) return null;

  const wsEntry = await idbGet<{ workspace: FieldWorkspaceState; updatedAt: number }>(
    `workspace:${uid}:${targetId}`
  );
  if (!wsEntry?.workspace) return null;

  const projects =
    projectsEntry?.projects && projectsEntry.projects.length > 0
      ? projectsEntry.projects
      : [
          {
            id: wsEntry.workspace.projectId,
            nomeObra: wsEntry.workspace.config.nomeObra,
            numeroContrato: wsEntry.workspace.config.numeroContrato,
            contratante: wsEntry.workspace.config.contratante,
            localizacao: wsEntry.workspace.config.localizacao,
            boletimAtual: wsEntry.workspace.config.boletimAtual,
          },
        ];

  return {
    projects,
    workspace: wsEntry.workspace,
    updatedAt: wsEntry.updatedAt,
  };
}
