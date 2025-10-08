import api from "@/api/client";
import type { AcademicGroup, Subject, TeacherSummary } from "@/types";

export const fetchGroups = async () => {
  const { data } = await api.get<AcademicGroup[]>("/meta/groups");
  return data;
};

export const fetchSubjects = async () => {
  const { data } = await api.get<Subject[]>("/meta/subjects");
  return data;
};

export const searchTeachers = async (query: string, limit = 10) => {
  const params = query.trim().length > 0 ? { q: query.trim(), limit } : { limit };
  const { data } = await api.get<TeacherSummary[]>("/meta/teachers", { params });
  return data;
};
