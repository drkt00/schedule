import axios, { AxiosError, AxiosResponse, InternalAxiosRequestConfig } from "axios";
import { getApiBaseUrl } from "@/utils/env";
import { useAuthStore } from "@/store/authStore";

const api = axios.create({
  baseURL: getApiBaseUrl(),
  timeout: 15000
});

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = useAuthStore.getState().token;
  if (token) {
    config.headers = config.headers ?? {};
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response: AxiosResponse) => response,
  (error: AxiosError) => {
    if (error.response?.status === 401) {
      useAuthStore.getState().clearAuth();
    }
    return Promise.reject(error);
  }
);

export default api;
