import { create, type StateCreator } from "zustand";
import { persist } from "zustand/middleware";
import { Role, User } from "../types";

interface AuthState {
  user: User | null;
  token: string | null;
  setAuth: (user: User, token: string) => void;
  setUser: (user: User) => void;
  clearAuth: () => void;
}

type AuthPersist = [["zustand/persist", unknown]];

const authStoreCreator: StateCreator<AuthState, AuthPersist> = (
  set,
  _get
) => ({
  user: null,
  token: null,
  setAuth: (user, token) => set({ user, token }),
  setUser: (user) =>
    set((state) => ({
      user,
      token: state.token
    })),
  clearAuth: () => set({ user: null, token: null })
});

export const useAuthStore = create<AuthState>()(
  persist(authStoreCreator, {
    name: "auth-storage"
  })
);

export const isAdmin = (role: Role | undefined) => role === "admin";
export const isDean = (role: Role | undefined) => role === "dean";
export const isTeacher = (role: Role | undefined) => role === "teacher";
export const hasAnyRole = (role: Role | undefined, allowed: Role[]) =>
  !!role && allowed.includes(role);
