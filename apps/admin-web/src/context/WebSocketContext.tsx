import React, { createContext, useContext, useEffect, useState, useRef } from 'react';
import { io, Socket } from 'socket.io-client';
import { CONFIG } from '../utils/config';
import { useAuthStore } from '../store/authStore';
import { adminApi } from '../services/adminApi';
import { mergeFleetSnapshot, type FleetDriverPosition } from '../lib/liveFleet';

export type DriverLocationEvent = FleetDriverPosition;

export interface TripStatusChangeEvent {
  tripId: string;
  orderId?: string | null;
  status: string;
  reason?: string | null;
  at?: string;
}

export interface OrderCreatedEvent {
  orderId: string;
  customerId?: string;
  totalSantim?: number;
  requestNo?: string | null;
  at?: string;
}

export interface LiveEventItem {
  id: string;
  type: 'driver_location' | 'trip_status' | 'order_created' | 'driver_status';
  title: string;
  description: string;
  timestamp: string;
  data: any;
}

/** Realtime Gateway message envelope (design 5.2): every event has eventId, type, timestamp, payload. */
interface RealtimeMessage<P = any> {
  eventId: string;
  type: string;
  timestamp: string;
  payload: P;
}

interface WebSocketContextValue {
  socket: Socket | null;
  isConnected: boolean;
  liveDrivers: Record<string, DriverLocationEvent>;
  recentEvents: LiveEventItem[];
  clearEvents: () => void;
}

const WebSocketContext = createContext<WebSocketContextValue>({
  socket: null,
  isConnected: false,
  liveDrivers: {},
  recentEvents: [],
  clearEvents: () => {},
});

