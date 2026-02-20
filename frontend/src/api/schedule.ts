import api from "./client";
import type {
  ChangeRequestActionPayload,
  ChangeRequestStatus,
  CopyWeekRequest,
  CopyWeekResponse,
  CreateChangeRequestPayload,
  GroupSubgroupDefinition,
  ScheduleApplyMode,
  ScheduleChangeRequest,
  ScheduleEntry,
  SchedulePayload,
  UpdateLessonCommentPayload,
  TeacherSuggestion,
  TimeSlot,
  WeekVariant
} from "../types";

export const fetchSchedule = async (groupId?: string) => {
  const params = groupId ? { groupId } : undefined;
  const { data } = await api.get<ScheduleEntry[]>("/schedule", { params });
  return data;
};

export const fetchTeacherSchedule = async (teacherId: string = "self") => {
  const params = teacherId ? { teacherId } : undefined;
  const { data } = await api.get<ScheduleEntry[]>("/schedule", { params });
  return data;
};

export const createScheduleEntry = async (
  payload: SchedulePayload,
  applyMode: ScheduleApplyMode = "current"
) => {
  const { data } = await api.post<ScheduleEntry>("/schedule", payload, {
    params: { applyMode }
  });
  return data;
};

export const updateScheduleEntry = async (
  id: number,
  payload: SchedulePayload,
  applyMode: ScheduleApplyMode = "current"
) => {
  const { data } = await api.put<ScheduleEntry>(`/schedule/${id}`, payload, {
    params: { applyMode }
  });
  return data;
};

export const deleteScheduleEntry = async (id: number) => {
  await api.delete(`/schedule/${id}`);
};

export const copyScheduleWeek = async (payload: CopyWeekRequest) => {
  const { data } = await api.post<CopyWeekResponse>("/schedule/copy-week", payload);
  return data;
};

export const fetchGroupSubgroups = async (groupId: string) => {
  const { data } = await api.get<GroupSubgroupDefinition[]>(
    `/schedule/groups/${encodeURIComponent(groupId)}/subgroups`
  );
  return data;
};

export const fetchTeacherSuggestion = async (groupId: string, subject: string) => {
  const params = { groupId, subject };
  const { data } = await api.get<TeacherSuggestion | null>(
    "/schedule/suggestions/teacher",
    { params }
  );
  return data;
};

export const fetchEntrySuggestion = async (params: {
  groupId: string;
  weekType: WeekVariant;
  dayOfWeek: number;
  timeSlot: TimeSlot;
}) => {
  const { data } = await api.get<ScheduleEntry | null>(
    "/schedule/suggestions/entry",
    { params }
  );
  return data;
};

export const fetchTeacherChangeRequests = async () => {
  const { data } = await api.get<ScheduleChangeRequest[]>("/schedule/change-requests");
  return data;
};

export const fetchPendingChangeRequestsCount = async () => {
  const { data } = await api.get<{ count: number }>("/schedule/change-requests?status=pending&countOnly=1");
  return data.count ?? 0;
};

export const fetchChangeRequests = async (status?: ChangeRequestStatus) => {
  const params = status ? { status } : undefined;
  const { data } = await api.get<ScheduleChangeRequest[]>("/schedule/change-requests", {
    params
  });
  return data;
};

export const createScheduleChangeRequest = async (payload: CreateChangeRequestPayload) => {
  const { data } = await api.post<ScheduleChangeRequest>("/schedule/change-requests", payload);
  return data;
};

export const approveScheduleChangeRequest = async (
  id: number,
  payload?: ChangeRequestActionPayload
) => {
  const { data } = await api.post<ScheduleChangeRequest>(
    `/schedule/change-requests/${id}/approve`,
    payload ?? {}
  );
  return data;
};

export const rejectScheduleChangeRequest = async (
  id: number,
  payload?: ChangeRequestActionPayload
) => {
  const { data } = await api.post<ScheduleChangeRequest>(
    `/schedule/change-requests/${id}/reject`,
    payload ?? {}
  );
  return data;
};

export const updateTeacherLessonComment = async (
  id: number,
  payload: UpdateLessonCommentPayload
) => {
  const { data } = await api.patch<ScheduleEntry>(`/schedule/${id}/comment`, payload);
  return data;
};
