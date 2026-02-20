import api from "./client";
import type { AcademicGroup, StudyCalendarSettings, Subject, TeacherSummary } from "../types";

export const fetchGroups = async (limit = 200) => {
  const { data } = await api.get<AcademicGroup[]>("/meta/groups", { params: { limit } });
  return data;
};

export const searchGroups = async (query: string, limit = 25) => {
  const trimmed = query.trim();
  const params = trimmed.length > 0 ? { q: trimmed, limit } : { limit };
  const { data } = await api.get<AcademicGroup[]>("/meta/groups", { params });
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

export const fetchStudyCalendarSettings = async () => {
  const { data } = await api.get<StudyCalendarSettings>("/meta/study-calendar");
  return data;
};
