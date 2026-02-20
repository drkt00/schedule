import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  fetchAdminOverview,
  fetchAuditLogs,
  createSubject,
  updateSubject,
  deleteSubject,
  createGroup,
  updateGroup,
  deleteGroup,
  createSubgroup,
  updateSubgroup,
  deleteSubgroup,
  createUser,
  updateUser,
  deleteUser,
  resetUserPassword,
  updateStudyCalendarSettings,
  type AdminOverview,
  type CreateUserPayload
} from "../api/admin";
import {
  approveScheduleChangeRequest,
  fetchChangeRequests,
  rejectScheduleChangeRequest
} from "../api/schedule";
import {
  LESSON_TYPES,
  LESSON_TYPE_LABEL,
  WEEK_VARIANT_LABEL,
  ROLE_LABEL,
  type AdminSubject,
  type AdminGroup,
  type AdminSubgroup,
  type AuditLogEntry,
  type LessonType,
  type ChangeRequestStatus,
  type ScheduleChangeRequest,
  type User,
  type Role,
  type StudyCalendarSettings,
  type WeekVariant
} from "../types";
import { useAuthStore, isAdmin } from "../store/authStore";
import { logoutSession } from "../api/auth";
import AdminAnalytics from "../components/AdminAnalytics";
import { applyStudyCalendarSettings } from "../utils/dateHelpers";

const TABS = [
  { key: "subjects", label: "Предмети" },
  { key: "groups", label: "Групи" },
  { key: "subgroups", label: "Підгрупи" },
  { key: "deans", label: "Деканат" },
  { key: "teachers", label: "Викладачі" },
  { key: "students", label: "Студенти" },
  { key: "changeRequests", label: "Запити викладачів" },
  { key: "settings", label: "Навчальний календар" },
  { key: "logs", label: "Журнал дій" },
  { key: "analytics", label: "Аналітика" }
] as const;

type TabKey = (typeof TABS)[number]["key"];

type SubjectFormState = {
  name: string;
  defaultLessonType: LessonType;
};

type GroupFormState = {
  code: string;
  displayName: string;
};

type SubgroupFormState = {
  name: string;
  position: number;
};

type UserFormState = {
  username: string;
  fullName: string;
  groupId: string | null;
  role: Role;
};

type CreateUserFormState = {
  username: string;
  password: string;
  fullName: string;
  groupId: string;
};

const DEFAULT_SUBJECT_FORM: SubjectFormState = {
  name: "",
  defaultLessonType: LESSON_TYPES[0]
};

const DEFAULT_GROUP_FORM: GroupFormState = {
  code: "",
  displayName: ""
};

const DEFAULT_SUBGROUP_FORM: SubgroupFormState = {
  name: "",
  position: 1
};

const DEFAULT_USER_FORM: UserFormState = {
  username: "",
  fullName: "",
  groupId: null,
  role: "student"
};

const DEFAULT_CREATE_USER_FORM: CreateUserFormState = {
  username: "",
  password: "",
  fullName: "",
  groupId: ""
};

const ROLE_OPTIONS: Role[] = ["admin", "dean", "teacher", "student"];

const SEARCH_PLACEHOLDERS: Record<TabKey, string> = {
  subjects: "Пошук за назвою предмета",
  groups: "Пошук групи або коду",
  subgroups: "Пошук підгруп чи групи",
  deans: "Пошук співробітника деканату",
  teachers: "Пошук викладача чи ролі",
  students: "Пошук студента, ролі чи групи",
  changeRequests: "Пошук у запитах на зміни",
  settings: "",
  logs: "Пошук у журналі",
  analytics: ""
};

const DEFAULT_STUDY_CALENDAR_SETTINGS: StudyCalendarSettings = {
  studyStartDate: "2025-09-01",
  startWeekVariant: "variant1"
};

const DAY_LABELS = [
  "Понеділок",
  "Вівторок",
  "Середа",
  "Четвер",
  "П’ятниця",
  "Субота",
  "Неділя"
];

const CHANGE_STATUS_FILTERS: Array<{ value: ChangeRequestStatus | "all"; label: string }> = [
  { value: "all", label: "Усі" },
  { value: "pending", label: "Очікують" },
  { value: "approved", label: "Схвалені" },
  { value: "rejected", label: "Відхилені" }
];

const CHANGE_STATUS_LABEL: Record<ChangeRequestStatus, string> = {
  pending: "Очікує",
  approved: "Схвалено",
  rejected: "Відхилено"
};

