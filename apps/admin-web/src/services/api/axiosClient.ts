import axios from 'axios';
import { CONFIG } from '../../utils/config';

export const axiosClient = axios.create({
  baseURL: CONFIG.API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Attach the access token (RS256 JWT from identity-service).
axiosClient.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('admin_access_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

let refreshing: Promise<string | null> | null = null;

/** POST /auth/refresh {refreshToken} -> data.tokens.{access,refresh}.token (refresh is rotated each time). */
async function refreshAccessToken(): Promise<string | null> {
  const refreshToken = localStorage.getItem('admin_refresh_token');
  if (!refreshToken) throw new Error('No refresh token available');
  const { data } = await axios.post(`${CONFIG.API_BASE_URL}/auth/refresh`, { refreshToken });
  const newAccessToken: string | undefined = data?.data?.tokens?.access?.token;
  const newRefreshToken: string | undefined = data?.data?.tokens?.refresh?.token;
  if (!newAccessToken) return null;
  localStorage.setItem('admin_access_token', newAccessToken);
  // The refresh token is rotated on every use; reusing the old one revokes the whole session family.
  if (newRefreshToken) localStorage.setItem('admin_refresh_token', newRefreshToken);
  return newAccessToken;
}

axiosClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    const url: string = originalRequest?.url ?? '';

    if (
      error.response?.status === 401 &&
      !originalRequest?._retry &&
      !url.includes('/auth/login') &&
      !url.includes('/auth/refresh')
    ) {
      originalRequest._retry = true;
      try {
        // One refresh at a time: parallel 401s wait for the same rotation.
        refreshing = refreshing ?? refreshAccessToken().finally(() => {
          refreshing = null;
        });
        const newAccessToken = await refreshing;
        if (newAccessToken) {
          originalRequest.headers['Authorization'] = `Bearer ${newAccessToken}`;
          return axiosClient(originalRequest);
        }
      } catch (refreshError) {
        localStorage.removeItem('admin_access_token');
        localStorage.removeItem('admin_refresh_token');
        localStorage.removeItem('admin_user');
        if (window.location.pathname !== '/login') {
          window.location.href = '/login';
        }
        return Promise.reject(refreshError);
      }
    }

    return Promise.reject(error);
  }
);
