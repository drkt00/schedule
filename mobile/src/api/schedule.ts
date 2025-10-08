import api from "@/api/client";
import type {
  ChangeRequestActionPayload,
  ChangeRequestStatus,
  CreateChangeRequestPayload,
  GroupSubgroupDefinition,
  ScheduleApplyMode,
  ScheduleChangeRequest,
  ScheduleEntry,
  SchedulePayload
} from "@/types";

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

export const fetchGroupSubgroups = async (groupId: string) => {
  const { data } = await api.get<GroupSubgroupDefinition[]>(
    `/schedule/groups/${encodeURIComponent(groupId)}/subgroups`
  );
  return data;
};

export const fetchTeacherChangeRequests = async () => {
  const { data } = await api.get<ScheduleChangeRequest[]>("/schedule/change-requests");
  return data;
};

export const fetchPendingChangeRequestsCount = async () => {
  const { data } = await api.get<{ count: number }>(
    "/schedule/change-requests",
    {
      params: { status: "pending", countOnly: 1 }
    }
  );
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
  const { data } = await api.post<ScheduleChangeRequest>(
    "/schedule/change-requests",
    payload
  );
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