const unwrap = <P,>(msg: RealtimeMessage<P> | P): { payload: P; timestamp: string; eventId: string } => {
  const m = msg as RealtimeMessage<P>;
  if (m && typeof m === 'object' && 'payload' in m && 'type' in m) {
    return { payload: m.payload, timestamp: m.timestamp ?? new Date().toISOString(), eventId: m.eventId };
  }
  return { payload: msg as P, timestamp: new Date().toISOString(), eventId: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}` };
};

export const WebSocketProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, accessToken } = useAuthStore();
  const [isConnected, setIsConnected] = useState(false);
  const [liveDrivers, setLiveDrivers] = useState<Record<string, DriverLocationEvent>>({});
  const [recentEvents, setRecentEvents] = useState<LiveEventItem[]>([]);
  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    if (!isAuthenticated || !accessToken) {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
        setIsConnected(false);
      }
      return;
    }

    // Root namespace of the Realtime Gateway. The token decides the rooms:
    // ADMIN / SUPER_ADMIN are joined to `dispatch` automatically.
    const wsUrl = CONFIG.WS_BASE_URL.replace(/\/+$/, '');
    const socket = io(wsUrl, {
      auth: { token: accessToken },
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 10,
      reconnectionDelay: 2000,
    });
    socketRef.current = socket;

    const pushEvent = (item: LiveEventItem) => setRecentEvents((prev) => [item, ...prev.slice(0, 49)]);

    socket.on('connect', () => setIsConnected(true));
    socket.on('disconnect', () => setIsConnected(false));
    socket.on('connect_error', (err) => {
      console.warn('Realtime Gateway connection notice:', err.message);
      setIsConnected(false);
    });

    // dispatch.driver: { driverId, lat, lng, online, tripId, at } (driver online / offline).
    socket.on('dispatch.driver', (msg: RealtimeMessage) => {
      const { payload: d, timestamp, eventId } = unwrap<any>(msg);
      if (!d?.driverId) return;
      setLiveDrivers((prev) => {
        const existing = prev[d.driverId];
        const lat = d.lat ?? existing?.lat;
        const lng = d.lng ?? existing?.lng;
        if (lat === undefined || lat === null || lng === undefined || lng === null) {
          if (!existing) return prev;
        }
        return {
          ...prev,
          [d.driverId]: {
            driverId: d.driverId,
            lat: Number(lat),
            lng: Number(lng),
            isOnline: Boolean(d.online),
            activeTripId: d.tripId ?? existing?.activeTripId ?? null,
            updatedAt: d.at ?? timestamp,
          },
        };
      });
      pushEvent({
        id: eventId,
        type: 'driver_status',
        title: `Driver ${String(d.driverId).slice(0, 8)} ${d.online ? 'online' : 'offline'}`,
        description: d.online ? 'Driver went online' : 'Driver went offline',
        timestamp: d.at ?? timestamp,
        data: d,
      });
    });

    // driver.location / trip.location: live position. trip.location carries the tripId only,
    // so the driver is found through activeTripId.
    const handleLocation = (msg: RealtimeMessage) => {
      const { payload: d, timestamp } = unwrap<any>(msg);
      if (d?.lat === undefined || d?.lng === undefined) return;
      setLiveDrivers((prev) => {
        const driverId: string | undefined =
          d.driverId ?? Object.values(prev).find((p) => d.tripId && p.activeTripId === d.tripId)?.driverId;
        if (!driverId) return prev;
        return {
          ...prev,
          [driverId]: {
            driverId,
            lat: Number(d.lat),
            lng: Number(d.lng),
            isOnline: true,
            activeTripId: d.tripId ?? prev[driverId]?.activeTripId ?? null,
            updatedAt: d.at ?? timestamp,
          },
        };
      });
    };
    socket.on('driver.location', handleLocation);
    socket.on('trip.location', handleLocation);

    // trip.status: { tripId, orderId, status, reason, at }
    socket.on('trip.status', (msg: RealtimeMessage) => {
      const { payload: data, timestamp, eventId } = unwrap<TripStatusChangeEvent>(msg);
      if (!data?.tripId) return;
      pushEvent({
        id: eventId,
        type: 'trip_status',
        title: `Trip ${data.tripId.slice(0, 8)} status changed`,
        description: `Status is now ${String(data.status).replace(/_/g, ' ').toLowerCase()}${data.reason ? ` (${data.reason})` : ''}`,
        timestamp: data.at ?? timestamp,
        data,
      });
      if (data.status === 'DELIVERED' || data.status === 'CANCELLED' || data.status === 'FAILED') {
        setLiveDrivers((prev) => {
          const entry = Object.values(prev).find((p) => p.activeTripId === data.tripId);
          return entry ? { ...prev, [entry.driverId]: { ...entry, activeTripId: null } } : prev;
        });
      }
    });

    // order.created: { orderId, customerId, totalSantim, requestNo, at }
    socket.on('order.created', (msg: RealtimeMessage) => {
      const { payload: data, timestamp, eventId } = unwrap<OrderCreatedEvent>(msg);
      if (!data?.orderId) return;
      pushEvent({
        id: eventId,
        type: 'order_created',
        title: `New order ${data.requestNo ?? data.orderId.slice(0, 8)}`,
        description:
          typeof data.totalSantim === 'number' ? `Quoted total ${(data.totalSantim / 100).toLocaleString()} ETB` : 'New freight order created',
        timestamp: data.at ?? timestamp,
        data,
      });
    });

    // Seed the map from /admin/dispatch/map so the fleet is visible before the first live update.
    let cancelled = false;
    adminApi
      .getLiveFleet()
      .then((res) => {
        if (cancelled) return;
        setLiveDrivers((prev) => mergeFleetSnapshot(prev, res.data));
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        console.warn('Admin live fleet snapshot failed:', err instanceof Error ? err.message : String(err));
      });

    return () => {
      cancelled = true;
      socket.disconnect();
      socketRef.current = null;
      setIsConnected(false);
    };
  }, [isAuthenticated, accessToken]);

  const clearEvents = () => setRecentEvents([]);

  return (
    <WebSocketContext.Provider value={{ socket: socketRef.current, isConnected, liveDrivers, recentEvents, clearEvents }}>
      {children}
    </WebSocketContext.Provider>
  );
};

export const useAdminWebSocket = () => useContext(WebSocketContext);
