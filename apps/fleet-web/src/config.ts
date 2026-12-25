/** API Gateway (design 8.2) and Realtime Gateway (design 5.2). */
export const CONFIG = {
  API_BASE_URL: (import.meta.env.VITE_API_BASE_URL as string | undefined) || "http://localhost:3000/api/v1",
  WS_BASE_URL: (import.meta.env.VITE_WS_BASE_URL as string | undefined) || "http://localhost:3001",
};
