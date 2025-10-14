import axios, { AxiosError, AxiosResponse, InternalAxiosRequestConfig } from "axios";
import { getApiBaseUrl } from "@/utils/env";
import { useAuthStore } from "@/store/authStore";
import type { AuthResponse } from "@/types";

const api = axios.create({
  baseURL: getApiBaseUrl(),
  timeout: 15000
});

const refreshClient = axios.create({
  baseURL: getApiBaseUrl(),
  timeout: 15000
});

type RetriableRequest = InternalAxiosRequestConfig & { _retry?: boolean };

let refreshPromise: Promise<AuthResponse> | null = null;

const shouldBypassRefresh = (url?: string) => {
  if (!url) {
    return false;
  }
  return [
    "/auth/login",
    "/auth/register",
    "/auth/change-password",
    "/auth/refresh",
    "/auth/logout"
  ].some((path) => url.startsWith(path));
};

const requestRefresh = (sessionToken: string) => {
  if (!refreshPromise) {
    refreshPromise = refreshClient
      .post<AuthResponse>(
        "/auth/refresh",
        { sessionToken },
        {
          headers: {
            "x-session-token": sessionToken
          }
        }
      )
      .then((response: AxiosResponse<AuthResponse>) => response.data)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
};

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const state = useAuthStore.getState();
  const token = state.token;
  if (token) {
    config.headers = config.headers ?? {};
    config.headers.Authorization = `Bearer ${token}`;
  }
  if (state.sessionToken) {
    config.headers = config.headers ?? {};
    config.headers["x-session-token"] = state.sessionToken;
  }
  return config;
});

api.interceptors.response.use(
  (response: AxiosResponse) => response,
  async (error: AxiosError) => {
    const { response, config } = error;

    if (!response || response.status !== 401) {
      return Promise.reject(error);
    }

    const requestConfig = config as RetriableRequest | undefined;
    if (!requestConfig || requestConfig._retry || shouldBypassRefresh(requestConfig.url)) {
      useAuthStore.getState().clearAuth();
      return Promise.reject(error);
    }

    const state = useAuthStore.getState();
    if (!state.sessionToken) {
      state.clearAuth();
      return Promise.reject(error);
    }

    requestConfig._retry = true;

    try {
      const refreshed = await requestRefresh(state.sessionToken);
      useAuthStore
        .getState()
        .setAuth(refreshed.user, refreshed.token, refreshed.sessionToken, refreshed.sessionExpiresAt);

      requestConfig.headers = requestConfig.headers ?? {};
      requestConfig.headers.Authorization = `Bearer ${refreshed.token}`;
      requestConfig.headers["x-session-token"] = refreshed.sessionToken;

      return api(requestConfig);
    } catch (refreshError) {
      useAuthStore.getState().clearAuth();
      return Promise.reject(refreshError);
    }
  }
);

export default api;
