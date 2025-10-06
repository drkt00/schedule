import api from "./client";
export const fetchSchedule = async (groupId) => {
    const params = groupId ? { groupId } : undefined;
    const { data } = await api.get("/schedule", { params });
    return data;
};
export const fetchTeacherSchedule = async (teacherId = "self") => {
    const params = teacherId ? { teacherId } : undefined;
    const { data } = await api.get("/schedule", { params });
    return data;
};
export const createScheduleEntry = async (payload, applyMode = "current") => {
    const { data } = await api.post("/schedule", payload, {
        params: { applyMode }
    });
    return data;
};
export const updateScheduleEntry = async (id, payload, applyMode = "current") => {
    const { data } = await api.put(`/schedule/${id}`, payload, {
        params: { applyMode }
    });
    return data;
};
export const deleteScheduleEntry = async (id) => {
    await api.delete(`/schedule/${id}`);
};
export const fetchGroupSubgroups = async (groupId) => {
    const { data } = await api.get(`/schedule/groups/${encodeURIComponent(groupId)}/subgroups`);
    return data;
};
export const fetchTeacherChangeRequests = async () => {
    const { data } = await api.get("/schedule/change-requests");
    return data;
};
export const fetchPendingChangeRequestsCount = async () => {
    const { data } = await api.get("/schedule/change-requests?status=pending&countOnly=1");
    return data.count ?? 0;
};
export const fetchChangeRequests = async (status) => {
    const params = status ? { status } : undefined;
    const { data } = await api.get("/schedule/change-requests", {
        params
    });
    return data;
};
export const createScheduleChangeRequest = async (payload) => {
    const { data } = await api.post("/schedule/change-requests", payload);
    return data;
};
export const approveScheduleChangeRequest = async (id, payload) => {
    const { data } = await api.post(`/schedule/change-requests/${id}/approve`, payload ?? {});
    return data;
};
export const rejectScheduleChangeRequest = async (id, payload) => {
    const { data } = await api.post(`/schedule/change-requests/${id}/reject`, payload ?? {});
    return data;
};