const AdminPage = () => {
  const navigate = useNavigate();
  const { user, clearAuth, sessionToken } = useAuthStore();
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [activeTab, setActiveTab] = useState<TabKey>("subjects");
  const [loading, setLoading] = useState(false);
  const [logsLoading, setLogsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [mutationBusy, setMutationBusy] = useState(false);

  const [changeRequests, setChangeRequests] = useState<ScheduleChangeRequest[]>([]);
  const [changeRequestsLoading, setChangeRequestsLoading] = useState(false);
  const [changeRequestsError, setChangeRequestsError] = useState<string | null>(null);
  const [changeStatusFilter, setChangeStatusFilter] = useState<ChangeRequestStatus | "all">("pending");
  const [actionModal, setActionModal] = useState<
    | {
        mode: "approve" | "reject";
        request: ScheduleChangeRequest;
      }
    | null
  >(null);
  const [actionNote, setActionNote] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [studyCalendarForm, setStudyCalendarForm] = useState<StudyCalendarSettings>({
    ...DEFAULT_STUDY_CALENDAR_SETTINGS
  });
  const [studyCalendarSaving, setStudyCalendarSaving] = useState(false);

  const [newSubject, setNewSubject] = useState<SubjectFormState>({ ...DEFAULT_SUBJECT_FORM });
  const [editingSubjectId, setEditingSubjectId] = useState<number | null>(null);
  const [subjectForm, setSubjectForm] = useState<SubjectFormState>({ ...DEFAULT_SUBJECT_FORM });

  const [newGroup, setNewGroup] = useState<GroupFormState>({ ...DEFAULT_GROUP_FORM });
  const [editingGroupId, setEditingGroupId] = useState<number | null>(null);
  const [groupForm, setGroupForm] = useState<GroupFormState>({ ...DEFAULT_GROUP_FORM });

  const [editingSubgroupId, setEditingSubgroupId] = useState<number | null>(null);
  const [subgroupForm, setSubgroupForm] = useState<SubgroupFormState>({ ...DEFAULT_SUBGROUP_FORM });
  const [newSubgroupForms, setNewSubgroupForms] = useState<Record<string, SubgroupFormState>>({});

  const [editingDeanId, setEditingDeanId] = useState<number | null>(null);
  const [editingTeacherId, setEditingTeacherId] = useState<number | null>(null);
  const [editingStudentId, setEditingStudentId] = useState<number | null>(null);
  const [userForm, setUserForm] = useState<UserFormState>({ ...DEFAULT_USER_FORM });
  const [createUserForms, setCreateUserForms] = useState<Record<"teacher" | "student" | "dean", CreateUserFormState>>({
    teacher: { ...DEFAULT_CREATE_USER_FORM },
    student: { ...DEFAULT_CREATE_USER_FORM },
    dean: { ...DEFAULT_CREATE_USER_FORM }
  });

  const handleSignOut = async () => {
    if (sessionToken) {
      try {
        await logoutSession(sessionToken);
      } catch (err) {
        // ignore network or server errors during logout
      }
    }
    clearAuth();
    navigate("/");
  };

  const [searchQueries, setSearchQueries] = useState<Record<TabKey, string>>({
    subjects: "",
    groups: "",
    subgroups: "",
    deans: "",
    teachers: "",
    students: "",
    changeRequests: "",
    settings: "",
    logs: "",
    analytics: ""
  });

  const hasAdminAccess = isAdmin(user?.role);
  const currentSearch = searchQueries[activeTab] ?? "";
  const showSearch = activeTab !== "analytics" && activeTab !== "settings";

  useEffect(() => {
    if (user && !hasAdminAccess) {
      navigate("/editor", { replace: true });
    }
  }, [user, hasAdminAccess, navigate]);

  const groupedSubgroups = useMemo(() => {
    if (!overview) {
      return new Map<string, AdminSubgroup[]>();
    }
    const map = new Map<string, AdminSubgroup[]>();
    overview.subgroups.forEach((item) => {
      const current = map.get(item.groupId) ?? [];
      current.push(item);
      map.set(item.groupId, current);
    });
    overview.groups.forEach((group) => {
      if (!map.has(group.code)) {
        map.set(group.code, []);
      }
    });
    return map;
  }, [overview]);

  useEffect(() => {
    if (!hasAdminAccess) {
      return;
    }
    void loadOverview();
    void loadLogs();
  }, [hasAdminAccess]);

  useEffect(() => {
    setError(null);
    setStatus(null);
  }, [activeTab]);

  useEffect(() => {
    if (!hasAdminAccess || activeTab !== "changeRequests") {
      return;
    }
    void loadChangeRequests(changeStatusFilter);
  }, [activeTab, hasAdminAccess, changeStatusFilter]);

  const handleSearchChange = (value: string) => {
    setSearchQueries((prev) => ({
      ...prev,
      [activeTab]: value
    }));
  };

  const loadOverview = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAdminOverview();
      setOverview(data);
      setStudyCalendarForm(data.scheduleSettings ?? { ...DEFAULT_STUDY_CALENDAR_SETTINGS });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Не вдалося завантажити дані";
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  const loadLogs = async () => {
    setLogsLoading(true);
    try {
      const data = await fetchAuditLogs(150);
      setLogs(data);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Не вдалося завантажити журнал";
      setError(message);
    } finally {
      setLogsLoading(false);
    }
  };

  const refreshAdminData = async () => {
    await loadOverview();
    void loadLogs();
  };

  const loadChangeRequests = async (statusOverride?: ChangeRequestStatus | "all") => {
    const targetStatus = statusOverride ?? changeStatusFilter;
    setChangeRequestsLoading(true);
    setChangeRequestsError(null);
    try {
      const data = await fetchChangeRequests(targetStatus === "all" ? undefined : targetStatus);
      setChangeRequests(data);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Не вдалося завантажити запити";
      setChangeRequestsError(message);
    } finally {
      setChangeRequestsLoading(false);
    }
  };

  const handleRefreshChangeRequests = async () => {
    await loadChangeRequests(changeStatusFilter);
  };

  const openActionModal = (request: ScheduleChangeRequest, mode: "approve" | "reject") => {
    setActionModal({ mode, request });
    setActionNote("");
    setActionError(null);
  };

  const closeActionModal = () => {
    setActionModal(null);
    setActionNote("");
    setActionError(null);
  };

  const handleSubmitAction = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!actionModal) {
      return;
    }

    setActionBusy(true);
    setActionError(null);
    try {
      const trimmedNote = actionNote.trim();
      const payload = trimmedNote ? { resolutionNote: trimmedNote } : undefined;
      const { request, mode } = actionModal;
      if (mode === "approve") {
        await approveScheduleChangeRequest(request.id, payload);
        setStatus("Запит схвалено");
      } else {
        await rejectScheduleChangeRequest(request.id, payload);
        setStatus("Запит відхилено");
      }
      closeActionModal();
      await loadChangeRequests(changeStatusFilter);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Не вдалося оновити запит";
      setActionError(message);
    } finally {
      setActionBusy(false);
    }
  };

  const formatDateTime = (value: string | null) => {
    if (!value) {
      return "—";
    }
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      return value;
    }
    return date.toLocaleString("uk-UA", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit"
    });
  };

  const findRequestSubgroup = (request: ScheduleChangeRequest) => {
    if (!request.subgroupName) {
      return undefined;
    }
    return request.originalEntry.subgroups?.find((item) => item.name === request.subgroupName);
  };

  const getOriginalClassroom = (request: ScheduleChangeRequest) => {
    const subgroup = findRequestSubgroup(request);
    return subgroup?.classroom ?? request.originalEntry.classroom;
  };

  const getOriginalLessonType = (request: ScheduleChangeRequest) => {
    const subgroup = findRequestSubgroup(request);
    return subgroup?.lessonType ?? request.originalEntry.lessonType;
  };

  const buildChangeItems = (request: ScheduleChangeRequest) => {
    const items: Array<{ label: string; from: string; to: string }> = [];

    if (request.changes.classroom) {
      items.push({
        label: "Аудиторія",
        from: getOriginalClassroom(request) || "—",
        to: request.changes.classroom
      });
    }
    if (typeof request.changes.dayOfWeek === "number") {
      const fromLabel = DAY_LABELS[request.originalEntry.dayOfWeek] ?? String(request.originalEntry.dayOfWeek + 1);
      const toLabel = DAY_LABELS[request.changes.dayOfWeek] ?? String(request.changes.dayOfWeek + 1);
      items.push({
        label: "День",
        from: fromLabel,
        to: toLabel
      });
    }
    if (request.changes.timeSlot) {
      items.push({
        label: "Пара",
        from: request.originalEntry.timeSlot,
        to: request.changes.timeSlot
      });
    }
    if (request.changes.weekType) {
      items.push({
        label: "Тиждень",
        from: WEEK_VARIANT_LABEL[request.originalEntry.weekType] ?? request.originalEntry.weekType,
        to: WEEK_VARIANT_LABEL[request.changes.weekType] ?? request.changes.weekType
      });
    }
    if (request.changes.lessonType) {
      items.push({
        label: "Тип заняття",
        from: LESSON_TYPE_LABEL[getOriginalLessonType(request)] ?? getOriginalLessonType(request),
        to: LESSON_TYPE_LABEL[request.changes.lessonType] ?? request.changes.lessonType
      });
    }

    return items;
  };

  const hasCurrentEntryChanged = (request: ScheduleChangeRequest) => {
    if (!request.currentEntry) {
      return false;
    }
    try {
      return JSON.stringify(request.currentEntry) !== JSON.stringify(request.originalEntry);
    } catch (error) {
      return true;
    }
  };

  const handleCreateSubject = async () => {
    if (!newSubject.name.trim()) {
      setError("Вкажіть назву предмету");
      return;
    }
    setMutationBusy(true);
    try {
      await createSubject({
        name: newSubject.name.trim(),
        defaultLessonType: newSubject.defaultLessonType
      });
      setNewSubject({ ...DEFAULT_SUBJECT_FORM });
      setStatus("Предмет додано");
      await refreshAdminData();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Не вдалося створити предмет";
      setError(message);
    } finally {
      setMutationBusy(false);
    }
  };

  const startSubjectEdit = (subject: AdminSubject) => {
    setEditingSubjectId(subject.id);
    setSubjectForm({ name: subject.name, defaultLessonType: subject.defaultLessonType });
  };

  const cancelSubjectEdit = () => {
    setEditingSubjectId(null);
    setSubjectForm({ ...DEFAULT_SUBJECT_FORM });
  };

  const handleUpdateSubject = async () => {
    if (!editingSubjectId) {
      return;
    }
    if (!subjectForm.name.trim()) {
      setError("Назва не може бути порожньою");
      return;
    }
    setMutationBusy(true);
    try {
      await updateSubject(editingSubjectId, {
        name: subjectForm.name.trim(),
        defaultLessonType: subjectForm.defaultLessonType
      });
      setStatus("Предмет оновлено");
      setEditingSubjectId(null);
      setSubjectForm({ ...DEFAULT_SUBJECT_FORM });
      await refreshAdminData();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Не вдалося оновити предмет";
      setError(message);
    } finally {
      setMutationBusy(false);
    }
  };

  const handleDeleteSubject = async (subject: AdminSubject) => {
    if (!confirm(`Видалити предмет "${subject.name}"?`)) {
      return;
    }
    setMutationBusy(true);
    try {
      await deleteSubject(subject.id);
      setStatus("Предмет видалено");
      await refreshAdminData();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Не вдалося видалити предмет";
      setError(message);
    } finally {
      setMutationBusy(false);
    }
  };

  const handleCreateGroup = async () => {
    if (!newGroup.code.trim() || !newGroup.displayName.trim()) {
      setError("Заповніть код та назву групи");
      return;
    }
    setMutationBusy(true);
    try {
      await createGroup({
        code: newGroup.code.trim(),
        displayName: newGroup.displayName.trim()
      });
      setStatus("Групу додано");
      setNewGroup({ ...DEFAULT_GROUP_FORM });
      await refreshAdminData();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Не вдалося створити групу";
      setError(message);
    } finally {
      setMutationBusy(false);
    }
  };

  const startGroupEdit = (group: AdminGroup) => {
    setEditingGroupId(group.id);
    setGroupForm({ code: group.code, displayName: group.displayName });
  };

  const cancelGroupEdit = () => {
    setEditingGroupId(null);
    setGroupForm({ ...DEFAULT_GROUP_FORM });
  };

  const handleUpdateGroup = async () => {
    if (!editingGroupId) {
      return;
    }
    if (!groupForm.code.trim() || !groupForm.displayName.trim()) {
      setError("Код та назва групи обов'язкові");
      return;
    }
    setMutationBusy(true);
    try {
      await updateGroup(editingGroupId, {
        code: groupForm.code.trim(),
        displayName: groupForm.displayName.trim()
      });
      setStatus("Групу оновлено");
      setEditingGroupId(null);
      setGroupForm({ ...DEFAULT_GROUP_FORM });
      await refreshAdminData();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Не вдалося оновити групу";
      setError(message);
    } finally {
      setMutationBusy(false);
    }
  };

  const handleDeleteGroup = async (group: AdminGroup) => {
    if (!confirm(`Видалити групу ${group.displayName}?`)) {
      return;
    }
    setMutationBusy(true);
    try {
      await deleteGroup(group.id);
      setStatus("Групу видалено");
      await refreshAdminData();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Не вдалося видалити групу";
      setError(message);
    } finally {
      setMutationBusy(false);
    }
  };

  const getSubgroupForm = (groupId: string): SubgroupFormState => {
    return newSubgroupForms[groupId] ?? { ...DEFAULT_SUBGROUP_FORM };
  };

  const setSubgroupFormForGroup = (groupId: string, form: SubgroupFormState) => {
    setNewSubgroupForms((prev) => ({
      ...prev,
      [groupId]: form
    }));
  };

  const handleCreateSubgroup = async (group: AdminGroup) => {
    const form = getSubgroupForm(group.code);
    if (!form.name.trim() || !Number.isInteger(form.position) || form.position < 1) {
      setError("Назва підгрупи та позиція обов'язкові");
      return;
    }
    setMutationBusy(true);
    try {
      await createSubgroup(group.code, {
        name: form.name.trim(),
        position: form.position
      });
      setStatus("Підгрупу додано");
      setSubgroupFormForGroup(group.code, { ...DEFAULT_SUBGROUP_FORM });
      await refreshAdminData();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Не вдалося створити підгрупу";
      setError(message);
    } finally {
      setMutationBusy(false);
    }
  };

  const startSubgroupEdit = (subgroup: AdminSubgroup) => {
    setEditingSubgroupId(subgroup.id);
    setSubgroupForm({ name: subgroup.name, position: subgroup.position });
  };

  const cancelSubgroupEdit = () => {
    setEditingSubgroupId(null);
    setSubgroupForm({ ...DEFAULT_SUBGROUP_FORM });
  };

  const handleUpdateSubgroup = async () => {
    if (!editingSubgroupId) {
      return;
    }
    if (!subgroupForm.name.trim() || !Number.isInteger(subgroupForm.position) || subgroupForm.position < 1) {
      setError("Назва та позиція обов'язкові");
      return;
    }
    setMutationBusy(true);
    try {
      await updateSubgroup(editingSubgroupId, {
        name: subgroupForm.name.trim(),
        position: subgroupForm.position
      });
      setStatus("Підгрупу оновлено");
      setEditingSubgroupId(null);
      setSubgroupForm({ ...DEFAULT_SUBGROUP_FORM });
      await refreshAdminData();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Не вдалося оновити підгрупу";
      setError(message);
    } finally {
      setMutationBusy(false);
    }
  };

  const handleDeleteSubgroup = async (subgroup: AdminSubgroup) => {
    if (!confirm(`Видалити підгрупу ${subgroup.name}?`)) {
      return;
    }
    setMutationBusy(true);
    try {
      await deleteSubgroup(subgroup.id);
      setStatus("Підгрупу видалено");
      await refreshAdminData();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Не вдалося видалити підгрупу";
      setError(message);
    } finally {
      setMutationBusy(false);
    }
  };

  const handleCreateUser = async (targetRole: "teacher" | "student" | "dean") => {
    const form = createUserForms[targetRole];
    setStatus(null);
    const trimmedUsername = form.username.trim();
    const trimmedPassword = form.password.trim();
    const trimmedFullName = form.fullName.trim();
    const trimmedGroup = form.groupId.trim();

    if (!trimmedUsername) {
      setError("Логін є обов'язковим");
      return;
    }

    if (trimmedPassword && trimmedPassword.length < 6) {
      setError("Пароль має містити щонайменше 6 символів або залиште поле порожнім");
      return;
    }

    if (targetRole === "student" && trimmedGroup.length === 0) {
      setError("Для студента потрібно вказати групу");
      return;
    }

    setMutationBusy(true);
    setError(null);
    try {
      const payload: CreateUserPayload = {
        username: trimmedUsername,
        role: targetRole,
        fullName: trimmedFullName.length > 0 ? trimmedFullName : undefined,
        groupId:
          targetRole === "student"
            ? trimmedGroup
            : null
      };

      if (trimmedPassword.length > 0) {
        payload.password = trimmedPassword;
      }

      const { tempPassword, user: createdUser } = await createUser(payload);
      const shownPassword = trimmedPassword.length > 0 ? trimmedPassword : tempPassword;
      const suffix = createdUser.mustChangePassword
        ? " (після входу потрібно змінити пароль)"
        : "";
      setStatus(`Створено користувача ${trimmedUsername}. Пароль: ${shownPassword}${suffix}`);
      setCreateUserForms((prev) => ({
        ...prev,
        [targetRole]: { ...DEFAULT_CREATE_USER_FORM }
      }));
      await refreshAdminData();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Не вдалося створити користувача";
      setError(message);
    } finally {
      setMutationBusy(false);
    }
  };

  const startUserEdit = (user: User, forRole: "teacher" | "student" | "dean") => {
    if (forRole === "teacher") {
      setEditingTeacherId(user.id);
      setEditingStudentId(null);
      setEditingDeanId(null);
    } else if (forRole === "student") {
      setEditingStudentId(user.id);
      setEditingTeacherId(null);
      setEditingDeanId(null);
    } else {
      setEditingDeanId(user.id);
      setEditingTeacherId(null);
      setEditingStudentId(null);
    }
    setUserForm({
      username: user.username,
      fullName: user.fullName ?? "",
      groupId: user.role === "student" ? user.groupId : null,
      role: user.role
    });
  };

  const cancelUserEdit = () => {
    setEditingTeacherId(null);
    setEditingStudentId(null);
    setEditingDeanId(null);
    setUserForm({ ...DEFAULT_USER_FORM });
  };

  const handleUpdateUser = async (userId: number) => {
    const trimmedUsername = userForm.username.trim();
    if (!trimmedUsername) {
      setError("Логін не може бути порожнім");
      return;
    }
    setMutationBusy(true);
    try {
      const payload: Partial<Pick<User, "username" | "groupId" | "role" | "fullName">> = {
        username: trimmedUsername,
        role: userForm.role
      };

      const trimmedFullName = userForm.fullName.trim();
      payload.fullName = trimmedFullName.length > 0 ? trimmedFullName : null;

      if (userForm.role === "student") {
        const groupValue = userForm.groupId ? userForm.groupId.trim() : "";
        payload.groupId = groupValue.length > 0 ? groupValue : null;
      } else {
        payload.groupId = null;
      }

      await updateUser(userId, payload);
      setStatus("Користувача оновлено");
      cancelUserEdit();
      await refreshAdminData();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Не вдалося оновити користувача";
      setError(message);
    } finally {
      setMutationBusy(false);
    }
  };

  const handleDeleteUser = async (userItem: User) => {
    if (!confirm(`Видалити користувача ${userItem.username}?`)) {
      return;
    }
    setMutationBusy(true);
    try {
      await deleteUser(userItem.id);
      setStatus("Користувача видалено");
      await refreshAdminData();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Не вдалося видалити користувача";
      setError(message);
    } finally {
      setMutationBusy(false);
    }
  };

  const handleResetPassword = async (userItem: User) => {
    const provided = window.prompt(
      "Вкажіть новий пароль (залиште порожнім для значення за замовчуванням password123)"
    );
    setMutationBusy(true);
    try {
      const response = await resetUserPassword(userItem.id, provided?.trim() || undefined);
      setStatus(`Новий пароль для ${userItem.username}: ${response.password}`);
      await loadLogs();
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Не вдалося скинути пароль";
      setError(message);
    } finally {
      setMutationBusy(false);
    }
  };

  const handleStudyCalendarSave = async () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(studyCalendarForm.studyStartDate)) {
      setError("Вкажіть дату початку навчання у форматі РРРР-ММ-ДД");
      return;
    }

    setStudyCalendarSaving(true);
    setError(null);
    setStatus(null);
    try {
      const updated = await updateStudyCalendarSettings(studyCalendarForm);
      setStudyCalendarForm(updated);
      applyStudyCalendarSettings(updated);
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              scheduleSettings: updated
            }
          : prev
      );
      setStatus("Налаштування навчального календаря оновлено");
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Не вдалося зберегти налаштування";
      setError(message);
    } finally {
      setStudyCalendarSaving(false);
    }
  };

  const renderStudyCalendarTab = () => {
    return (
      <div className="admin-section">
        <div className="admin-card">
          <h3>Навчальний календар</h3>
          <p className="admin-muted">
            Вкажіть дату початку навчання та варіант тижня, з якого стартує чергування.
          </p>
          <div className="admin-form-grid">
            <label>
              Дата початку навчання
              <input
                type="date"
                value={studyCalendarForm.studyStartDate}
                onChange={(event) =>
                  setStudyCalendarForm((prev) => ({
                    ...prev,
                    studyStartDate: event.target.value
                  }))
                }
                disabled={studyCalendarSaving}
              />
            </label>
            <label>
              Початковий варіант тижня
              <select
                value={studyCalendarForm.startWeekVariant}
                onChange={(event) =>
                  setStudyCalendarForm((prev) => ({
                    ...prev,
                    startWeekVariant: event.target.value as WeekVariant
                  }))
                }
                disabled={studyCalendarSaving}
              >
                {Object.keys(WEEK_VARIANT_LABEL).map((variant) => (
                  <option key={variant} value={variant}>
                    {WEEK_VARIANT_LABEL[variant as WeekVariant]}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" onClick={handleStudyCalendarSave} disabled={studyCalendarSaving}>
              {studyCalendarSaving ? "Збереження..." : "Зберегти"}
            </button>
          </div>
        </div>
      </div>
    );
  };

  const renderSubjectsTab = (searchTerm: string) => {
    if (!overview) {
      return null;
    }

    const normalized = searchTerm.trim().toLowerCase();
    const filteredSubjects = normalized
      ? overview.subjects.filter((subject) =>
          subject.name.toLowerCase().includes(normalized)
        )
      : overview.subjects;

    return (
      <div className="admin-section">
        <div className="admin-card">
          <h3>Додати предмет</h3>
          <div className="admin-form-grid">
            <label>
              Назва
              <input
                type="text"
                value={newSubject.name}
                onChange={(event) =>
                  setNewSubject((prev) => ({ ...prev, name: event.target.value }))
                }
                disabled={mutationBusy}
              />
            </label>
            <label>
              Тип
              <select
                value={newSubject.defaultLessonType}
                onChange={(event) =>
                  setNewSubject((prev) => ({
                    ...prev,
                    defaultLessonType: event.target.value as LessonType
                  }))
                }
                disabled={mutationBusy}
              >
                {LESSON_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {LESSON_TYPE_LABEL[type]}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" onClick={handleCreateSubject} disabled={mutationBusy}>
              Додати
            </button>
          </div>
        </div>

        <div className="admin-card">
          <h3>Список предметів</h3>
          <div className="admin-table">
            <div className="admin-table__header">
              <span>Назва</span>
              <span>Тип</span>
              <span className="admin-table__actions" aria-hidden />
            </div>
            {filteredSubjects.map((subject) => {
              const isEditing = editingSubjectId === subject.id;
              return (
                <div key={subject.id} className="admin-table__row">
                  <div>
                    {isEditing ? (
                      <input
                        type="text"
                        value={subjectForm.name}
                        onChange={(event) =>
                          setSubjectForm((prev) => ({ ...prev, name: event.target.value }))
                        }
                        disabled={mutationBusy}
                      />
                    ) : (
                      <strong>{subject.name}</strong>
                    )}
                  </div>
                  <div>
                    {isEditing ? (
                      <select
                        value={subjectForm.defaultLessonType}
                        onChange={(event) =>
                          setSubjectForm((prev) => ({
                            ...prev,
                            defaultLessonType: event.target.value as LessonType
                          }))
                        }
                        disabled={mutationBusy}
                      >
                        {LESSON_TYPES.map((type) => (
                          <option key={type} value={type}>
                            {LESSON_TYPE_LABEL[type]}
                          </option>
                        ))}
                      </select>
                    ) : (
                      LESSON_TYPE_LABEL[subject.defaultLessonType]
                    )}
                  </div>
                  <div className="admin-table__actions">
                    {isEditing ? (
                      <>
                        <button type="button" onClick={handleUpdateSubject} disabled={mutationBusy}>
                          Зберегти
                        </button>
                        <button type="button" className="secondary" onClick={cancelSubjectEdit}>
                          Скасувати
                        </button>
                      </>
                    ) : (
                      <>
                        <button type="button" onClick={() => startSubjectEdit(subject)}>
                          Редагувати
                        </button>
                        <button
                          type="button"
                          className="danger"
                          onClick={() => handleDeleteSubject(subject)}
                          disabled={mutationBusy}
                        >
                          Видалити
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
            {filteredSubjects.length === 0 && (
              <div className="admin-empty">Немає збігів за запитом</div>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderGroupsTab = (searchTerm: string) => {
    if (!overview) {
      return null;
    }

    const normalized = searchTerm.trim().toLowerCase();
    const filteredGroups = normalized
      ? overview.groups.filter((group) =>
          [group.code, group.displayName]
            .join(" ")
            .toLowerCase()
            .includes(normalized)
        )
      : overview.groups;

    return (
      <div className="admin-section">
        <div className="admin-card">
          <h3>Додати групу</h3>
          <div className="admin-form-grid">
            <label>
              Код
              <input
                type="text"
                value={newGroup.code}
                onChange={(event) => setNewGroup((prev) => ({ ...prev, code: event.target.value }))}
                disabled={mutationBusy}
              />
            </label>
            <label>
              Назва
              <input
                type="text"
                value={newGroup.displayName}
                onChange={(event) =>
                  setNewGroup((prev) => ({ ...prev, displayName: event.target.value }))
                }
                disabled={mutationBusy}
              />
            </label>
            <button type="button" onClick={handleCreateGroup} disabled={mutationBusy}>
              Додати
            </button>
          </div>
        </div>

        <div className="admin-card">
          <h3>Список груп</h3>
          <div className="admin-table">
            <div className="admin-table__header">
              <span>Код</span>
              <span>Назва</span>
              <span className="admin-table__actions" aria-hidden />
            </div>
            {filteredGroups.map((group) => {
              const isEditing = editingGroupId === group.id;
              return (
                <div key={group.id} className="admin-table__row">
                  <div>
                    {isEditing ? (
                      <input
                        type="text"
                        value={groupForm.code}
                        onChange={(event) =>
                          setGroupForm((prev) => ({ ...prev, code: event.target.value }))
                        }
                        disabled={mutationBusy}
                      />
                    ) : (
                      <strong>{group.code}</strong>
                    )}
                  </div>
                  <div>
                    {isEditing ? (
                      <input
                        type="text"
                        value={groupForm.displayName}
                        onChange={(event) =>
                          setGroupForm((prev) => ({ ...prev, displayName: event.target.value }))
                        }
                        disabled={mutationBusy}
                      />
                    ) : (
                      group.displayName
                    )}
                  </div>
                  <div className="admin-table__actions">
                    {isEditing ? (
                      <>
                        <button type="button" onClick={handleUpdateGroup} disabled={mutationBusy}>
                          Зберегти
                        </button>
                        <button type="button" className="secondary" onClick={cancelGroupEdit}>
                          Скасувати
                        </button>
                      </>
                    ) : (
                      <>
                        <button type="button" onClick={() => startGroupEdit(group)}>
                          Редагувати
                        </button>
                        <button
                          type="button"
                          className="danger"
                          onClick={() => handleDeleteGroup(group)}
                          disabled={mutationBusy}
                        >
                          Видалити
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
            {filteredGroups.length === 0 && (
              <div className="admin-empty">Немає збігів за запитом</div>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderSubgroupsTab = (searchTerm: string) => {
    if (!overview) {
      return null;
    }

    const normalized = searchTerm.trim().toLowerCase();
    const groupsToRender = overview.groups.filter((group) => {
      if (!normalized) {
        return true;
      }
      const groupMatches = [group.displayName, group.code]
        .join(" ")
        .toLowerCase()
        .includes(normalized);
      const groupSubgroups = groupedSubgroups.get(group.code) ?? [];
      const subgroupMatches = groupSubgroups.some((subgroup) =>
        [subgroup.name, subgroup.position.toString()].some((value) =>
          value.toLowerCase().includes(normalized)
        )
      );
      return groupMatches || subgroupMatches;
    });

    return (
      <div className="admin-section">
        {groupsToRender.map((group) => {
          const groupSubgroups = groupedSubgroups.get(group.code) ?? [];
          const filteredSubgroups = normalized
            ? groupSubgroups.filter((subgroup) =>
                [subgroup.name, subgroup.position.toString()].some((value) =>
                  value.toLowerCase().includes(normalized)
                )
              )
            : groupSubgroups;
          const isEditingCurrent = (id: number) => editingSubgroupId === id;
          const form = getSubgroupForm(group.code);

          return (
            <div key={group.id} className="admin-card">
              <div className="admin-card__header">
                <h3>
                  Підгрупи для {group.displayName} ({group.code})
                </h3>
                <div className="admin-form-inline">
                  <input
                    type="text"
                    placeholder="Назва"
                    value={form.name}
                    onChange={(event) =>
                      setSubgroupFormForGroup(group.code, {
                        ...form,
                        name: event.target.value
                      })
                    }
                    disabled={mutationBusy}
                  />
                  <input
                    type="number"
                    min={1}
                    value={form.position}
                    onChange={(event) =>
                      setSubgroupFormForGroup(group.code, {
                        ...form,
                        position: Number(event.target.value)
                      })
                    }
                    disabled={mutationBusy}
                  />
                  <button
                    type="button"
                    onClick={() => handleCreateSubgroup(group)}
                    disabled={mutationBusy}
                  >
                    Додати
                  </button>
                </div>
              </div>

              <div className="admin-table">
                <div className="admin-table__header">
                  <span>Назва</span>
                  <span>Позиція</span>
                  <span className="admin-table__actions" aria-hidden />
                </div>
                {filteredSubgroups.map((subgroup) => {
                  const isEditing = isEditingCurrent(subgroup.id);
                  return (
                    <div key={subgroup.id} className="admin-table__row">
                      <div>
                        {isEditing ? (
                          <input
                            type="text"
                            value={subgroupForm.name}
                            onChange={(event) =>
                              setSubgroupForm((prev) => ({ ...prev, name: event.target.value }))
                            }
                            disabled={mutationBusy}
                          />
                        ) : (
                          <strong>{subgroup.name}</strong>
                        )}
                      </div>
                      <div>
                        {isEditing ? (
                          <input
                            type="number"
                            min={1}
                            value={subgroupForm.position}
                            onChange={(event) =>
                              setSubgroupForm((prev) => ({ ...prev, position: Number(event.target.value) }))
                            }
                            disabled={mutationBusy}
                          />
                        ) : (
                          subgroup.position
                        )}
                      </div>
                      <div className="admin-table__actions">
                        {isEditing ? (
                          <>
                            <button type="button" onClick={handleUpdateSubgroup} disabled={mutationBusy}>
                              Зберегти
                            </button>
                            <button type="button" className="secondary" onClick={cancelSubgroupEdit}>
                              Скасувати
                            </button>
                          </>
                        ) : (
                          <>
                            <button type="button" onClick={() => startSubgroupEdit(subgroup)}>
                              Редагувати
                            </button>
                            <button
                              type="button"
                              className="danger"
                              onClick={() => handleDeleteSubgroup(subgroup)}
                              disabled={mutationBusy}
                            >
                              Видалити
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}

                {filteredSubgroups.length === 0 && (
                  <div className="admin-empty">
                    {normalized ? "Немає збігів для цієї групи" : "Для цієї групи ще немає підгруп."}
                  </div>
                )}
              </div>
            </div>
          );
        })}
        {groupsToRender.length === 0 && (
          <div className="admin-empty">Немає груп, що відповідають запиту</div>
        )}
      </div>
    );
  };

  const renderUsersTab = (
    items: User[],
    tabRole: "teacher" | "student" | "dean",
    searchTerm: string
  ) => {
    const normalized = searchTerm.trim().toLowerCase();
    const filteredItems = normalized
      ? items.filter((item) =>
          [item.username, item.fullName ?? "", ROLE_LABEL[item.role], item.groupId ?? ""].some((value) =>
            value.toLowerCase().includes(normalized)
          )
        )
      : items;

    const heading =
      tabRole === "teacher" ? "Викладачі" : tabRole === "student" ? "Студенти" : "Деканат";
    const createHeading =
      tabRole === "teacher"
        ? "Додати викладача"
        : tabRole === "student"
        ? "Додати студента"
        : "Додати співробітника деканату";
    const createForm = createUserForms[tabRole];

    return (
      <div className="admin-section">
        <div className="admin-card">
          <h3>{createHeading}</h3>
          <div className="admin-form-grid">
            <label>
              Логін
              <input
                type="text"
                value={createForm.username}
                onChange={(event) =>
                  setCreateUserForms((prev) => ({
                    ...prev,
                    [tabRole]: { ...prev[tabRole], username: event.target.value }
                  }))
                }
                disabled={mutationBusy}
              />
            </label>
            <label>
              Повне ім'я
              <input
                type="text"
                value={createForm.fullName}
                onChange={(event) =>
                  setCreateUserForms((prev) => ({
                    ...prev,
                    [tabRole]: { ...prev[tabRole], fullName: event.target.value }
                  }))
                }
                disabled={mutationBusy}
                placeholder="Необов'язково"
              />
            </label>
            {tabRole === "student" && (
              <label>
                Група
                <input
                  type="text"
                  value={createForm.groupId}
                  onChange={(event) =>
                    setCreateUserForms((prev) => ({
                      ...prev,
                      [tabRole]: { ...prev[tabRole], groupId: event.target.value }
                    }))
                  }
                  disabled={mutationBusy}
                />
              </label>
            )}
            <label>
              Пароль
              <input
                type="password"
                value={createForm.password}
                onChange={(event) =>
                  setCreateUserForms((prev) => ({
                    ...prev,
                    [tabRole]: { ...prev[tabRole], password: event.target.value }
                  }))
                }
                disabled={mutationBusy}
                placeholder="Якщо порожньо — password123"
              />
            </label>
            <button type="button" onClick={() => handleCreateUser(tabRole)} disabled={mutationBusy}>
              Створити
            </button>
          </div>
          <p className="admin-muted">
            Якщо залишити поле пароля порожнім, буде встановлено пароль за замовчуванням password123
            (значення відобразиться у повідомленні після створення).
          </p>
        </div>

        <div className="admin-card">
          <h3>{heading}</h3>
          <div className="admin-table admin-table--users">
          <div className="admin-table__header">
            <span>Логін</span>
            <span>ПІБ</span>
            <span>Роль</span>
            <span>Група</span>
            <span className="admin-table__actions" aria-hidden />
          </div>
          {filteredItems.map((item) => {
            const isEditing =
              tabRole === "teacher"
                ? editingTeacherId === item.id
                : tabRole === "student"
                ? editingStudentId === item.id
                : editingDeanId === item.id;
            return (
              <div key={item.id} className="admin-table__row">
                <div>
                  {isEditing ? (
                    <input
                      type="text"
                      value={userForm.username}
                      onChange={(event) =>
                        setUserForm((prev) => ({ ...prev, username: event.target.value }))
                      }
                      disabled={mutationBusy}
                    />
                  ) : (
                    <strong>{item.username}</strong>
                  )}
                </div>
                <div>
                  {isEditing ? (
                    <input
                      type="text"
                      value={userForm.fullName}
                      onChange={(event) =>
                        setUserForm((prev) => ({ ...prev, fullName: event.target.value }))
                      }
                      disabled={mutationBusy}
                      placeholder="ПІБ"
                    />
                  ) : (
                    item.fullName ?? "—"
                  )}
                </div>
                <div>
                  {isEditing ? (
                    <select
                      value={userForm.role}
                      onChange={(event) => {
                        const nextRole = event.target.value as Role;
                        setUserForm((prev) => ({
                          ...prev,
                          role: nextRole,
                          groupId: nextRole === "student" ? prev.groupId : null
                        }));
                      }}
                      disabled={mutationBusy}
                    >
                      {ROLE_OPTIONS.map((option) => (
                        <option key={option} value={option}>
                          {ROLE_LABEL[option]}
                        </option>
                      ))}
                    </select>
                  ) : (
                    ROLE_LABEL[item.role]
                  )}
                </div>
                <div>
                  {isEditing ? (
                    userForm.role === "student" ? (
                      <input
                        type="text"
                        value={userForm.groupId ?? ""}
                        onChange={(event) =>
                          setUserForm((prev) => ({
                            ...prev,
                            groupId: event.target.value ? event.target.value : null
                          }))
                        }
                        disabled={mutationBusy}
                      />
                    ) : (
                      <span className="admin-muted">Не вимагається</span>
                    )
                  ) : item.role === "student" ? (
                    item.groupId ?? "—"
                  ) : (
                    "—"
                  )}
                </div>
                <div className="admin-table__actions">
                  {isEditing ? (
                    <>
                      <button type="button" onClick={() => handleUpdateUser(item.id)} disabled={mutationBusy}>
                        Зберегти
                      </button>
                      <button type="button" className="secondary" onClick={cancelUserEdit}>
                        Скасувати
                      </button>
                    </>
                  ) : (
                    <>
                      <button type="button" onClick={() => startUserEdit(item, tabRole)}>
                        Редагувати
                      </button>
                      <button
                        type="button"
                        onClick={() => handleResetPassword(item)}
                        disabled={mutationBusy}
                      >
                        Скинути пароль
                      </button>
                      <button
                        type="button"
                        className="danger"
                        onClick={() => handleDeleteUser(item)}
                        disabled={mutationBusy}
                      >
                        Видалити
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}

          {filteredItems.length === 0 && (
            <div className="admin-empty">Немає користувачів, що відповідають запиту</div>
          )}
        </div>
      </div>
    </div>
    );
  };

  const renderChangeRequestsTab = (searchTerm: string) => {
    const normalized = searchTerm.trim().toLowerCase();
    const filteredRequests = normalized
      ? changeRequests.filter((request) => {
          const changeItems = buildChangeItems(request);
          const haystack = [
            request.originalEntry.subject,
            request.originalEntry.groupId,
            request.teacherId,
            request.teacherName ?? "",
            request.subgroupName ?? "",
            CHANGE_STATUS_LABEL[request.status],
            request.note ?? "",
            request.resolutionNote ?? "",
            DAY_LABELS[request.originalEntry.dayOfWeek] ?? "",
            request.originalEntry.timeSlot,
            WEEK_VARIANT_LABEL[request.originalEntry.weekType] ?? request.originalEntry.weekType,
            changeItems.map((item) => `${item.label} ${item.from} ${item.to}`).join(" ")
          ]
            .join(" ")
            .toLowerCase();
          return haystack.includes(normalized);
        })
      : changeRequests;

    return (
      <div className="admin-card admin-card--requests">
        <div className="admin-card__header admin-card__header--stacked">
          <div>
            <h3>Запити на зміни розкладу</h3>
            <p className="admin-muted">
              Опрацьовуйте пропозиції викладачів щодо зміни часу, аудиторій чи типу занять
            </p>
          </div>
          <div className="admin-request-controls">
            <div className="admin-request-filters" role="group" aria-label="Фільтр за статусом">
              {CHANGE_STATUS_FILTERS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={
                    option.value === changeStatusFilter ? "active" : ""
                  }
                  onClick={() => setChangeStatusFilter(option.value)}
                  disabled={changeRequestsLoading && option.value !== changeStatusFilter}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleRefreshChangeRequests}
              disabled={changeRequestsLoading}
            >
              Оновити
            </button>
          </div>
        </div>

        {changeRequestsLoading && <p>Завантаження запитів...</p>}
        {changeRequestsError && <p className="error-message">{changeRequestsError}</p>}

        {!changeRequestsLoading && !changeRequestsError && filteredRequests.length === 0 ? (
          <p className="admin-empty">
            {normalized ? "Не знайдено запитів за вашим запитом" : "Запитів поки немає"}
          </p>
        ) : (
          <div className="admin-request-list">
            {filteredRequests.map((request) => {
              const changeItems = buildChangeItems(request);
              const subgroup = findRequestSubgroup(request);
              const dayLabel =
                DAY_LABELS[request.originalEntry.dayOfWeek] ??
                `День ${request.originalEntry.dayOfWeek + 1}`;
              const weekLabel =
                WEEK_VARIANT_LABEL[request.originalEntry.weekType] ?? request.originalEntry.weekType;
              const lessonTypeLabel =
                LESSON_TYPE_LABEL[request.originalEntry.lessonType] ?? request.originalEntry.lessonType;
              const originalClassroom = getOriginalClassroom(request) || "—";
              const currentChanged = hasCurrentEntryChanged(request);

              return (
                <article key={request.id} className={`admin-request-card status-${request.status}`}>
                  <header className="admin-request-card__header">
                    <div>
                      <h4>
                        {request.originalEntry.subject} — {request.originalEntry.groupId}
                      </h4>
                      <p className="admin-request-card__context">
                        {dayLabel}, {request.originalEntry.timeSlot}, {weekLabel}
                      </p>
                      <p className="admin-request-card__context">
                        Тип: {lessonTypeLabel} · Аудиторія: {originalClassroom}
                      </p>
                      {subgroup ? (
                        <p className="admin-request-card__context">Підгрупа: {subgroup.name}</p>
                      ) : (
                        <p className="admin-request-card__context">Повна група</p>
                      )}
                    </div>
                    <div className="admin-request-card__status" aria-label="Інформація про запит">
                      <span className={`status-badge status-${request.status}`}>
                        {CHANGE_STATUS_LABEL[request.status]}
                      </span>
                      <span>Викладач: {request.teacherName ?? request.teacherId}</span>
                      <span>Створено: {formatDateTime(request.createdAt)}</span>
                      {request.status !== "pending" && (
                        <span>
                          Опрацьовано: {formatDateTime(request.resolvedAt)}
                          {request.resolvedBy ? ` — ${request.resolvedBy}` : ""}
                        </span>
                      )}
                    </div>
                  </header>
                  <div className="admin-request-card__body">
                    {currentChanged && request.currentEntry && (
                      <p className="admin-request-warning">
                        Розклад для цього запису вже було змінено після створення запиту.
                      </p>
                    )}
                    {changeItems.length > 0 ? (
                      <ul className="admin-request-changes">
                        {changeItems.map((item) => (
                          <li key={item.label}>
                            <strong>{item.label}</strong>
                            <span>
                              {item.from} → {item.to}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="admin-muted">Цей запит не містить змін</p>
                    )}
                    {request.note && (
                      <p className="admin-request-note">
                        <strong>Коментар викладача:</strong> {request.note}
                      </p>
                    )}
                    {request.status !== "pending" && request.resolutionNote && (
                      <p className="admin-request-note">
                        <strong>Коментар деканату:</strong> {request.resolutionNote}
                      </p>
                    )}
                  </div>
                  {request.status === "pending" && (
                    <footer className="admin-request-card__actions">
                      <button type="button" onClick={() => openActionModal(request, "approve")}>
                        Схвалити
                      </button>
                      <button
                        type="button"
                        className="danger"
                        onClick={() => openActionModal(request, "reject")}
                      >
                        Відхилити
                      </button>
                    </footer>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const renderLogsTab = (searchTerm: string) => {
    const normalized = searchTerm.trim().toLowerCase();
    const filteredLogs = normalized
      ? logs.filter((entry) => {
          const parsedDetails = parseAuditDetails(entry.details);
          return [
            new Date(entry.createdAt).toLocaleString(),
            entry.username ?? "",
            entry.action,
            entry.entityType,
            entry.entityId ?? "",
            parsedDetails ?? ""
          ]
            .join(" ")
            .toLowerCase()
            .includes(normalized);
        })
      : logs;

    return (
      <div className="admin-card">
        <div className="admin-card__header">
          <h3>Журнал дій</h3>
          <button type="button" onClick={loadLogs} disabled={logsLoading}>
            Оновити
          </button>
        </div>
        <div className="admin-table admin-table--stacked">
          <div className="admin-table__header">
            <span>Час</span>
            <span>Користувач</span>
            <span>Дія</span>
            <span>Об'єкт</span>
            <span>Деталі</span>
          </div>
          {filteredLogs.map((entry) => {
            const parsedDetails = parseAuditDetails(entry.details);
            return (
              <div key={entry.id} className="admin-table__row">
                <div>{new Date(entry.createdAt).toLocaleString()}</div>
                <div>{entry.username ?? "—"}</div>
                <div>{entry.action}</div>
                <div>
                  {entry.entityType}
                  {entry.entityId ? ` #${entry.entityId}` : ""}
                </div>
                <div>
                  {parsedDetails ? (
                    <pre className="admin-log-details">{parsedDetails}</pre>
                  ) : (
                    "—"
                  )}
                </div>
              </div>
            );
          })}
          {filteredLogs.length === 0 && (
            <div className="admin-empty">
              {normalized ? "Немає записів за вашим запитом" : "Журнал ще не містить записів"}
            </div>
          )}
        </div>
      </div>
    );
  };

  const parseAuditDetails = (details: string | null): string | null => {
    if (!details) {
      return null;
    }
    try {
      const parsed = JSON.parse(details);
      return JSON.stringify(parsed, null, 2);
    } catch (error) {
      return details;
    }
  };

  const renderActiveTab = () => {
    if (loading && !overview) {
      return <p>Завантаження...</p>;
    }

    switch (activeTab) {
      case "analytics":
        return <AdminAnalytics overview={overview} />;
      case "subjects":
        return renderSubjectsTab(currentSearch);
      case "groups":
        return renderGroupsTab(currentSearch);
      case "subgroups":
        return renderSubgroupsTab(currentSearch);
      case "deans":
        return overview ? renderUsersTab(overview.deans, "dean", currentSearch) : null;
      case "teachers":
        return overview ? renderUsersTab(overview.teachers, "teacher", currentSearch) : null;
      case "students":
        return overview ? renderUsersTab(overview.students, "student", currentSearch) : null;
      case "changeRequests":
        return renderChangeRequestsTab(currentSearch);
      case "settings":
        return renderStudyCalendarTab();
      case "logs":
        return renderLogsTab(currentSearch);
      default:
        return null;
    }
  };

  return (
    <div className="admin-page">
      <header className="admin-header">
        <div>
          <h1>Адмін панель</h1>
          {user && <p>Вітаємо, {user.username} ({user.role})</p>}
        </div>
        <div className="admin-header__actions">
          <button type="button" className="secondary" onClick={() => navigate("/editor")}> 
            До розкладу
          </button>
          <button
            type="button"
            onClick={() => void handleSignOut()}
          >
            Вийти
          </button>
        </div>
      </header>

      <nav className="admin-tabs" aria-label="Адмін-розділи">
        {TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            className={tab.key === activeTab ? "active" : ""}
            onClick={() => setActiveTab(tab.key)}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {error && <p className="error-message">{error}</p>}
      {status && <p className="status-message">{status}</p>}

      {showSearch && (
        <div className="admin-search">
          <input
            type="search"
            placeholder={SEARCH_PLACEHOLDERS[activeTab]}
            value={currentSearch}
            onChange={(event) => handleSearchChange(event.target.value)}
          />
          {currentSearch && (
            <button type="button" className="secondary" onClick={() => handleSearchChange("")}>
              Очистити
            </button>
          )}
        </div>
      )}

      <div className="admin-content">{renderActiveTab()}</div>

      {actionModal && (
        <div className="modal-overlay" role="dialog" aria-modal="true">
          <div className="modal">
            <h2>
              {actionModal.mode === "approve" ? "Схвалити запит" : "Відхилити запит"}
            </h2>
            <p className="modal-subtitle">
              {actionModal.request.originalEntry.subject} — {actionModal.request.originalEntry.groupId}
              {actionModal.request.subgroupName ? ` (${actionModal.request.subgroupName})` : ""}
            </p>
            <form className="modal-form" onSubmit={handleSubmitAction}>
              <label>
                Коментар для викладача
                <textarea
                  value={actionNote}
                  onChange={(event) => setActionNote(event.target.value)}
                  rows={3}
                  placeholder="Поясніть рішення (необов'язково)"
                />
              </label>
              {actionError && <p className="error-message">{actionError}</p>}
              <div className="modal-actions">
                <button type="submit" disabled={actionBusy}>
                  {actionBusy
                    ? "Збереження..."
                    : actionModal.mode === "approve"
                    ? "Схвалити"
                    : "Відхилити"}
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={closeActionModal}
                  disabled={actionBusy}
                >
                  Скасувати
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminPage;
