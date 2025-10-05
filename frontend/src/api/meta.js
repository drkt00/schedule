import api from "./client";
export const fetchGroups = async () => {
    const { data } = await api.get("/meta/groups");
    return data;
};
export const fetchSubjects = async () => {
    const { data } = await api.get("/meta/subjects");
    return data;
};
export const searchTeachers = async (query, limit = 10) => {
    const params = query.trim().length > 0 ? { q: query.trim(), limit } : { limit };
    const { data } = await api.get("/meta/teachers", { params });
    return data;
};
