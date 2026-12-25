/** Fleet-owner session (tokens from identity-service). */
export interface SessionUser {
  id: string;
  fullName: string;
  phone?: string;
  email?: string | null;
  role: string;
  orgId?: string | null;
}

const ACCESS = "fleet_access_token";
const REFRESH = "fleet_refresh_token";
const USER = "fleet_user";

type Listener = () => void;
const listeners = new Set<Listener>();

export const session = {
  get accessToken(): string | null {
    return localStorage.getItem(ACCESS);
  },
  get refreshToken(): string | null {
    return localStorage.getItem(REFRESH);
  },
  get user(): SessionUser | null {
    try {
      const raw = localStorage.getItem(USER);
      return raw ? (JSON.parse(raw) as SessionUser) : null;
    } catch {
      return null;
    }
  },
  set(user: SessionUser, accessToken: string, refreshToken: string) {
    localStorage.setItem(ACCESS, accessToken);
    localStorage.setItem(REFRESH, refreshToken);
    localStorage.setItem(USER, JSON.stringify(user));
    listeners.forEach((l) => l());
  },
  setTokens(accessToken: string, refreshToken?: string, user?: SessionUser) {
    localStorage.setItem(ACCESS, accessToken);
    if (refreshToken) localStorage.setItem(REFRESH, refreshToken);
    if (user) localStorage.setItem(USER, JSON.stringify(user));
  },
  clear() {
    localStorage.removeItem(ACCESS);
    localStorage.removeItem(REFRESH);
    localStorage.removeItem(USER);
    listeners.forEach((l) => l());
  },
  subscribe(l: Listener): () => void {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
};

/** orgId claim of the current access token (set by fleet-service on first org access). */
export function tokenOrgId(): string | null {
  const t = session.accessToken;
  if (!t) return null;
  try {
    const payload = JSON.parse(atob(t.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return payload.orgId ?? null;
  } catch {
    return null;
  }
}
