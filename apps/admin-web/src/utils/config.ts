export const APP_CONFIG = {
  /** API Gateway (design 8.2): every REST call goes through /api/v1. */
  API_BASE_URL: import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000/api/v1',
  /** Realtime Gateway (design 5.2): Socket.IO root namespace. */
  WS_BASE_URL: import.meta.env.VITE_WS_BASE_URL || 'http://localhost:3001',
  PAGE_SIZE_OPTIONS: [10, 20, 50, 100],
  DEFAULT_PAGE_SIZE: 10,
  DEFAULT_PAGE: 1,
};

export const CONFIG = APP_CONFIG;
