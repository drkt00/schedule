import api from "./client";
import type {
  AuthResponse,
  LoginRequest,
  ProfileUpdatePayload,
  RegisterRequest,
  User
} from "../types";

export interface ChangePasswordPayload {
  currentPassword: string;
  newPassword: string;
}

export interface GuestLoginPayload {
  groupId?: string | null;
}

export const registerUser = async (payload: RegisterRequest) => {
  const { data } = await api.post<User>("/auth/register", payload);
  return data;
};

export const loginUser = async (payload: LoginRequest) => {
  const { data } = await api.post<AuthResponse>("/auth/login", payload);
  return data;
};

export const loginGuest = async (payload?: GuestLoginPayload) => {
  const { data } = await api.post<AuthResponse>("/auth/guest", payload ?? {});
  return data;
};

export const changePassword = async (payload: ChangePasswordPayload) => {
  const { data } = await api.post<AuthResponse>("/auth/change-password", payload);
  return data;
};

export const updateProfile = async (payload: ProfileUpdatePayload) => {
  const { data } = await api.patch<User>("/auth/profile", payload);
  return data;
};

export const logoutSession = async (sessionToken: string) => {
  await api.post("/auth/logout", { sessionToken });
};
