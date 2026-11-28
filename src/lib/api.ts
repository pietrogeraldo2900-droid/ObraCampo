import {
  CatalogRenameBatch,
  ChatMessageItem,
  DailyLogEntry,
  FieldWorkspaceState,
  MeasurementBulletin,
  PlannedCurvePoint,
  ProjectCatalogs,
  ProjectConfig,
  ProjectSummary,
  RncPhotoAnalysisResult,
  RncRecord,
  ServiceItem,
} from '../types/field';

async function apiRequest<T>(
  path: string,
  options: RequestInit & { token?: string | null } = {}
): Promise<T> {
  const { token, headers, ...rest } = options;
  const reqHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(headers as Record<string, string> | undefined),
  };
  if (token) {
    reqHeaders.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(path, {
    ...rest,
    headers: reqHeaders,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Erro na requisição (${res.status})`);
  }
  return data as T;
}

function withProjectQuery(basePath: string, projectId: string): string {
  const sep = basePath.includes('?') ? '&' : '?';
  return `${basePath}${sep}projectId=${encodeURIComponent(projectId)}`;
}

// Multi-project endpoints
export function fetchCloudProjects(token: string): Promise<{ projects: ProjectSummary[] }> {
  return apiRequest<{ projects: ProjectSummary[] }>('/api/projects', { method: 'GET', token });
}

export function createCloudProject(
  token: string,
  config: Partial<ProjectConfig> & { nomeObra: string; numeroContrato: string }
): Promise<{ project: ProjectSummary; workspace: FieldWorkspaceState }> {
  return apiRequest<{ project: ProjectSummary; workspace: FieldWorkspaceState }>('/api/projects', {
    method: 'POST',
    token,
    body: JSON.stringify(config),
  });
}

export function deleteCloudProject(token: string, projectId: string): Promise<{ ok: boolean }> {
  return apiRequest(`/api/projects/${encodeURIComponent(projectId)}`, {
    method: 'DELETE',
    token,
  });
}

// Workspace endpoints (project-scoped)
export function fetchCloudWorkspace(
  token: string,
  projectId?: string
): Promise<FieldWorkspaceState> {
  const url = projectId ? withProjectQuery('/api/workspace', projectId) : '/api/workspace';
  return apiRequest<FieldWorkspaceState>(url, { method: 'GET', token });
}

export function saveCloudConfig(
  token: string,
  projectId: string,
  config: ProjectConfig
): Promise<{ ok: boolean }> {
  return apiRequest(withProjectQuery('/api/workspace/config', projectId), {
    method: 'PUT',
    token,
    body: JSON.stringify(config),
  });
}

export function saveCloudCatalogs(
  token: string,
  projectId: string,
  catalogs: ProjectCatalogs,
  renames?: CatalogRenameBatch
): Promise<{ ok: boolean }> {
  return apiRequest(withProjectQuery('/api/workspace/catalogs', projectId), {
    method: 'PUT',
    token,
    body: JSON.stringify(renames ? { ...catalogs, renames } : catalogs),
  });
}

export function saveCloudPlannedCurve(
  token: string,
  projectId: string,
  plannedCurve: PlannedCurvePoint[]
): Promise<{ ok: boolean }> {
  return apiRequest(withProjectQuery('/api/workspace/curve', projectId), {
    method: 'PUT',
    token,
    body: JSON.stringify({ plannedCurve }),
  });
}

export function saveCloudServicesBatch(
  token: string,
  projectId: string,
  items: ServiceItem[]
): Promise<{ ok: boolean; count: number }> {
  return apiRequest<{ ok: boolean; count: number }>(
    withProjectQuery('/api/workspace/services/batch', projectId),
    {
      method: 'POST',
      token,
      body: JSON.stringify({ items }),
    }
  );
}

export function saveCloudService(
  token: string,
  projectId: string,
  item: ServiceItem
): Promise<{ ok: boolean }> {
  return apiRequest(
    withProjectQuery(`/api/workspace/services/${encodeURIComponent(item.id)}`, projectId),
    {
      method: 'PUT',
      token,
      body: JSON.stringify(item),
    }
  );
}

export function removeCloudService(
  token: string,
  projectId: string,
  id: string
): Promise<{ ok: boolean }> {
  return apiRequest(
    withProjectQuery(`/api/workspace/services/${encodeURIComponent(id)}`, projectId),
    {
      method: 'DELETE',
      token,
    }
  );
}

export function saveCloudLog(
  token: string,
  projectId: string,
  entry: DailyLogEntry
): Promise<{ ok: boolean }> {
  return apiRequest(
    withProjectQuery(`/api/workspace/logs/${encodeURIComponent(entry.id)}`, projectId),
    {
      method: 'PUT',
      token,
      body: JSON.stringify(entry),
    }
  );
}

export function removeCloudLog(
  token: string,
  projectId: string,
  id: string
): Promise<{ ok: boolean }> {
  return apiRequest(
    withProjectQuery(`/api/workspace/logs/${encodeURIComponent(id)}`, projectId),
    {
      method: 'DELETE',
      token,
    }
  );
}

export function saveCloudRnc(
  token: string,
  projectId: string,
  record: RncRecord
): Promise<{ ok: boolean }> {
  return apiRequest(
    withProjectQuery(`/api/workspace/rncs/${encodeURIComponent(record.id)}`, projectId),
    {
      method: 'PUT',
      token,
      body: JSON.stringify(record),
    }
  );
}

export function removeCloudRnc(
  token: string,
  projectId: string,
  id: string
): Promise<{ ok: boolean }> {
  return apiRequest(
    withProjectQuery(`/api/workspace/rncs/${encodeURIComponent(id)}`, projectId),
    {
      method: 'DELETE',
      token,
    }
  );
}

export function closeCloudBulletin(
  token: string,
  projectId: string,
  bulletin: MeasurementBulletin,
  proximoBoletim: string
): Promise<{ ok: boolean; bulletin?: MeasurementBulletin }> {
  return apiRequest<{ ok: boolean; bulletin?: MeasurementBulletin }>(
    withProjectQuery('/api/workspace/bulletins', projectId),
    {
      method: 'POST',
      token,
      body: JSON.stringify({ bulletin, proximoBoletim }),
    }
  );
}

export function replaceCloudWorkspace(
  token: string,
  projectId: string,
  state: FieldWorkspaceState
): Promise<FieldWorkspaceState> {
  return apiRequest<FieldWorkspaceState>(withProjectQuery('/api/workspace/import', projectId), {
    method: 'PUT',
    token,
    body: JSON.stringify(state),
  });
}

export function analyzeRncPhotoWithGemini(params: {
  token?: string | null;
  imageDataUrl: string;
  nucleo?: string;
  localExato?: string;
  normasCatalogo?: string[];
}): Promise<RncPhotoAnalysisResult> {
  return apiRequest<RncPhotoAnalysisResult>('/api/rnc/analyze-photo', {
    method: 'POST',
    token: params.token,
    body: JSON.stringify({
      imageDataUrl: params.imageDataUrl,
      nucleo: params.nucleo,
      localExato: params.localExato,
      normasCatalogo: params.normasCatalogo,
    }),
  });
}

export function fetchCloudChatHistory(
  token: string,
  projectId: string
): Promise<{ messages: ChatMessageItem[] }> {
  return apiRequest<{ messages: ChatMessageItem[] }>(
    withProjectQuery('/api/chat/history', projectId),
    {
      method: 'GET',
      token,
    }
  );
}

export function clearCloudChatHistory(
  token: string,
  projectId: string
): Promise<{ ok: boolean }> {
  return apiRequest(withProjectQuery('/api/chat/history', projectId), {
    method: 'DELETE',
    token,
  });
}

export function sendEngineeringChatMessage(params: {
  token?: string | null;
  projectId: string;
  message: string;
  model: 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite';
  history: { role: 'user' | 'model'; content: string }[];
  workspaceContext: string;
}): Promise<{ reply: string; model: string }> {
  return apiRequest<{ reply: string; model: string }>(
    withProjectQuery('/api/chat', params.projectId),
    {
      method: 'POST',
      token: params.token,
      body: JSON.stringify({
        message: params.message,
        model: params.model,
        history: params.history,
        workspaceContext: params.workspaceContext,
      }),
    }
  );
}
