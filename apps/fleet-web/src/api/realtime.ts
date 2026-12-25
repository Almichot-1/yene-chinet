import { io, type Socket } from "socket.io-client";
import { CONFIG } from "../config";
import { session } from "./session";

/**
 * Realtime Gateway (design 5.2). A FLEET_OWNER whose token carries orgId is joined to
 * room `org:{orgId}` and receives `fleet.trip.status` and `fleet.driver.status`.
 * Messages use the envelope { eventId, type, timestamp, payload }.
 */
export interface FleetLiveEvent {
  eventId: string;
  type: "fleet.trip.status" | "fleet.driver.status";
  timestamp: string;
  payload: Record<string, any>;
}

export function connectFleetRealtime(onEvent: (e: FleetLiveEvent) => void): () => void {
  const token = session.accessToken;
  if (!token) return () => undefined;
  const socket: Socket = io(CONFIG.WS_BASE_URL.replace(/\/+$/, ""), {
    auth: { token },
    transports: ["websocket", "polling"],
    reconnectionAttempts: 6,
  });
  const handler = (type: FleetLiveEvent["type"]) => (msg: any) => {
    const payload = msg && typeof msg === "object" && "payload" in msg ? msg.payload : msg;
    onEvent({ eventId: msg?.eventId ?? `${Date.now()}`, type, timestamp: msg?.timestamp ?? new Date().toISOString(), payload: payload ?? {} });
  };
  socket.on("fleet.trip.status", handler("fleet.trip.status"));
  socket.on("fleet.driver.status", handler("fleet.driver.status"));
  socket.on("connect_error", (err) => console.warn("Realtime Gateway:", err.message));
  return () => {
    socket.disconnect();
  };
}
