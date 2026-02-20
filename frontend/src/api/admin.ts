import api from "./client";
import type {
  AcademicGroup,
  AdminGroup,
  AdminSubject,
  AdminSubgroup,
  AuditLogEntry,
  LessonType,
  Subject,
  StudyCalendarSettings,
  User,
  Role,
  WeekVariant
} from "../types";

export interface AdminOverviewAnalytics {
  activeSessions: number;
  usersWithActiveSessions: number;
  totalScheduleEntries: number;
  scheduleByWeekType: Array<{ weekType: WeekVariant; count: number }>;
  scheduleByDayOfWeek: Array<{ dayOfWeek: number; count: number }>;
  changeRequests: {
    total: number;
    pending: number;
    approved: number;
    rejected: number;
  };
  estimatedTimeSavedMinutes: number;
  estimatedTimeSavedHours: number;
  studentsInSystem: number;
  teachersInSystem: number;
  averageScheduleLoadMs: number;
  uptimePercentage: number;
  paperSavedSheets: number;
  adminUpdateTimeSavedMinutes: number;
  autoResolvedIncidents: number;
  averageChangePublishMinutes: number;
  conflictReductionPercent: number;
  updatePropagationSeconds: number;
  peakActivity: Array<{ hour: string; count: number }>;
}

export interface AdminOverview {
  subjects: Array<AdminSubject>;
  groups: Array<AdminGroup>;
  subgroups: Array<AdminSubgroup>;
  deans: Array<User>;
  teachers: Array<User>;
  students: Array<User>;
  analytics: AdminOverviewAnalytics;
  scheduleSettings: StudyCalendarSettings;
}

export interface CreateUserPayload {
  username: string;
  password?: string;
  role: Role;
  groupId?: string | null;
  fullName?: string | null;
}

export interface CreateUserResult {
  user: User;
  tempPassword: string;
}

export const fetchAdminOverview = async (): Promise<AdminOverview> => {
  const { data } = await api.get<AdminOverview>("/admin/overview");
  return data;
};

export const fetchAuditLogs = async (limit = 100): Promise<AuditLogEntry[]> => {
  const { data } = await api.get<AuditLogEntry[]>("/admin/logs", {
    params: { limit }
  });
  return data;
};

export const createSubject = async (
  payload: Pick<Subject, "name" | "defaultLessonType">
): Promise<AdminSubject> => {
  const { data } = await api.post<AdminSubject>("/admin/subjects", payload);
  return data;
};

export const updateSubject = async (
  id: number,
  payload: Pick<Subject, "name" | "defaultLessonType">
): Promise<AdminSubject> => {
  const { data } = await api.put<AdminSubject>(`/admin/subjects/${id}`, payload);
  return data;
};

export const deleteSubject = async (id: number): Promise<void> => {
  await api.delete(`/admin/subjects/${id}`);
};

export const createGroup = async (
  payload: Pick<AcademicGroup, "code" | "displayName">
): Promise<AdminGroup> => {
  const { data } = await api.post<AdminGroup>("/admin/groups", payload);
  return data;
};

export const updateGroup = async (
  id: number,
  payload: Pick<AcademicGroup, "code" | "displayName">
): Promise<AdminGroup> => {
  const { data } = await api.put<AdminGroup>(`/admin/groups/${id}`, payload);
  return data;
};

export const deleteGroup = async (id: number): Promise<void> => {
  await api.delete(`/admin/groups/${id}`);
};

export const createSubgroup = async (
  groupId: string,
  payload: Pick<AdminSubgroup, "name" | "position">
): Promise<AdminSubgroup> => {
  const { data } = await api.post<AdminSubgroup>(`/admin/groups/${groupId}/subgroups`, payload);
  return data;
};

export const updateSubgroup = async (
  id: number,
  payload: Pick<AdminSubgroup, "name" | "position">
): Promise<AdminSubgroup> => {
  const { data } = await api.put<AdminSubgroup>(`/admin/subgroups/${id}`, payload);
  return data;
};

export const deleteSubgroup = async (id: number): Promise<void> => {
  await api.delete(`/admin/subgroups/${id}`);
};

export const createUser = async (payload: CreateUserPayload): Promise<CreateUserResult> => {
  const { data } = await api.post<CreateUserResult>('/admin/users', payload);
  return data;
};

export const updateUser = async (
  id: number,
  payload: Partial<Pick<User, "username" | "groupId" | "role" | "fullName">>
): Promise<User> => {
  const { data } = await api.put<User>(`/admin/users/${id}`, payload);
  return data;
};

export const deleteUser = async (id: number): Promise<void> => {
  await api.delete(`/admin/users/${id}`);
};

export const resetUserPassword = async (
  id: number,
  password?: string
): Promise<{ id: number; password: string }> => {
  const { data } = await api.post<{ id: number; password: string }>(
    `/admin/users/${id}/reset-password`,
    password ? { password } : undefined
  );
  return data;
};

export const updateStudyCalendarSettings = async (
  payload: StudyCalendarSettings
): Promise<StudyCalendarSettings> => {
  const { data } = await api.put<StudyCalendarSettings>("/admin/schedule-settings", payload);
  return data;
};
