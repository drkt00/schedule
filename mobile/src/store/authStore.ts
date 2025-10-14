import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import type { Role, User } from "@/types";

interface AuthState {
  user: User | null;
  token: string | null;
  sessionToken: string | null;
  sessionExpiresAt: string | null;
  shouldPromptFullName: boolean;
  setAuth: (user: User, token: string, sessionToken: string, sessionExpiresAt: string) => void;
  setUser: (user: User) => void;
  clearAuth: () => void;
}

type Setter = (
  partial:
    | AuthState
    | Partial<AuthState>
    | ((state: AuthState) => AuthState | Partial<AuthState>)
) => void;

const createAuthState = (set: Setter): AuthState => ({
  user: null,
  token: null,
  sessionToken: null,
  sessionExpiresAt: null,
  shouldPromptFullName: false,
  setAuth: (user: User, token: string, sessionToken: string, sessionExpiresAt: string) =>
    set({
      user,
      token,
      sessionToken,
      sessionExpiresAt,
      shouldPromptFullName: user.role === "teacher" && !user.fullName
    }),
  setUser: (user: User) =>
    set((state: AuthState) => ({
      user,
      token: state.token,
      sessionToken: state.sessionToken,
      sessionExpiresAt: state.sessionExpiresAt,
      shouldPromptFullName: user.fullName
        ? false
        : state.user && state.user.role !== "teacher" && user.role === "teacher"
        ? true
        : state.shouldPromptFullName
    })),
  clearAuth: () =>
    set({
      user: null,
      token: null,
      sessionToken: null,
      sessionExpiresAt: null,
      shouldPromptFullName: false
    })
});

export const useAuthStore = create<AuthState>()(
  persist(createAuthState, {
    name: "miy-rozklad-auth",
    storage: createJSONStorage(() => AsyncStorage)
  })
);

export const isAdmin = (role: Role | undefined) => role === "admin";
export const isDean = (role: Role | undefined) => role === "dean";
export const isTeacher = (role: Role | undefined) => role === "teacher";
export const hasAnyRole = (role: Role | undefined, allowed: Role[]) =>
  !!role && allowed.includes(role);

export type { AuthState };
