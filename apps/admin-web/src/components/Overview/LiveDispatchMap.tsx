import React, { useEffect, useRef, useState, useMemo } from 'react';
import L from 'leaflet';
import { useAdminWebSocket, type DriverLocationEvent } from '../../context/WebSocketContext';
import { Button } from '../ui/button';
import { OSM_TILE_OPTIONS, OSM_TILE_URL } from '../../lib/mapTiles';
import { LocateFixed, Radio, Truck, FilterX } from 'lucide-react';
import {
  mapEmptyState,
  FILTER_LABELS,
  FILTER_EMPTY_COPY,
  type FilterKey,
} from '../../lib/mapEmptyState';

interface LiveDispatchMapProps {
  height?: string;
  selectedDriverId?: string | null;
  onSelectDriver?: (driverId: string | null) => void;
}

// Default center on Addis Ababa, Ethiopia
const DEFAULT_CENTER: [number, number] = [9.0192, 38.7525];
const DEFAULT_ZOOM = 12;

export const LiveDispatchMap: React.FC<LiveDispatchMapProps> = ({
  height = '420px',
  selectedDriverId,
  onSelectDriver,
}) => {
  const { liveDrivers } = useAdminWebSocket();
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersRef = useRef<Map<string, L.Marker>>(new Map());

  const [filter, setFilter] = useState<FilterKey>('all');
  const [activeDriverPopup, setActiveDriverPopup] = useState<DriverLocationEvent | null>(null);

  const driversList = useMemo(() => Object.values(liveDrivers), [liveDrivers]);

  const filteredDrivers = useMemo(() => {
    return driversList.filter((d) => {
      if (filter === 'available') return d.isOnline && !d.activeTripId;
      if (filter === 'on_trip') return Boolean(d.activeTripId);
      return true;
    });
  }, [driversList, filter]);

  const stats = useMemo(() => {
    const total = driversList.length;
    const onTrip = driversList.filter((d) => Boolean(d.activeTripId)).length;
    const available = driversList.filter((d) => d.isOnline && !d.activeTripId).length;
    return { total, onTrip, available };
  }, [driversList]);

  const emptyState = useMemo(
    () => mapEmptyState(driversList.length, filteredDrivers.length),
    [driversList.length, filteredDrivers.length],
  );

  // Helper to create custom HTML DivIcon for vehicle
  const createVehicleIcon = (driver: DriverLocationEvent, isSelected: boolean) => {
    const isEnRoute = Boolean(driver.activeTripId);
    const bgColor = isEnRoute ? 'bg-blue-600' : 'bg-emerald-600';
    const ringColor = isEnRoute ? 'ring-blue-400/40' : 'ring-emerald-400/40';
    const pulseEffect = driver.isOnline ? 'animate-pulse' : '';

    return L.divIcon({
      className: 'custom-driver-pin',
      html: `
        <div class="relative flex items-center justify-center cursor-pointer transform -translate-x-1/2 -translate-y-1/2 transition-transform duration-200 ${
          isSelected ? 'scale-125 z-50' : 'hover:scale-110 z-10'
        }">
          <div class="absolute -inset-1 rounded-full ${bgColor} opacity-30 ${pulseEffect}"></div>
          <div class="relative flex h-8 w-8 items-center justify-center rounded-full ${bgColor} text-white shadow-lg ring-2 ${ringColor} border-2 border-slate-900">
            <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/>
              <path d="M15 18H9"/>
              <path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/>
              <circle cx="17" cy="18" r="2"/>
              <circle cx="7" cy="18" r="2"/>
            </svg>
          </div>
          ${
            isEnRoute
              ? '<span class="absolute -top-1 -right-1 flex h-3 w-3"><span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span><span class="relative inline-flex rounded-full h-3 w-3 bg-blue-500 border border-slate-900"></span></span>'
              : ''
          }
        </div>
      `,
      iconSize: [32, 32],
      iconAnchor: [16, 16],
      popupAnchor: [0, -18],
    });
  };

  // Initialize Map
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
      zoomControl: false,
    });

    L.tileLayer(OSM_TILE_URL, { ...OSM_TILE_OPTIONS }).addTo(map);

    L.control.zoom({ position: 'bottomright' }).addTo(map);
    mapInstanceRef.current = map;

    return () => {
      map.remove();
      mapInstanceRef.current = null;
      markersRef.current.clear();
    };
  }, []);

  // Update Markers when live drivers change
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const currentDriverIds = new Set(filteredDrivers.map((d) => d.driverId));

    // Remove markers that no longer exist or are filtered out
    markersRef.current.forEach((marker, id) => {
      if (!currentDriverIds.has(id)) {
        marker.remove();
        markersRef.current.delete(id);
      }
    });

    // Add or update markers
    filteredDrivers.forEach((driver) => {
      const { driverId, lat, lng } = driver;
      if (!lat || !lng || isNaN(lat) || isNaN(lng)) return;

      const isSelected = selectedDriverId === driverId;
      const icon = createVehicleIcon(driver, isSelected);

      if (markersRef.current.has(driverId)) {
        const marker = markersRef.current.get(driverId)!;
        marker.setLatLng([lat, lng]);
        marker.setIcon(icon);
      } else {
        const marker = L.marker([lat, lng], { icon }).addTo(map);

        marker.on('click', () => {
          setActiveDriverPopup(driver);
          if (onSelectDriver) onSelectDriver(driverId);
        });

        markersRef.current.set(driverId, marker);
      }
    });
  }, [filteredDrivers, selectedDriverId, onSelectDriver]);

  // Recenter / Fit map to bounds of all active drivers
  const handleRecenter = () => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (filteredDrivers.length > 0) {
      const validCoords = filteredDrivers
        .filter((d) => d.lat && d.lng && !isNaN(d.lat) && !isNaN(d.lng))
        .map((d) => [d.lat, d.lng] as [number, number]);

      if (validCoords.length === 1) {
        map.setView(validCoords[0], 14, { animate: true });
      } else if (validCoords.length > 1) {
        const bounds = L.latLngBounds(validCoords);
        map.fitBounds(bounds, { padding: [40, 40], animate: true, maxZoom: 15 });
      }
    } else {
      map.setView(DEFAULT_CENTER, DEFAULT_ZOOM, { animate: true });
    }
  };

  return (
    <div className="relative flex flex-col rounded-2xl border bg-card/60 shadow-sm backdrop-blur-sm overflow-hidden">
      {/* Top Header & Filter Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/80 bg-muted/30 px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <Radio
              className="h-4 w-4 text-emerald-500 animate-pulse"
            />
            <span className="text-sm font-bold tracking-tight text-foreground">Live Telematics Map</span>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-ping"></span>
            {stats.total} Active GPS Feed
          </span>
        </div>

        <div className="flex items-center gap-2">
          {/* Filter Pills */}
          <div className="flex items-center rounded-xl bg-background/80 p-0.5 border text-xs shadow-sm">
            <button
              onClick={() => setFilter('all')}
              className={`rounded-lg px-2.5 py-1 font-medium transition-all ${
                filter === 'all'
                  ? 'bg-amber-500 text-slate-950 font-semibold shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {FILTER_LABELS.all} ({stats.total})
            </button>
            <button
              onClick={() => setFilter('available')}
              className={`rounded-lg px-2.5 py-1 font-medium transition-all ${
                filter === 'available'
                  ? 'bg-emerald-500 text-slate-950 font-semibold shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {FILTER_LABELS.available} ({stats.available})
            </button>
            <button
              onClick={() => setFilter('on_trip')}
              className={`rounded-lg px-2.5 py-1 font-medium transition-all ${
                filter === 'on_trip'
                  ? 'bg-blue-500 text-slate-950 font-semibold shadow-sm'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {FILTER_LABELS.on_trip} ({stats.onTrip})
            </button>
          </div>

          <Button
            size="sm"
            variant="outline"
            onClick={handleRecenter}
            className="h-8 gap-1.5 rounded-xl text-xs"
            title="Fit Map to Active Fleet"
          >
            <LocateFixed className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Recenter</span>
          </Button>
        </div>
      </div>

      {/* Map Canvas Container */}
      <div className="relative w-full" style={{ height }}>
        <div ref={mapContainerRef} className="h-full w-full z-0" />

        {/* Overlay when there is nothing to draw. The two states need different
            copy: "no telemetry" is a waiting state, "filter-empty" means the data
            is already loaded and the active filter is hiding it. */}
        {emptyState === 'no-telemetry' && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-background/30 pointer-events-none text-center p-4">
            <div className="mb-2 rounded-2xl bg-muted/90 p-3 shadow-inner">
              <Truck className="h-7 w-7 text-muted-foreground opacity-60" />
            </div>
            <p className="text-xs font-semibold text-foreground">Waiting for Live Driver Telemetry</p>
          </div>
        )}

        {emptyState === 'filter-empty' && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-background/30 pointer-events-none text-center p-4">
            <div className="mb-2 rounded-2xl bg-muted/90 p-3 shadow-inner">
              <FilterX className="h-7 w-7 text-muted-foreground opacity-60" />
            </div>
            <p className="text-xs font-semibold text-foreground">{FILTER_EMPTY_COPY[filter]}</p>
            {/* The overlay ignores pointer events so the map stays pannable, so the
                one control that resolves the state has to opt back in. */}
            <button
              type="button"
              onClick={() => setFilter('all')}
              className="pointer-events-auto mt-2 rounded-lg bg-amber-500 px-3 py-1.5 text-[11px] font-semibold text-slate-950 shadow-sm transition-colors hover:bg-amber-400"
            >
              Show all drivers
            </button>
          </div>
        )}

        {/* Selected Driver Floating Details Drawer */}
        {activeDriverPopup && (
          <div className="absolute bottom-4 left-4 z-20 w-80 rounded-2xl border border-border/90 bg-card/95 p-4 shadow-xl backdrop-blur-md animate-in fade-in slide-in-from-bottom-2">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/10 text-amber-500 font-bold">
                  <Truck className="h-5 w-5" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-foreground">
                    Driver {activeDriverPopup.driverId.slice(0, 8)}
                  </h4>
                  <span
                    className={`inline-flex items-center gap-1 text-[10px] font-semibold ${
                      activeDriverPopup.activeTripId ? 'text-blue-500' : 'text-emerald-500'
                    }`}
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-current"></span>
                    {activeDriverPopup.activeTripId ? 'Hauling Freight' : 'Available for Dispatch'}
                  </span>
                </div>
              </div>
              <button
                onClick={() => setActiveDriverPopup(null)}
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                ✕
              </button>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2 text-[11px] border-t border-border/60 pt-2.5 text-muted-foreground">
              <div>
                <span className="block text-[10px] uppercase font-semibold text-muted-foreground/80">Latitude</span>
                <span className="font-mono text-foreground">{activeDriverPopup.lat?.toFixed(5)}</span>
              </div>
              <div>
                <span className="block text-[10px] uppercase font-semibold text-muted-foreground/80">Longitude</span>
                <span className="font-mono text-foreground">{activeDriverPopup.lng?.toFixed(5)}</span>
              </div>
              {activeDriverPopup.activeTripId && (
                <div className="col-span-2 rounded-lg bg-blue-500/10 p-2 text-blue-400 flex items-center justify-between">
                  <span>Trip: #{activeDriverPopup.activeTripId.slice(0, 8)}</span>
                  <span className="text-[10px] font-bold underline cursor-pointer">Live Tracking</span>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Map Footer Legend */}
      <div className="flex flex-wrap items-center justify-between border-t border-border/80 bg-muted/20 px-4 py-2 text-[11px] text-muted-foreground">
        <div className="flex items-center gap-4">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-500"></span>
            Available Driver
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-blue-500"></span>
            Active Freight Trip
          </span>
        </div>
        <span>Map data &copy; OpenStreetMap contributors</span>
      </div>
    </div>
  );
};
