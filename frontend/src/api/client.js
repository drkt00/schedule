import axios from "axios";
import { useAuthStore } from "../store/authStore";
const api = axios.create({
    baseURL: "/api",
    withCredentials: false
});
api.interceptors.request.use((config) => {
    const token = useAuthStore.getState().token;
    if (token) {
        config.headers = config.headers ?? {};
        config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
});
api.interceptors.response.use((response) => response, (error) => {
    if (error.response?.status === 401) {
        useAuthStore.getState().clearAuth();
    }
    return Promise.reject(error);
});
export default api;
