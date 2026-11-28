import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  APIProvider,
  APILoadingStatus,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  MapMouseEvent,
  Pin,
  useAdvancedMarkerRef,
  useApiLoadingStatus,
  useMap,
} from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  Crosshair,
  ExternalLink,
  Layers,
  Loader2,
  MapPin,
  Navigation,
  X,
} from 'lucide-react';
import {
  AppSection,
  FieldWorkspaceState,
  ProjectConfig,
  RncRecord,
  RncSeverity,
} from '../types/field';
import { formatDateBR } from '../utils/calculations';

interface FieldMapViewProps {
  state: FieldWorkspaceState;
  onUpdateRnc: (record: RncRecord) => void;
  onUpdateConfig: (config: ProjectConfig) => void;
  onNavigate: (section: AppSection) => void;
}

type MapTypeOption = 'roadmap' | 'hybrid' | 'satellite';

// Generic neutral viewport center (São Paulo metropolitan region) used only when the project has no GPS pins yet
const DEFAULT_VIEWPORT_CENTER = { lat: -23.523, lng: -46.835 };

function pinColorsForRnc(rnc: RncRecord): { background: string; borderColor: string; glyphColor: string } {
  if (rnc.status === 'Encerrada') {
    return { background: '#64748B', borderColor: '#334155', glyphColor: '#FFFFFF' };
  }
  switch (rnc.severidade) {
    case 'Crítica':
      return { background: '#B91C1C', borderColor: '#7F1D1D', glyphColor: '#FFFFFF' };
    case 'Alta':
      return { background: '#D97706', borderColor: '#92400E', glyphColor: '#FFFFFF' };
    case 'Média':
      return { background: '#0F4C81', borderColor: '#0A355C', glyphColor: '#FFFFFF' };
    default:
      return { background: '#059669', borderColor: '#065F46', glyphColor: '#FFFFFF' };
  }
}

interface RncPinMarkerProps {
  rnc: RncRecord;
  isSelected: boolean;
  onSelect: () => void;
  onClose: () => void;
  onNavigateRnc: () => void;
}

