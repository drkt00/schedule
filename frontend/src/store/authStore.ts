import { create, type StateCreator } from "zustand";
import { persist } from "zustand/middleware";
import { Role, User } from "../types";

const normalizeUser = (user: User): User => ({
  ...user,
  mustChangePassword: Boolean(user.mustChangePassword)
});

interface AuthState {
  user: User | null;
  token: string | null;
  // when true, frontend should prompt teacher to fill full name
  shouldPromptFullName: boolean;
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
  shouldPromptFullName: false,
  setAuth: (user, token) =>
    set({
      user: normalizeUser(user),
      token,
      shouldPromptFullName: user.role === "teacher" && !user.fullName
    }),
  setUser: (user) =>
    set((state) => ({
      user: normalizeUser(user),
      token: state.token,
      // if user now has fullName, clear prompt; otherwise detect role change to teacher
      shouldPromptFullName: user.fullName
        ? false
        : // if previous was non-teacher and now teacher -> prompt
        state.user && state.user.role !== "teacher" && user.role === "teacher"
        ? true
    : state.shouldPromptFullName
    })),
  clearAuth: () => set({ user: null, token: null, shouldPromptFullName: false })
});

export const useAuthStore = create<AuthState>()(
  persist(authStoreCreator, {
    name: "auth-storage",
    onRehydrateStorage: () => (state) => {
      if (state?.user) {
        state.user = normalizeUser(state.user);
      }
    }
  })
);

export const isAdmin = (role: Role | undefined) => role === "admin";
export const isDean = (role: Role | undefined) => role === "dean";
export const isTeacher = (role: Role | undefined) => role === "teacher";
export const hasAnyRole = (role: Role | undefined, allowed: Role[]) =>
  !!role && allowed.includes(role);
