import {
  CatalogRenameBatch,
  DailyLogEntry,
  MeasurementBulletin,
  PlannedCurvePoint,
  ProjectCatalogs,
  ProjectConfig,
  RncRecord,
  ServiceItem,
} from '../types/field';
import {
  closeCloudBulletin,
  removeCloudLog,
  removeCloudRnc,
  removeCloudService,
  saveCloudCatalogs,
  saveCloudConfig,
  saveCloudLog,
  saveCloudPlannedCurve,
  saveCloudRnc,
  saveCloudService,
  saveCloudServicesBatch,
} from '../lib/api';

const OFFLINE_QUEUE_KEY = 'obracampo_offline_queue_v1';

export type OfflineMutation =
  | { id: string; projectId: string; kind: 'save_config'; payload: ProjectConfig }
  | {
      id: string;
      projectId: string;
      kind: 'save_catalogs';
      payload: ProjectCatalogs | { catalogs: ProjectCatalogs; renames?: CatalogRenameBatch };
    }
  | { id: string; projectId: string; kind: 'save_curve'; payload: PlannedCurvePoint[] }
  | { id: string; projectId: string; kind: 'save_service'; payload: ServiceItem }
  | { id: string; projectId: string; kind: 'batch_services'; payload: ServiceItem[] }
  | { id: string; projectId: string; kind: 'delete_service'; payload: { id: string } }
  | { id: string; projectId: string; kind: 'save_log'; payload: DailyLogEntry }
  | { id: string; projectId: string; kind: 'delete_log'; payload: { id: string } }
  | { id: string; projectId: string; kind: 'save_rnc'; payload: RncRecord }
  | { id: string; projectId: string; kind: 'delete_rnc'; payload: { id: string } }
  | {
      id: string;
      projectId: string;
      kind: 'close_bulletin';
      payload: { bulletin: MeasurementBulletin; proximoBoletim: string };
    };

export function loadOfflineQueue(): OfflineMutation[] {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OfflineMutation[]) : [];
  } catch {
    return [];
  }
}

function saveOfflineQueue(items: OfflineMutation[]): void {
  try {
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(items));
  } catch {
    // Ignore quota errors gracefully
  }
}

export function enqueueOfflineMutation(mutation: Omit<OfflineMutation, 'id'>): OfflineMutation[] {
  const current = loadOfflineQueue();
  const next: OfflineMutation[] = [
    ...current,
    { ...mutation, id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` } as OfflineMutation,
  ];
  saveOfflineQueue(next);
  return next;
}

export async function flushOfflineQueue(
  token: string
): Promise<{ syncedCount: number; remaining: OfflineMutation[] }> {
  const queue = loadOfflineQueue();
  if (queue.length === 0) {
    return { syncedCount: 0, remaining: [] };
  }

  let syncedCount = 0;
  const remaining: OfflineMutation[] = [];

  for (let i = 0; i < queue.length; i++) {
    const item = queue[i];
    try {
      switch (item.kind) {
        case 'save_config':
          await saveCloudConfig(token, item.projectId, item.payload);
          break;
        case 'save_catalogs': {
          const payload = item.payload;
          if ('catalogs' in payload) {
            await saveCloudCatalogs(token, item.projectId, payload.catalogs, payload.renames);
          } else {
            await saveCloudCatalogs(token, item.projectId, payload);
          }
          break;
        }
        case 'save_curve':
          await saveCloudPlannedCurve(token, item.projectId, item.payload);
          break;
        case 'save_service':
          await saveCloudService(token, item.projectId, item.payload);
          break;
        case 'batch_services':
          await saveCloudServicesBatch(token, item.projectId, item.payload);
          break;
        case 'delete_service':
          await removeCloudService(token, item.projectId, item.payload.id);
          break;
        case 'save_log':
          await saveCloudLog(token, item.projectId, item.payload);
          break;
        case 'delete_log':
          await removeCloudLog(token, item.projectId, item.payload.id);
          break;
        case 'save_rnc':
          await saveCloudRnc(token, item.projectId, item.payload);
          break;
        case 'delete_rnc':
          await removeCloudRnc(token, item.projectId, item.payload.id);
          break;
        case 'close_bulletin':
          await closeCloudBulletin(
            token,
            item.projectId,
            item.payload.bulletin,
            item.payload.proximoBoletim
          );
          break;
      }
      syncedCount += 1;
    } catch {
      // Preserve this and any subsequent mutations to maintain ordering
      remaining.push(...queue.slice(i));
      break;
    }
  }

  saveOfflineQueue(remaining);
  return { syncedCount, remaining };
}
