import api from "./client";
export const fetchAdminOverview = async () => {
    const { data } = await api.get("/admin/overview");
    return data;
};
export const fetchAuditLogs = async (limit = 100) => {
    const { data } = await api.get("/admin/logs", {
        params: { limit }
    });
    return data;
};
export const createSubject = async (payload) => {
    const { data } = await api.post("/admin/subjects", payload);
    return data;
};
export const updateSubject = async (id, payload) => {
    const { data } = await api.put(`/admin/subjects/${id}`, payload);
    return data;
};
export const deleteSubject = async (id) => {
    await api.delete(`/admin/subjects/${id}`);
};
export const createGroup = async (payload) => {
    const { data } = await api.post("/admin/groups", payload);
    return data;
};
export const updateGroup = async (id, payload) => {
    const { data } = await api.put(`/admin/groups/${id}`, payload);
    return data;
};
export const deleteGroup = async (id) => {
    await api.delete(`/admin/groups/${id}`);
};
export const createSubgroup = async (groupId, payload) => {
    const { data } = await api.post(`/admin/groups/${groupId}/subgroups`, payload);
    return data;
};
export const updateSubgroup = async (id, payload) => {
    const { data } = await api.put(`/admin/subgroups/${id}`, payload);
    return data;
};
export const deleteSubgroup = async (id) => {
    await api.delete(`/admin/subgroups/${id}`);
};
export const createUser = async (payload) => {
    const { data } = await api.post('/admin/users', payload);
    return data;
};
export const updateUser = async (id, payload) => {
    const { data } = await api.put(`/admin/users/${id}`, payload);
    return data;
};
export const deleteUser = async (id) => {
    await api.delete(`/admin/users/${id}`);
};
export const resetUserPassword = async (id, password) => {
    const { data } = await api.post(`/admin/users/${id}/reset-password`, password ? { password } : undefined);
    return data;
};
