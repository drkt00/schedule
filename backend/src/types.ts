import { Request } from "express";
import { ParamsDictionary } from "express-serve-static-core";
import { ParsedQs } from "qs";

export type Role = "admin" | "dean" | "teacher" | "student";

export interface AuthenticatedUser {
  id: number;
  username: string;
  role: Role;
  groupId: string | null;
  fullName: string | null;
  mustChangePassword: boolean;
  isGuest?: boolean;
}

export type AuthenticatedRequest<
  TBody = any,
  TParams extends ParamsDictionary = ParamsDictionary,
  TQuery extends ParsedQs = ParsedQs
> = Request<TParams, any, TBody, TQuery> & { user?: AuthenticatedUser };

export const TIME_SLOTS = [
  "08:00-09:20",
  "09:30-10:50",
  "11:00-12:20",
  "12:40-14:00",
  "14:10-15:30",
  "15:40-17:00",
  "17:05-18:15",
  "18:20-19:40"
] as const;

export type TimeSlot = typeof TIME_SLOTS[number];

export const WEEK_VARIANTS = ["variant1", "variant2"] as const;

export type WeekVariant = typeof WEEK_VARIANTS[number];

export type ScheduleApplyMode = "current" | "following";

export type LessonType = "lecture" | "seminar";

export interface ScheduleSubgroup {
  name: string;
  subject: string;
  teacherId: string;
  classroom: string;
  lessonType: LessonType;
  teacherName?: string | null;
  isActive?: boolean | null;
}

export interface ScheduleEntry {
  id?: number;
  groupId: string;
  subject: string;
  teacherId: string;
  classroom: string;
  comment?: string | null;
  dayOfWeek: number;
  timeSlot: TimeSlot;
  weekType: WeekVariant;
  lessonType: LessonType;
  teacherName?: string | null;
  subgroups?: ScheduleSubgroup[] | null;
  isStreamLecture?: boolean | null;
}

export type ChangeRequestStatus = "pending" | "approved" | "rejected";

export interface ScheduleChangeDiff {
  classroom?: string;
  dayOfWeek?: number;
  timeSlot?: TimeSlot;
  weekType?: WeekVariant;
  lessonType?: LessonType;
}

export interface ScheduleChangeRequest {
  id: number;
  scheduleId: number;
  teacherId: string;
  teacherName?: string | null;
  status: ChangeRequestStatus;
  note: string | null;
  changes: ScheduleChangeDiff;
  subgroupName?: string | null;
  stream?: string | null;
  createdAt: string;
  resolvedAt: string | null;
  resolvedBy: string | null;
  resolutionNote: string | null;
  originalEntry: ScheduleEntry;
  currentEntry?: ScheduleEntry | null;
}
