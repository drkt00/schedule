export type Role = "admin" | "dean" | "teacher" | "student";

export const ROLE_LABEL: Record<Role, string> = {
  admin: "Адміністратор",
  dean: "Деканат",
  teacher: "Викладач",
  student: "Студент"
};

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

export const LESSON_TYPES = ["lecture", "seminar"] as const;

export type LessonType = typeof LESSON_TYPES[number];

export type ScheduleApplyMode = "current" | "following";

export const WEEK_VARIANT_LABEL: Record<WeekVariant, string> = {
  variant1: "1-й варіант",
  variant2: "2-й варіант"
};

export const LESSON_TYPE_LABEL: Record<LessonType, string> = {
  lecture: "Лекція",
  seminar: "Семінар"
};

export interface User {
  id: number;
  username: string;
  role: Role;
  groupId: string | null;
  fullName: string | null;
  mustChangePassword: boolean;
}

export interface AuthResponse {
  token: string;
  user: User;
  sessionToken: string;
  sessionExpiresAt: string;
}

export interface LoginRequest {
  username: string;
  password: string;
}

export type RegisterRequest = LoginRequest;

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
  id: number;
  groupId: string;
  subject: string;
  teacherId: string;
  classroom: string;
  dayOfWeek: number;
  timeSlot: TimeSlot;
  weekType: WeekVariant;
  lessonType: LessonType;
  teacherName?: string | null;
  subgroups?: ScheduleSubgroup[] | null;
  // When true, indicates this is a stream lecture
  isStreamLecture?: boolean | null;
}

export interface SchedulePayload extends Omit<ScheduleEntry, "id"> {
  // When true, allow multiple groups in the same classroom for this entry (editor/dean control)
  allowClassroomOverlap?: boolean | null;
  // When true, this entry is a stream lecture (visual indicator)
  isStreamLecture?: boolean | null;
}

export interface CopyWeekRequest {
  groupId: string;
  sourceWeekType: WeekVariant;
  targetWeekType: WeekVariant;
}

export interface CopyWeekResponse {
  entries: ScheduleEntry[];
  inserted: number;
  removed: number;
}

export interface TeacherSuggestion {
  teacherId: string;
  teacherName: string | null;
  occurrences: number;
}

export interface ScheduleConflict {
  type: "teacher" | "classroom";
  teacherId: string;
  teacherName: string | null;
  existingClassroom: string;
  candidateClassroom: string;
  dayOfWeek: number;
  timeSlot: TimeSlot;
  weekType: WeekVariant;
  entryId: number;
  entryGroupId: string;
  entrySubject: string;
  subgroupName?: string;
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

export interface CreateChangeRequestPayload {
  scheduleId: number;
  changes: ScheduleChangeDiff;
  note?: string;
  subgroupName?: string | null;
  stream?: string | null;
  remove?: boolean | null;
  allowClassroomOverlap?: boolean | null;
  isStreamLecture?: boolean | null;
}

export interface ChangeRequestActionPayload {
  resolutionNote?: string;
}

export interface GroupSubgroupDefinition {
  name: string;
  position: number;
}

export interface AcademicGroup {
  code: string;
  displayName: string;
}

export interface Subject {
  name: string;
  defaultLessonType: LessonType;
}

export interface AdminSubject extends Subject {
  id: number;
}

export interface AdminGroup extends AcademicGroup {
  id: number;
}

export interface AdminSubgroup {
  id: number;
  groupId: string;
  name: string;
  position: number;
}

export interface AuditLogEntry {
  id: number;
  userId: number | null;
  username: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  details: string | null;
  createdAt: string;
}

export interface TeacherSummary {
  username: string;
  fullName: string | null;
}

export interface ProfileUpdatePayload {
  fullName?: string | null;
  groupId?: string | null;
}

export interface MoveSchedulePayload {
  id: number;
  dayOfWeek: number;
  timeSlot: TimeSlot;
}

export interface ScheduleImportSubgroupPayload {
  name?: string;
  subject?: string;
  teacherId?: string;
  classroom?: string;
  lessonType?: LessonType;
  isActive?: boolean | null;
}

export interface ScheduleImportEntryPayload {
  subject: string;
  teacherId: string;
  classroom: string;
  dayOfWeek: number;
  timeSlot: TimeSlot;
  weekType: WeekVariant;
  lessonType?: LessonType;
  isStreamLecture?: boolean | null;
  subgroups?: ScheduleImportSubgroupPayload[];
}

export interface ScheduleImportGroupPayload {
  sourceGroupId?: string | null;
  targetGroupId: string;
  clearExisting?: boolean;
  entries: ScheduleImportEntryPayload[];
}

export interface ScheduleImportRequest {
  groups: ScheduleImportGroupPayload[];
}

export interface ScheduleImportResponse {
  inserted: number;
  clearedGroups: string[];
  entries: ScheduleEntry[];
}
