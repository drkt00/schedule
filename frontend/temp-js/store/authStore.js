import { create } from "zustand";
import { persist } from "zustand/middleware";
const authStoreCreator = (set, _get) => ({
    user: null,
    token: null,
    setAuth: (user, token) => set({ user, token }),
    setUser: (user) => set((state) => ({
        user,
        token: state.token
    })),
    clearAuth: () => set({ user: null, token: null })
});
export const useAuthStore = create()(persist(authStoreCreator, {
    name: "auth-storage"
}));
export const isAdmin = (role) => role === "admin";
export const isDean = (role) => role === "dean";
export const isTeacher = (role) => role === "teacher";
export const hasAnyRole = (role, allowed) => !!role && allowed.includes(role);
