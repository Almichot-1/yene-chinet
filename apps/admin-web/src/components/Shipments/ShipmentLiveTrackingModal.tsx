import React, { useEffect, useRef, useMemo } from 'react';
import L from 'leaflet';
import { useQuery } from '@tanstack/react-query';
import {
  MapPin,
  Truck,
  Flag,
  Navigation,
  Radio,
  LocateFixed,
  X,
} from 'lucide-react';
import { adminApi } from '../../services/adminApi';
import { useAdminWebSocket } from '../../context/WebSocketContext';
import { Button } from '../ui/button';
import { Skeleton } from '../ui/skeleton';
import { OSM_TILE_OPTIONS, OSM_TILE_URL } from '../../lib/mapTiles';
import { buildRouteLines } from '../../lib/routeGeometry';
import { escapeHtml } from '../../lib/sanitizeHtml';

interface ShipmentLiveTrackingModalProps {
  tripId: string | null;
  onClose: () => void;
}

// Default center on Addis Ababa
const DEFAULT_CENTER: [number, number] = [9.0192, 38.7525];

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  if (!lat1 || !lon1 || !lat2 || !lon2) return 0;
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

export const ShipmentLiveTrackingModal: React.FC<ShipmentLiveTrackingModalProps> = ({
  tripId,
  onClose,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  const { liveDrivers, isConnected } = useAdminWebSocket();

  // Fetch Full Trip Details
  const { data: tripResponse, isLoading } = useQuery({
    queryKey: ['admin-trip-detail', tripId],
    queryFn: () => adminApi.getTripById(tripId!),
    enabled: !!tripId,
  });

  const trip = tripResponse?.data;
  const freightRequest = trip?.freightRequest;

  // Extract Coordinates
  const pickupLat = freightRequest?.pickupLocation?.latitude ?? 0;
  const pickupLng = freightRequest?.pickupLocation?.longitude ?? 0;
  const dropoffLat = freightRequest?.dropoffLocation?.latitude ?? 0;
  const dropoffLng = freightRequest?.dropoffLocation?.longitude ?? 0;

  const hasPickup = Boolean(pickupLat && pickupLng && (pickupLat !== 0 || pickupLng !== 0));
  const hasDropoff = Boolean(dropoffLat && dropoffLng && (dropoffLat !== 0 || dropoffLng !== 0));

  // Live Driver Position
  const driverUserId = trip?.assignedDriverUserId || trip?.assignedDriver?.id;
  const liveDriver = driverUserId ? liveDrivers[driverUserId] : undefined;
  const driverLat = liveDriver?.lat;
  const driverLng = liveDriver?.lng;
  const hasDriverGps = Boolean(
    driverLat && driverLng && !isNaN(driverLat) && !isNaN(driverLng) && (driverLat !== 0 || driverLng !== 0)
  );

  // Quantize the route origin to a ~110 m grid so the request is not re-issued
  // on every GPS ping; OSRM cannot be called at broadcast frequency.
  const routeOriginLat = hasDriverGps ? Number(driverLat!.toFixed(3)) : undefined;
  const routeOriginLng = hasDriverGps ? Number(driverLng!.toFixed(3)) : undefined;

  const { data: routeResponse } = useQuery({
    queryKey: ['admin-trip-route', tripId, routeOriginLat, routeOriginLng],
    queryFn: () =>
      adminApi.getTripRoute(tripId!, {
        originLat: routeOriginLat,
        originLng: routeOriginLng,
      }),
    enabled: !!tripId && hasPickup && hasDropoff,
    staleTime: 60_000,
  });

  const route = routeResponse?.data;
  const routePolyline = useMemo<[number, number][]>(
    () => route?.polyline ?? [],
    [route],
  );
  // The haversine fallback also returns 2-3 points, so a length check alone
  // would treat a straight line as real road geometry. Trust the source flag.
  const usesRoadGeometry = route?.source === 'osrm_driving' && routePolyline.length > 1;

  const traversedPolyline = useMemo<[number, number][]>(
    () => route?.traversedPolyline ?? [],
    [route],
  );

  // Compute Route Metrics
  const totalRouteKm = useMemo(() => {
    if (hasPickup && hasDropoff) {
      return haversineKm(pickupLat, pickupLng, dropoffLat, dropoffLng);
    }
    return 0;
  }, [hasPickup, hasDropoff, pickupLat, pickupLng, dropoffLat, dropoffLng]);

  const remainingKm = useMemo(() => {
    // Prefer the OSRM road distance; fall back to haversine when the route
    // request is unavailable or the driver position is unknown.
    if (hasDriverGps && hasDropoff) {
      if (route?.distanceKm != null) return route.distanceKm;
      return haversineKm(driverLat!, driverLng!, dropoffLat, dropoffLng);
    }
    if (route?.distanceKm != null) return route.distanceKm;
    return totalRouteKm;
  }, [hasDriverGps, hasDropoff, driverLat, driverLng, dropoffLat, dropoffLng, totalRouteKm, route]);

  const estimatedEtaMinutes = useMemo(() => {
    if (route?.durationMin != null) return route.durationMin;
    if (remainingKm <= 0) return null;
    return Math.max(1, Math.round((remainingKm / 35) * 60));
  }, [remainingKm, route]);

  // Recenter map bounds
  const fitMapBounds = () => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const points: [number, number][] = [];
    if (hasPickup) points.push([pickupLat, pickupLng]);
    if (hasDropoff) points.push([dropoffLat, dropoffLng]);
    if (hasDriverGps) points.push([driverLat!, driverLng!]);

    if (points.length > 0) {
      const bounds = L.latLngBounds(points);
      map.fitBounds(bounds, { padding: [60, 60], maxZoom: 16 });
    } else {
      map.setView(DEFAULT_CENTER, 12);
    }
  };

  // Initialize Leaflet Map
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: DEFAULT_CENTER,
      zoom: 12,
      zoomControl: false,
    });

    L.tileLayer(OSM_TILE_URL, { ...OSM_TILE_OPTIONS }).addTo(map);

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    const layerGroup = L.layerGroup().addTo(map);
    layerGroupRef.current = layerGroup;
    mapInstanceRef.current = map;

    // Trigger Leaflet resize after dialog animation completes
    const timer = setTimeout(() => {
      map.invalidateSize();
    }, 250);

    return () => {
      clearTimeout(timer);
      map.remove();
      mapInstanceRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  // Update Map Layers (Markers & Polylines)
  useEffect(() => {
    const map = mapInstanceRef.current;
    const layerGroup = layerGroupRef.current;
    if (!map || !layerGroup) return;

    layerGroup.clearLayers();

    const points: [number, number][] = [];

    // 1. Pickup Marker
    if (hasPickup) {
      const pickupCoords: [number, number] = [pickupLat, pickupLng];
      points.push(pickupCoords);

      const pickupIcon = L.divIcon({
        className: 'custom-map-icon',
        html: `
          <div class="relative flex items-center justify-center -translate-x-1/2 -translate-y-1/2 group cursor-pointer">
            <div class="absolute -inset-1 rounded-full bg-emerald-500 opacity-30 animate-ping"></div>
            <div class="relative flex h-8 w-8 items-center justify-center rounded-full bg-emerald-600 text-white shadow-lg ring-2 ring-emerald-300 border-2 border-slate-900">
              <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
            </div>
            <div class="absolute -bottom-6 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-slate-900/90 px-1.5 py-0.5 text-[10px] font-bold text-white shadow">
              Origin
            </div>
          </div>
        `,
        iconSize: [32, 32],
        iconAnchor: [16, 16],
      });

      L.marker(pickupCoords, { icon: pickupIcon })
        .bindPopup(`
          <div class="p-1 text-xs">
            <strong class="text-emerald-600 font-bold block mb-1">Pickup Location</strong>
            <p class="font-medium text-slate-800">${escapeHtml(freightRequest?.pickupLocation?.addressLine1) || 'Origin Point'}</p>
            <p class="text-slate-500">${escapeHtml(freightRequest?.pickupLocation?.city)}</p>
          </div>
        `)
        .addTo(layerGroup);
    }

    // 2. Dropoff Marker
    if (hasDropoff) {
      const dropoffCoords: [number, number] = [dropoffLat, dropoffLng];
      points.push(dropoffCoords);

      const dropoffIcon = L.divIcon({
        className: 'custom-map-icon',
        html: `
          <div class="relative flex items-center justify-center -translate-x-1/2 -translate-y-1/2 group cursor-pointer">
            <div class="relative flex h-8 w-8 items-center justify-center rounded-full bg-rose-600 text-white shadow-lg ring-2 ring-rose-300 border-2 border-slate-900">
              <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/></svg>
            </div>
            <div class="absolute -bottom-6 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-slate-900/90 px-1.5 py-0.5 text-[10px] font-bold text-white shadow">
              Destination
            </div>
          </div>
        `,
        iconSize: [32, 32],
        iconAnchor: [16, 16],
      });

      L.marker(dropoffCoords, { icon: dropoffIcon })
        .bindPopup(`
          <div class="p-1 text-xs">
            <strong class="text-rose-600 font-bold block mb-1">Dropoff Location</strong>
            <p class="font-medium text-slate-800">${escapeHtml(freightRequest?.dropoffLocation?.addressLine1) || 'Destination Point'}</p>
            <p class="text-slate-500">${escapeHtml(freightRequest?.dropoffLocation?.city)}</p>
          </div>
        `)
        .addTo(layerGroup);
    }

    // 3. Driver Live Vehicle Marker
    if (hasDriverGps) {
      const driverCoords: [number, number] = [driverLat!, driverLng!];
      points.push(driverCoords);

      const driverIcon = L.divIcon({
        className: 'custom-map-icon',
        html: `
          <div class="relative flex items-center justify-center -translate-x-1/2 -translate-y-1/2 group cursor-pointer">
            <div class="absolute -inset-2 rounded-full bg-blue-500 opacity-40 animate-pulse"></div>
            <div class="relative flex h-9 w-9 items-center justify-center rounded-full bg-blue-600 text-white shadow-xl ring-2 ring-blue-300 border-2 border-slate-900">
              <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/></svg>
            </div>
            <div class="absolute -bottom-6 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-blue-600 px-1.5 py-0.5 text-[10px] font-bold text-white shadow">
              ${escapeHtml(trip?.assignedDriver?.fullName) || 'Driver'}
            </div>
          </div>
        `,
        iconSize: [36, 36],
        iconAnchor: [18, 18],
      });

      L.marker(driverCoords, { icon: driverIcon })
        .bindPopup(`
          <div class="p-1 text-xs">
            <strong class="text-blue-600 font-bold block mb-1">Live Vehicle</strong>
            <p class="font-medium text-slate-800">${escapeHtml(trip?.assignedDriver?.fullName) || 'Driver'}</p>
            <p class="text-slate-500 font-mono">${escapeHtml(trip?.assignedVehicle?.plateNumber)}</p>
            <p class="text-[11px] text-blue-500 mt-1">Live GPS Telematics Active</p>
          </div>
        `)
        .addTo(layerGroup);
    }

    // 4. Route Polylines — all drawing decisions live in buildRouteLines so the
//    rules are unit-testable without a WebSocket driver position.
    for (const line of buildRouteLines({
      polyline: routePolyline,
      source: route?.source,
      traversedPolyline,
      traversedSource: route?.traversedSource,
      hasPickup,
      hasDropoff,
      hasDriverGps,
      pickup: [pickupLat, pickupLng],
      dropoff: [dropoffLat, dropoffLng],
      driver: [driverLat ?? 0, driverLng ?? 0],
    })) {
      L.polyline(line.points, {
        color: line.color,
        weight: line.weight,
        opacity: line.opacity,
        ...(line.dashArray ? { dashArray: line.dashArray } : {}),
      }).addTo(layerGroup);
    }

    // Fit map bounds
    if (points.length > 0) {
      const bounds = L.latLngBounds(points);
      map.fitBounds(bounds, { padding: [60, 60], maxZoom: 15 });
    }
  }, [
    hasPickup,
    hasDropoff,
    hasDriverGps,
    pickupLat,
    pickupLng,
    dropoffLat,
    dropoffLng,
    driverLat,
    driverLng,
    trip,
    freightRequest,
    routePolyline,
    traversedPolyline,
    usesRoadGeometry,
    route,
  ]);

  if (!tripId) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-200">
      <div className="relative flex flex-col w-full max-w-5xl max-h-[92vh] overflow-hidden rounded-2xl bg-card border border-border shadow-2xl text-foreground">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-6 py-4 bg-muted/20">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400">
              <Navigation className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-foreground">
                  Shipment Live Dispatch & Tracking
                </h3>
                <span
                  className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${
                    trip?.status === 'DELIVERED'
                      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      : trip?.status === 'IN_TRANSIT'
                      ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400'
                      : 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {trip?.status?.replace(/_/g, ' ').toLowerCase() || 'in transit'}
                </span>
              </div>
              <p className="text-xs text-muted-foreground font-mono">
                Trip ID: {tripId} &bull; Request No: {freightRequest?.requestNo || '—'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Live WebSocket Status indicator */}
            <div className="flex items-center gap-2 rounded-full border border-border bg-background px-3 py-1 text-xs">
              <span
                className={`h-2 w-2 rounded-full ${
                  isConnected && hasDriverGps
                    ? 'bg-emerald-500 animate-pulse'
                    : 'bg-amber-500'
                }`}
              />
              <span className="font-medium text-muted-foreground">
                {hasDriverGps ? 'Live GPS Telematics' : 'Awaiting Driver Ping'}
              </span>
            </div>

            <Button
              variant="ghost"
              size="icon"
              onClick={onClose}
              className="h-8 w-8 rounded-lg text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {isLoading ? (
            <Skeleton className="h-24 w-full rounded-xl" />
          ) : (
            <>
              {/* Telemetry Summary Cards */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                {/* Origin */}
                <div className="rounded-xl border border-border bg-muted/30 p-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400 mb-1">
                    <MapPin className="h-3.5 w-3.5" />
                    <span>Origin / Pickup</span>
                  </div>
                  <p className="text-xs font-bold text-foreground line-clamp-1">
                    {freightRequest?.pickupLocation?.addressLine1 || 'Pickup Point'}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {freightRequest?.pickupLocation?.city || 'Addis Ababa'}
                  </p>
                </div>

                {/* Destination */}
                <div className="rounded-xl border border-border bg-muted/30 p-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 mb-1">
                    <Flag className="h-3.5 w-3.5" />
                    <span>Destination / Dropoff</span>
                  </div>
                  <p className="text-xs font-bold text-foreground line-clamp-1">
                    {freightRequest?.dropoffLocation?.addressLine1 || 'Dropoff Point'}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {freightRequest?.dropoffLocation?.city || 'Addis Ababa'}
                  </p>
                </div>

                {/* Assigned Driver & Vehicle */}
                <div className="rounded-xl border border-border bg-muted/30 p-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400 mb-1">
                    <Truck className="h-3.5 w-3.5" />
                    <span>Assigned Vehicle</span>
                  </div>
                  <p className="text-xs font-bold text-foreground line-clamp-1">
                    {trip?.assignedDriver?.fullName || 'Assigned Driver'}
                  </p>
                  <p className="text-[11px] text-muted-foreground font-mono">
                    {trip?.assignedVehicle?.plateNumber || 'Plate Pending'} &bull;{' '}
                    {trip?.assignedVehicle?.brand || ''} {trip?.assignedVehicle?.model || ''}
                  </p>
                </div>

                {/* Live Distance & ETA */}
                <div className="rounded-xl border border-border bg-muted/30 p-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400 mb-1">
                    <Radio className="h-3.5 w-3.5" />
                    <span>Trip Telemetry</span>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <p className="text-base font-extrabold text-foreground">
                      {remainingKm.toFixed(1)} km
                    </p>
                    {estimatedEtaMinutes != null && (
                      <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                        &bull; ~{estimatedEtaMinutes} min
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {usesRoadGeometry
                      ? hasDriverGps
                        ? 'Road distance remaining to dropoff'
                        : 'Planned road distance'
                      : hasDriverGps
                        ? 'Straight-line distance to dropoff'
                        : 'Total direct route distance'}
                  </p>
                </div>
              </div>
            </>
          )}

          {/* Map Canvas with Controls Overlay */}
          <div className="relative rounded-2xl border border-border overflow-hidden shadow-inner bg-muted/10">
            <div
              ref={mapContainerRef}
              style={{ height: '440px', width: '100%' }}
              className="z-0"
            />

            {isLoading && (
              <div className="absolute inset-0 z-[300] bg-background/60 backdrop-blur-[2px]" />
            )}

            {/* Recenter / Focus Controls */}
            <div className="absolute top-3 right-3 z-[400] flex flex-col gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={fitMapBounds}
                className="h-9 px-3 bg-card/90 backdrop-blur-sm border border-border shadow-md hover:bg-card text-xs font-semibold"
              >
                <LocateFixed className="h-3.5 w-3.5 mr-1.5 text-blue-500" />
                Fit Route
              </Button>
            </div>

            {/* Bottom Route Status Pill */}
            <div className="absolute bottom-3 left-3 z-[400] rounded-xl bg-card/90 backdrop-blur-md border border-border px-3.5 py-2 shadow-lg max-w-sm">
              <div className="flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-500/10 text-blue-600">
                  <Truck className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-xs font-bold text-foreground">
                    {trip?.assignedDriver?.fullName || 'Driver En Route'}
                  </p>
                  <p className="text-[10px] text-muted-foreground">
                    {hasDriverGps
                      ? 'Transmitting live GPS telemetry via OpenStreetMap'
                      : 'Waiting for live GPS updates from driver device'}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-border px-6 py-4 bg-muted/20">
          <div className="flex items-center gap-4 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Origin
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-500" /> Destination
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-blue-500" /> Live Vehicle
            </span>
          </div>

          <Button variant="outline" onClick={onClose} className="px-5 font-semibold text-xs">
            Close Tracking
          </Button>
        </div>
      </div>
    </div>
  );
};
