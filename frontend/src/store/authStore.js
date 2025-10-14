import { create } from "zustand";
import { persist } from "zustand/middleware";
const authStoreCreator = (set, _get) => ({
    user: null,
    token: null,
    sessionToken: null,
    sessionExpiresAt: null,
    shouldPromptFullName: false,
    setAuth: (user, token, sessionToken, sessionExpiresAt) => set({
        user,
        token,
        sessionToken,
        sessionExpiresAt,
        shouldPromptFullName: user.role === "teacher" && !user.fullName
    }),
    setUser: (user) => set((state) => ({
        user,
        token: state.token,
        sessionToken: state.sessionToken,
        sessionExpiresAt: state.sessionExpiresAt,
        // if user now has fullName, clear prompt; otherwise detect role change to teacher
        shouldPromptFullName: user.fullName
            ? false
            : // if previous was non-teacher and now teacher -> prompt
                state.user && state.user.role !== "teacher" && user.role === "teacher"
                    ? true
                    : state.shouldPromptFullName
    })),
    clearAuth: () => set({ user: null, token: null, sessionToken: null, sessionExpiresAt: null, shouldPromptFullName: false })
});
export const useAuthStore = create()(persist(authStoreCreator, {
    name: "auth-storage"
}));
export const isAdmin = (role) => role === "admin";
export const isDean = (role) => role === "dean";
export const isTeacher = (role) => role === "teacher";
export const hasAnyRole = (role, allowed) => !!role && allowed.includes(role);