function RncPinMarker({
  rnc,
  isSelected,
  onSelect,
  onClose,
  onNavigateRnc,
}: RncPinMarkerProps) {
  const [markerRef, marker] = useAdvancedMarkerRef();
  const colors = pinColorsForRnc(rnc);

  if (typeof rnc.latitude !== 'number' || typeof rnc.longitude !== 'number') {
    return null;
  }

  const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${rnc.latitude},${rnc.longitude}`;

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: rnc.latitude, lng: rnc.longitude }}
        title={`${rnc.codigo} — ${rnc.localExato}`}
        onClick={onSelect}
      >
        <Pin
          background={colors.background}
          borderColor={colors.borderColor}
          glyphColor={colors.glyphColor}
          scale={isSelected ? 1.25 : 1.05}
        />
      </AdvancedMarker>

      {isSelected && marker && (
        <InfoWindow anchor={marker} maxWidth={300} onCloseClick={onClose}>
          <div className="p-1 space-y-2 text-slate-900">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-mono font-bold text-[#0F4C81]">{rnc.codigo}</span>
              <span className="font-semibold text-slate-700">
                {rnc.severidade} · {rnc.status}
              </span>
            </div>
            <p className="text-sm font-semibold leading-snug">{rnc.localExato}</p>
            <p className="text-xs text-slate-600">{rnc.nucleo} · {formatDateBR(rnc.dataRegistro)}</p>
            <p className="text-xs text-slate-700 line-clamp-3">{rnc.descricao}</p>
            <div className="pt-2 border-t border-slate-200 flex items-center justify-between gap-2">
              <a
                href={directionsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F4C81] hover:underline"
              >
                <Navigation className="w-3.5 h-3.5" />
                Traçar rota
                <ExternalLink className="w-3 h-3" />
              </a>
              <button
                type="button"
                onClick={onNavigateRnc}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 underline"
              >
                Abrir ficha RNC
              </button>
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

interface MapViewportControllerProps {
  focusTarget: { lat: number; lng: number; zoom?: number } | null;
}

function MapViewportController({ focusTarget }: MapViewportControllerProps) {
  const map = useMap();

  useEffect(() => {
    if (!map || !focusTarget) return;
    map.panTo({ lat: focusTarget.lat, lng: focusTarget.lng });
    if (focusTarget.zoom) {
      map.setZoom(focusTarget.zoom);
    }
  }, [map, focusTarget]);

  return null;
}

function MapLoadStatusOverlay() {
  const status = useApiLoadingStatus();
  if (status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE) {
    return (
      <div className="absolute inset-0 z-20 bg-slate-50/95 flex items-center justify-center p-6 text-center">
        <div className="max-w-md space-y-2">
          <AlertTriangle className="w-6 h-6 text-amber-600 mx-auto" />
          <p className="text-sm font-semibold text-slate-900">
            Não foi possível carregar o Google Maps no momento
          </p>
          <p className="text-xs text-slate-600">
            Verifique a conexão de rede ou a chave do Google Maps Platform configurada no projeto.
          </p>
        </div>
      </div>
    );
  }
  return null;
}

export function FieldMapView({
  state,
  onUpdateRnc,
  onUpdateConfig,
  onNavigate,
}: FieldMapViewProps) {
  const mapsApiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;

  const [selectedRncId, setSelectedRncId] = useState<string | null>(null);
  const [pinningRncId, setPinningRncId] = useState<string | null>(null);
  const [settingSiteBase, setSettingSiteBase] = useState(false);
  const [nucleoFilter, setNucleoFilter] = useState<string>('Todos');
  const [severityFilter, setSeverityFilter] = useState<'Todas' | RncSeverity>('Todas');
  const [mapType, setMapType] = useState<MapTypeOption>('hybrid');
  const [userGps, setUserGps] = useState<{ lat: number; lng: number } | null>(null);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [focusTarget, setFocusTarget] = useState<{ lat: number; lng: number; zoom?: number } | null>(
    null
  );

  const nucleos = useMemo(() => {
    const names = new Set<string>([
      'Todos',
      ...state.catalogs.nucleos.map((n) => n.nome),
      ...state.services.map((s) => s.nucleo),
      ...state.rncs.map((r) => r.nucleo),
    ]);
    return Array.from(names);
  }, [state.catalogs.nucleos, state.services, state.rncs]);

  const filteredRncs = useMemo(() => {
    return state.rncs.filter((r) => {
      if (nucleoFilter !== 'Todos' && r.nucleo !== nucleoFilter) return false;
      if (severityFilter !== 'Todas' && r.severidade !== severityFilter) return false;
      return true;
    });
  }, [state.rncs, nucleoFilter, severityFilter]);

  const geoRncs = useMemo(
    () =>
      filteredRncs.filter(
        (r) => typeof r.latitude === 'number' && typeof r.longitude === 'number'
      ),
    [filteredRncs]
  );

  const unpinnedRncs = useMemo(
    () =>
      filteredRncs.filter(
        (r) => typeof r.latitude !== 'number' || typeof r.longitude !== 'number'
      ),
    [filteredRncs]
  );

  const initialCenter = useMemo(() => {
    if (
      typeof state.config.latitude === 'number' &&
      typeof state.config.longitude === 'number'
    ) {
      return { lat: state.config.latitude, lng: state.config.longitude };
    }
    if (geoRncs.length > 0) {
      return { lat: geoRncs[0].latitude!, lng: geoRncs[0].longitude! };
    }
    return DEFAULT_VIEWPORT_CENTER;
  }, [state.config.latitude, state.config.longitude, geoRncs]);

  const handleLocateMe = () => {
    if (!navigator.geolocation) {
      setGpsError('Geolocalização não disponível neste navegador.');
      return;
    }
    setGpsBusy(true);
    setGpsError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setUserGps(coords);
        setFocusTarget({ ...coords, zoom: 17 });
        setGpsBusy(false);
      },
      () => {
        setGpsError('Permissão de GPS negada ou indisponível no dispositivo.');
        setGpsBusy(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleMapClick = useCallback(
    (ev: MapMouseEvent) => {
      const latLng = ev.detail.latLng;
      if (!latLng) return;

      if (settingSiteBase) {
        onUpdateConfig({
          ...state.config,
          latitude: Number(latLng.lat.toFixed(6)),
          longitude: Number(latLng.lng.toFixed(6)),
        });
        setSettingSiteBase(false);
        return;
      }

      if (pinningRncId) {
        const target = state.rncs.find((r) => r.id === pinningRncId);
        if (target) {
          onUpdateRnc({
            ...target,
            latitude: Number(latLng.lat.toFixed(6)),
            longitude: Number(latLng.lng.toFixed(6)),
          });
          setSelectedRncId(target.id);
        }
        setPinningRncId(null);
      }
    },
    [pinningRncId, settingSiteBase, state.config, state.rncs, onUpdateConfig, onUpdateRnc]
  );

  const pinningTarget = pinningRncId
    ? state.rncs.find((r) => r.id === pinningRncId) ?? null
    : null;

  return (
    <div className="flex flex-col lg:flex-row h-[calc(100vh-3.5rem)] lg:h-[calc(100vh-4rem)] w-full bg-slate-100 overflow-hidden">
      {/* Left Inspection Control Panel */}
      <aside className="w-full lg:w-96 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col max-h-[42vh] lg:max-h-none overflow-hidden shrink-0">
        <div className="p-4 border-b border-slate-200 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h1 className="text-base font-semibold text-slate-900">
                Mapa de Frentes e RNCs (GPS)
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                {geoRncs.length} ponto{geoRncs.length === 1 ? '' : 's'} georreferenciado{geoRncs.length === 1 ? '' : 's'} ·{' '}
                {unpinnedRncs.length} pendente{unpinnedRncs.length === 1 ? '' : 's'} de GPS
              </p>
            </div>
            <button
              type="button"
              disabled={gpsBusy}
              onClick={handleLocateMe}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65] disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {gpsBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Crosshair className="w-3.5 h-3.5" />
              )}
              Meu GPS
            </button>
          </div>

          {gpsError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-2.5 py-1.5">
              {gpsError}
            </p>
          )}

          {/* Filters */}
          <div className="grid grid-cols-2 gap-2">
            <select
              aria-label="Filtrar núcleo no mapa"
              value={nucleoFilter}
              onChange={(e) => setNucleoFilter(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:border-[#0F4C81]"
            >
              {nucleos.map((n) => (
                <option key={n} value={n}>
                  {n === 'Todos' ? 'Todos os núcleos' : n}
                </option>
              ))}
            </select>
            <select
              aria-label="Filtrar severidade no mapa"
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value as 'Todas' | RncSeverity)}
              className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:outline-none focus:border-[#0F4C81]"
            >
              <option value="Todas">Todas severidades</option>
              <option value="Crítica">Crítica</option>
              <option value="Alta">Alta</option>
              <option value="Média">Média</option>
              <option value="Baixa">Baixa</option>
            </select>
          </div>

          {/* Site Base Action & Map Layer */}
          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded text-[11px]">
              <Layers className="w-3.5 h-3.5 text-slate-400 ml-1.5 mr-0.5" />
              {(
                [
                  { id: 'hybrid', label: 'Híbrido' },
                  { id: 'roadmap', label: 'Mapa' },
                  { id: 'satellite', label: 'Satélite' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setMapType(t.id)}
                  className={`px-2 py-1 font-medium rounded transition-colors ${
                    mapType === t.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                setPinningRncId(null);
                setSettingSiteBase((prev) => !prev);
              }}
              className={`text-xs font-medium px-2 py-1 rounded border transition-colors whitespace-nowrap ${
                settingSiteBase
                  ? 'bg-[#0F4C81] text-white border-[#0F4C81]'
                  : 'text-slate-700 bg-white border-slate-300 hover:bg-slate-50'
              }`}
            >
              {settingSiteBase ? 'Clique no mapa...' : 'Marcar canteiro'}
            </button>
          </div>
        </div>

        {/* Scrollable List of Pinned & Unpinned RNCs */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {geoRncs.length > 0 && (
            <div className="p-3 space-y-2">
              <p className="text-[11px] font-semibold text-slate-500 px-1">
                RNCs georreferenciadas ({geoRncs.length})
              </p>
              {geoRncs.map((rnc) => (
                <button
                  key={rnc.id}
                  type="button"
                  onClick={() => {
                    setSelectedRncId(rnc.id);
                    setFocusTarget({ lat: rnc.latitude!, lng: rnc.longitude!, zoom: 17 });
                  }}
                  className={`w-full text-left p-3 rounded-md border transition-colors ${
                    selectedRncId === rnc.id
                      ? 'bg-[#0F4C81]/6 border-[#0F4C81]'
                      : 'bg-white border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono font-semibold text-slate-900">{rnc.codigo}</span>
                    <span
                      className={
                        rnc.severidade === 'Crítica'
                          ? 'text-red-700 font-semibold'
                          : rnc.severidade === 'Alta'
                          ? 'text-amber-700 font-semibold'
                          : 'text-[#0F4C81] font-medium'
                      }
                    >
                      {rnc.severidade}
                    </span>
                  </div>
                  <p className="text-xs font-medium text-slate-800 mt-1 line-clamp-2">
                    {rnc.localExato}
                  </p>
                  <p className="text-[11px] text-slate-500 font-mono mt-1">
                    {rnc.latitude!.toFixed(5)}, {rnc.longitude!.toFixed(5)}
                  </p>
                </button>
              ))}
            </div>
          )}

          {unpinnedRncs.length > 0 && (
            <div className="p-3 space-y-2">
              <p className="text-[11px] font-semibold text-slate-500 px-1">
                RNCs sem ponto GPS ({unpinnedRncs.length})
              </p>
              {unpinnedRncs.map((rnc) => {
                const isPinning = pinningRncId === rnc.id;
                return (
                  <div
                    key={rnc.id}
                    className={`p-3 rounded-md border space-y-2 ${
                      isPinning ? 'bg-amber-50 border-amber-300' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono font-semibold text-slate-900">{rnc.codigo}</span>
                      <span className="text-slate-500">{rnc.nucleo}</span>
                    </div>
                    <p className="text-xs text-slate-700 line-clamp-2">{rnc.localExato}</p>
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSettingSiteBase(false);
                          setPinningRncId(isPinning ? null : rnc.id);
                        }}
                        className={`inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded transition-colors ${
                          isPinning
                            ? 'bg-amber-600 text-white'
                            : 'bg-white text-[#0F4C81] border border-slate-300 hover:bg-slate-100'
                        }`}
                      >
                        <MapPin className="w-3.5 h-3.5" />
                        {isPinning ? 'Clique no mapa para fixar' : 'Marcar no mapa'}
                      </button>

                      {userGps && (
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateRnc({
                              ...rnc,
                              latitude: Number(userGps.lat.toFixed(6)),
                              longitude: Number(userGps.lng.toFixed(6)),
                            });
                            setSelectedRncId(rnc.id);
                            setFocusTarget({ ...userGps, zoom: 17 });
                          }}
                          className="text-[11px] font-medium text-slate-600 hover:text-[#0F4C81] underline"
                        >
                          Usar meu GPS
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {filteredRncs.length === 0 && (
            <div className="p-6 text-center text-xs text-slate-500">
              Nenhuma RNC encontrada para os filtros selecionados.
            </div>
          )}
        </div>
      </aside>

      {/* Full-Bleed Interactive Google Map Stage */}
      <div className="relative flex-1 min-h-[420px] h-full w-full">
        {(pinningTarget || settingSiteBase) && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 bg-slate-900 text-white px-4 py-2 rounded-md shadow-md flex items-center gap-3 text-xs">
            <span>
              {settingSiteBase
                ? 'Clique no mapa para definir o ponto de referência do canteiro desta obra.'
                : `Clique no local exato no mapa para posicionar ${pinningTarget?.codigo}.`}
            </span>
            <button
              type="button"
              onClick={() => {
                setPinningRncId(null);
                setSettingSiteBase(false);
              }}
              aria-label="Cancelar marcação"
              className="p-0.5 hover:bg-white/15 rounded"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {!mapsApiKey ? (
          <div className="h-full w-full flex items-center justify-center p-6 bg-slate-50 text-center">
            <div className="max-w-md space-y-2">
              <AlertTriangle className="w-6 h-6 text-amber-600 mx-auto" />
              <p className="text-sm font-semibold text-slate-900">
                Chave do Google Maps não detectada
              </p>
              <p className="text-xs text-slate-600">
                Configure VITE_GOOGLE_MAPS_API_KEY nas variáveis do ambiente para ativar o mapa interativo.
              </p>
            </div>
          </div>
        ) : (
          <APIProvider
            apiKey={mapsApiKey}
            language="pt-BR"
            region="BR"
            libraries={['marker']}
          >
            <MapLoadStatusOverlay />
            <GoogleMap
              mapId="DEMO_MAP_ID"
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              defaultCenter={initialCenter}
              defaultZoom={15}
              mapTypeId={mapType}
              gestureHandling="greedy"
              streetViewControl={false}
              mapTypeControl={false}
              onClick={handleMapClick}
              style={{ width: '100%', height: '100%' }}
            >
              <MapViewportController focusTarget={focusTarget} />

              {/* Project Base Site Marker */}
              {typeof state.config.latitude === 'number' &&
                typeof state.config.longitude === 'number' && (
                  <AdvancedMarker
                    position={{ lat: state.config.latitude, lng: state.config.longitude }}
                    title={`Canteiro Base — ${state.config.nomeObra}`}
                  >
                    <Pin background="#0F4C81" borderColor="#0A2F52" glyphColor="#FFFFFF" scale={1.15} />
                  </AdvancedMarker>
                )}

              {/* Current User GPS Position Marker */}
              {userGps && (
                <AdvancedMarker position={userGps} title="Sua localização GPS atual">
                  <div className="w-4 h-4 rounded-full bg-sky-500 border-2 border-white shadow-md" />
                </AdvancedMarker>
              )}

              {/* Georeferenced RNC Markers */}
              {geoRncs.map((rnc) => (
                <RncPinMarker
                  key={rnc.id}
                  rnc={rnc}
                  isSelected={selectedRncId === rnc.id}
                  onSelect={() => setSelectedRncId(rnc.id)}
                  onClose={() => setSelectedRncId(null)}
                  onNavigateRnc={() => onNavigate('rnc')}
                />
              ))}
            </GoogleMap>
          </APIProvider>
        )}
      </div>
    </div>
  );
}
