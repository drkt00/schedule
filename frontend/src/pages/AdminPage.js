import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { fetchAdminOverview, fetchAuditLogs, createSubject, updateSubject, deleteSubject, createGroup, updateGroup, deleteGroup, createSubgroup, updateSubgroup, deleteSubgroup, createUser, updateUser, deleteUser, resetUserPassword } from "../api/admin";
import { approveScheduleChangeRequest, fetchChangeRequests, rejectScheduleChangeRequest } from "../api/schedule";
import { LESSON_TYPES, LESSON_TYPE_LABEL, WEEK_VARIANT_LABEL, ROLE_LABEL } from "../types";
import { useAuthStore, isAdmin } from "../store/authStore";
const TABS = [
    { key: "subjects", label: "Предмети" },
    { key: "groups", label: "Групи" },
    { key: "subgroups", label: "Підгрупи" },
    { key: "deans", label: "Деканат" },
    { key: "teachers", label: "Викладачі" },
    { key: "students", label: "Студенти" },
    { key: "changeRequests", label: "Запити викладачів" },
    { key: "logs", label: "Журнал дій" }
];
const DEFAULT_SUBJECT_FORM = {
    name: "",
    defaultLessonType: LESSON_TYPES[0]
};
const DEFAULT_GROUP_FORM = {
    code: "",
    displayName: ""
};
const DEFAULT_SUBGROUP_FORM = {
    name: "",
    position: 1
};
const DEFAULT_USER_FORM = {
    username: "",
    fullName: "",
    groupId: null,
    role: "student"
};
const DEFAULT_CREATE_USER_FORM = {
    username: "",
    password: "",
    fullName: "",
    groupId: ""
};
const ROLE_OPTIONS = ["admin", "dean", "teacher", "student"];
const SEARCH_PLACEHOLDERS = {
    subjects: "Пошук за назвою предмета",
    groups: "Пошук групи або коду",
    subgroups: "Пошук підгруп чи групи",
    deans: "Пошук співробітника деканату",
    teachers: "Пошук викладача чи ролі",
    students: "Пошук студента, ролі чи групи",
    changeRequests: "Пошук у запитах на зміни",
    logs: "Пошук у журналі"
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
const CHANGE_STATUS_FILTERS = [
    { value: "all", label: "Усі" },
    { value: "pending", label: "Очікують" },
    { value: "approved", label: "Схвалені" },
    { value: "rejected", label: "Відхилені" }
];
const CHANGE_STATUS_LABEL = {
    pending: "Очікує",
    approved: "Схвалено",
    rejected: "Відхилено"
};
const AdminPage = () => {
    const navigate = useNavigate();
    const { user, clearAuth } = useAuthStore();
    const [overview, setOverview] = useState(null);
    const [logs, setLogs] = useState([]);
    const [activeTab, setActiveTab] = useState("subjects");
    const [loading, setLoading] = useState(false);
    const [logsLoading, setLogsLoading] = useState(false);
    const [error, setError] = useState(null);
    const [status, setStatus] = useState(null);
    const [mutationBusy, setMutationBusy] = useState(false);
    const [changeRequests, setChangeRequests] = useState([]);
    const [changeRequestsLoading, setChangeRequestsLoading] = useState(false);
    const [changeRequestsError, setChangeRequestsError] = useState(null);
    const [changeStatusFilter, setChangeStatusFilter] = useState("pending");
    const [actionModal, setActionModal] = useState(null);
    const [actionNote, setActionNote] = useState("");
    const [actionBusy, setActionBusy] = useState(false);
    const [actionError, setActionError] = useState(null);
    const [newSubject, setNewSubject] = useState({ ...DEFAULT_SUBJECT_FORM });
    const [editingSubjectId, setEditingSubjectId] = useState(null);
    const [subjectForm, setSubjectForm] = useState({ ...DEFAULT_SUBJECT_FORM });
    const [newGroup, setNewGroup] = useState({ ...DEFAULT_GROUP_FORM });
    const [editingGroupId, setEditingGroupId] = useState(null);
    const [groupForm, setGroupForm] = useState({ ...DEFAULT_GROUP_FORM });
    const [editingSubgroupId, setEditingSubgroupId] = useState(null);
    const [subgroupForm, setSubgroupForm] = useState({ ...DEFAULT_SUBGROUP_FORM });
    const [newSubgroupForms, setNewSubgroupForms] = useState({});
    const [editingDeanId, setEditingDeanId] = useState(null);
    const [editingTeacherId, setEditingTeacherId] = useState(null);
    const [editingStudentId, setEditingStudentId] = useState(null);
    const [userForm, setUserForm] = useState({ ...DEFAULT_USER_FORM });
    const [createUserForms, setCreateUserForms] = useState({
        teacher: { ...DEFAULT_CREATE_USER_FORM },
        student: { ...DEFAULT_CREATE_USER_FORM },
        dean: { ...DEFAULT_CREATE_USER_FORM }
    });
    const [searchQueries, setSearchQueries] = useState({
        subjects: "",
        groups: "",
        subgroups: "",
        deans: "",
        teachers: "",
        students: "",
        changeRequests: "",
        logs: ""
    });
    const hasAdminAccess = isAdmin(user?.role);
    const currentSearch = searchQueries[activeTab] ?? "";
    useEffect(() => {
        if (user && !hasAdminAccess) {
            navigate("/editor", { replace: true });
        }
    }, [user, hasAdminAccess, navigate]);
    const groupedSubgroups = useMemo(() => {
        if (!overview) {
            return new Map();
        }
        const map = new Map();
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
    const handleSearchChange = (value) => {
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
        }
        catch (err) {
            const message = err instanceof Error ? err.message : "Не вдалося завантажити дані";
            setError(message);
        }
        finally {
            setLoading(false);
        }
    };
    const loadLogs = async () => {
        setLogsLoading(true);
        try {
            const data = await fetchAuditLogs(150);
            setLogs(data);
        }
        catch (err) {
            const message = err instanceof Error ? err.message : "Не вдалося завантажити журнал";
            setError(message);
        }
        finally {
            setLogsLoading(false);
        }
    };
    const refreshAdminData = async () => {
        await loadOverview();
        void loadLogs();
    };
    const loadChangeRequests = async (statusOverride) => {
        const targetStatus = statusOverride ?? changeStatusFilter;
        setChangeRequestsLoading(true);
        setChangeRequestsError(null);
        try {
            const data = await fetchChangeRequests(targetStatus === "all" ? undefined : targetStatus);
            setChangeRequests(data);
        }
        catch (err) {
            const message = err instanceof Error ? err.message : "Не вдалося завантажити запити";
            setChangeRequestsError(message);
        }
        finally {
            setChangeRequestsLoading(false);
        }
    };
    const handleRefreshChangeRequests = async () => {
        await loadChangeRequests(changeStatusFilter);
    };
    const openActionModal = (request, mode) => {
        setActionModal({ mode, request });
        setActionNote("");
        setActionError(null);
    };
    const closeActionModal = () => {
        setActionModal(null);
        setActionNote("");
        setActionError(null);
    };
    const handleSubmitAction = async (event) => {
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
            }
            else {
                await rejectScheduleChangeRequest(request.id, payload);
                setStatus("Запит відхилено");
            }
            closeActionModal();
            await loadChangeRequests(changeStatusFilter);
        }
        catch (err) {
            const message = err instanceof Error ? err.message : "Не вдалося оновити запит";
            setActionError(message);
        }
        finally {
            setActionBusy(false);
        }
    };
    const formatDateTime = (value) => {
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
    const findRequestSubgroup = (request) => {
        if (!request.subgroupName) {
            return undefined;
        }
        return request.originalEntry.subgroups?.find((item) => item.name === request.subgroupName);
    };
    const getOriginalClassroom = (request) => {
        const subgroup = findRequestSubgroup(request);
        return subgroup?.classroom ?? request.originalEntry.classroom;
    };
    const getOriginalLessonType = (request) => {
        const subgroup = findRequestSubgroup(request);
        return subgroup?.lessonType ?? request.originalEntry.lessonType;
    };
    const buildChangeItems = (request) => {
        const items = [];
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
    const hasCurrentEntryChanged = (request) => {
        if (!request.currentEntry) {
            return false;
        }
        try {
            return JSON.stringify(request.currentEntry) !== JSON.stringify(request.originalEntry);
        }
        catch (error) {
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
        }
        catch (err) {
            const message = err instanceof Error ? err.message : "Не вдалося створити предмет";
            setError(message);
        }
        finally {
            setMutationBusy(false);
        }
    };
    const startSubjectEdit = (subject) => {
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
        }
        catch (err) {
            const message = err instanceof Error ? err.message : "Не вдалося оновити предмет";
            setError(message);
        }
        finally {
            setMutationBusy(false);
        }
    };
    const handleDeleteSubject = async (subject) => {
        if (!confirm(`Видалити предмет "${subject.name}"?`)) {
            return;
        }
        setMutationBusy(true);
        try {
            await deleteSubject(subject.id);
            setStatus("Предмет видалено");
            await refreshAdminData();
        }
        catch (err) {
            const message = err instanceof Error ? err.message : "Не вдалося видалити предмет";
            setError(message);
        }
        finally {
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
        }
        catch (err) {
            const message = err instanceof Error ? err.message : "Не вдалося створити групу";
            setError(message);
        }
        finally {
            setMutationBusy(false);
        }
    };
    const startGroupEdit = (group) => {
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
        }
        catch (err) {
            const message = err instanceof Error ? err.message : "Не вдалося оновити групу";
            setError(message);
        }
        finally {
            setMutationBusy(false);
        }
    };
    const handleDeleteGroup = async (group) => {
        if (!confirm(`Видалити групу ${group.displayName}?`)) {
            return;
        }
        setMutationBusy(true);
        try {
            await deleteGroup(group.id);
            setStatus("Групу видалено");
            await refreshAdminData();
        }
        catch (err) {
            const message = err instanceof Error ? err.message : "Не вдалося видалити групу";
            setError(message);
        }
        finally {
            setMutationBusy(false);
        }
    };
    const getSubgroupForm = (groupId) => {
        return newSubgroupForms[groupId] ?? { ...DEFAULT_SUBGROUP_FORM };
    };
    const setSubgroupFormForGroup = (groupId, form) => {
        setNewSubgroupForms((prev) => ({
            ...prev,
            [groupId]: form
        }));
    };
    const handleCreateSubgroup = async (group) => {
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
        }
        catch (err) {
            const message = err instanceof Error ? err.message : "Не вдалося створити підгрупу";
            setError(message);
        }
        finally {
            setMutationBusy(false);
        }
    };
    const startSubgroupEdit = (subgroup) => {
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
        }
        catch (err) {
            const message = err instanceof Error ? err.message : "Не вдалося оновити підгрупу";
            setError(message);
        }
        finally {
            setMutationBusy(false);
        }
    };
    const handleDeleteSubgroup = async (subgroup) => {
        if (!confirm(`Видалити підгрупу ${subgroup.name}?`)) {
            return;
        }
        setMutationBusy(true);
        try {
            await deleteSubgroup(subgroup.id);
            setStatus("Підгрупу видалено");
            await refreshAdminData();
        }
        catch (err) {
            const message = err instanceof Error ? err.message : "Не вдалося видалити підгрупу";
            setError(message);
        }
        finally {
            setMutationBusy(false);
        }
    };
    const handleCreateUser = async (targetRole) => {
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
            const payload = {
                username: trimmedUsername,
                role: targetRole,
                fullName: trimmedFullName.length > 0 ? trimmedFullName : undefined,
                groupId: targetRole === "student"
                    ? trimmedGroup
                    : null
            };
            if (trimmedPassword.length > 0) {
                payload.password = trimmedPassword;
            }
            const { tempPassword } = await createUser(payload);
            const shownPassword = trimmedPassword.length > 0 ? trimmedPassword : tempPassword;
            setStatus(`Створено користувача ${trimmedUsername}. Пароль: ${shownPassword}`);
            setCreateUserForms((prev) => ({
                ...prev,
                [targetRole]: { ...DEFAULT_CREATE_USER_FORM }
            }));
            await refreshAdminData();
        }
        catch (err) {
            const message = err instanceof Error ? err.message : "Не вдалося створити користувача";
            setError(message);
        }
        finally {
            setMutationBusy(false);
        }
    };
    const startUserEdit = (user, forRole) => {
        if (forRole === "teacher") {
            setEditingTeacherId(user.id);
            setEditingStudentId(null);
            setEditingDeanId(null);
        }
        else if (forRole === "student") {
            setEditingStudentId(user.id);
            setEditingTeacherId(null);
            setEditingDeanId(null);
        }
        else {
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
    const handleUpdateUser = async (userId) => {
        const trimmedUsername = userForm.username.trim();
        if (!trimmedUsername) {
            setError("Логін не може бути порожнім");
            return;
        }
        setMutationBusy(true);
        try {
            const payload = {
                username: trimmedUsername,
                role: userForm.role
            };
            const trimmedFullName = userForm.fullName.trim();
            payload.fullName = trimmedFullName.length > 0 ? trimmedFullName : null;
            if (userForm.role === "student") {
                const groupValue = userForm.groupId ? userForm.groupId.trim() : "";
                payload.groupId = groupValue.length > 0 ? groupValue : null;
            }
            else {
                payload.groupId = null;
            }
            await updateUser(userId, payload);
            setStatus("Користувача оновлено");
            cancelUserEdit();
            await refreshAdminData();
        }
        catch (err) {
            const message = err instanceof Error ? err.message : "Не вдалося оновити користувача";
            setError(message);
        }
        finally {
            setMutationBusy(false);
        }
    };
    const handleDeleteUser = async (userItem) => {
        if (!confirm(`Видалити користувача ${userItem.username}?`)) {
            return;
        }
        setMutationBusy(true);
        try {
            await deleteUser(userItem.id);
            setStatus("Користувача видалено");
            await refreshAdminData();
        }
        catch (err) {
            const message = err instanceof Error ? err.message : "Не вдалося видалити користувача";
            setError(message);
        }
        finally {
            setMutationBusy(false);
        }
    };
    const handleResetPassword = async (userItem) => {
        const provided = window.prompt("Вкажіть новий пароль (залиште порожнім для значення за замовчуванням password123)");
        setMutationBusy(true);
        try {
            const response = await resetUserPassword(userItem.id, provided?.trim() || undefined);
            setStatus(`Новий пароль для ${userItem.username}: ${response.password}`);
            await loadLogs();
        }
        catch (err) {
            const message = err instanceof Error ? err.message : "Не вдалося скинути пароль";
            setError(message);
        }
        finally {
            setMutationBusy(false);
        }
    };
    const renderSubjectsTab = (searchTerm) => {
        if (!overview) {
            return null;
        }
        const normalized = searchTerm.trim().toLowerCase();
        const filteredSubjects = normalized
            ? overview.subjects.filter((subject) => subject.name.toLowerCase().includes(normalized))
            : overview.subjects;
        return (_jsxs("div", { className: "admin-section", children: [_jsxs("div", { className: "admin-card", children: [_jsx("h3", { children: "\u0414\u043E\u0434\u0430\u0442\u0438 \u043F\u0440\u0435\u0434\u043C\u0435\u0442" }), _jsxs("div", { className: "admin-form-grid", children: [_jsxs("label", { children: ["\u041D\u0430\u0437\u0432\u0430", _jsx("input", { type: "text", value: newSubject.name, onChange: (event) => setNewSubject((prev) => ({ ...prev, name: event.target.value })), disabled: mutationBusy })] }), _jsxs("label", { children: ["\u0422\u0438\u043F", _jsx("select", { value: newSubject.defaultLessonType, onChange: (event) => setNewSubject((prev) => ({
                                                ...prev,
                                                defaultLessonType: event.target.value
                                            })), disabled: mutationBusy, children: LESSON_TYPES.map((type) => (_jsx("option", { value: type, children: LESSON_TYPE_LABEL[type] }, type))) })] }), _jsx("button", { type: "button", onClick: handleCreateSubject, disabled: mutationBusy, children: "\u0414\u043E\u0434\u0430\u0442\u0438" })] })] }), _jsxs("div", { className: "admin-card", children: [_jsx("h3", { children: "\u0421\u043F\u0438\u0441\u043E\u043A \u043F\u0440\u0435\u0434\u043C\u0435\u0442\u0456\u0432" }), _jsxs("div", { className: "admin-table", children: [_jsxs("div", { className: "admin-table__header", children: [_jsx("span", { children: "\u041D\u0430\u0437\u0432\u0430" }), _jsx("span", { children: "\u0422\u0438\u043F" }), _jsx("span", { className: "admin-table__actions", "aria-hidden": true })] }), filteredSubjects.map((subject) => {
                                    const isEditing = editingSubjectId === subject.id;
                                    return (_jsxs("div", { className: "admin-table__row", children: [_jsx("div", { children: isEditing ? (_jsx("input", { type: "text", value: subjectForm.name, onChange: (event) => setSubjectForm((prev) => ({ ...prev, name: event.target.value })), disabled: mutationBusy })) : (_jsx("strong", { children: subject.name })) }), _jsx("div", { children: isEditing ? (_jsx("select", { value: subjectForm.defaultLessonType, onChange: (event) => setSubjectForm((prev) => ({
                                                        ...prev,
                                                        defaultLessonType: event.target.value
                                                    })), disabled: mutationBusy, children: LESSON_TYPES.map((type) => (_jsx("option", { value: type, children: LESSON_TYPE_LABEL[type] }, type))) })) : (LESSON_TYPE_LABEL[subject.defaultLessonType]) }), _jsx("div", { className: "admin-table__actions", children: isEditing ? (_jsxs(_Fragment, { children: [_jsx("button", { type: "button", onClick: handleUpdateSubject, disabled: mutationBusy, children: "\u0417\u0431\u0435\u0440\u0435\u0433\u0442\u0438" }), _jsx("button", { type: "button", className: "secondary", onClick: cancelSubjectEdit, children: "\u0421\u043A\u0430\u0441\u0443\u0432\u0430\u0442\u0438" })] })) : (_jsxs(_Fragment, { children: [_jsx("button", { type: "button", onClick: () => startSubjectEdit(subject), children: "\u0420\u0435\u0434\u0430\u0433\u0443\u0432\u0430\u0442\u0438" }), _jsx("button", { type: "button", className: "danger", onClick: () => handleDeleteSubject(subject), disabled: mutationBusy, children: "\u0412\u0438\u0434\u0430\u043B\u0438\u0442\u0438" })] })) })] }, subject.id));
                                }), filteredSubjects.length === 0 && (_jsx("div", { className: "admin-empty", children: "\u041D\u0435\u043C\u0430\u0454 \u0437\u0431\u0456\u0433\u0456\u0432 \u0437\u0430 \u0437\u0430\u043F\u0438\u0442\u043E\u043C" }))] })] })] }));
    };
    const renderGroupsTab = (searchTerm) => {
        if (!overview) {
            return null;
        }
        const normalized = searchTerm.trim().toLowerCase();
        const filteredGroups = normalized
            ? overview.groups.filter((group) => [group.code, group.displayName]
                .join(" ")
                .toLowerCase()
                .includes(normalized))
            : overview.groups;
        return (_jsxs("div", { className: "admin-section", children: [_jsxs("div", { className: "admin-card", children: [_jsx("h3", { children: "\u0414\u043E\u0434\u0430\u0442\u0438 \u0433\u0440\u0443\u043F\u0443" }), _jsxs("div", { className: "admin-form-grid", children: [_jsxs("label", { children: ["\u041A\u043E\u0434", _jsx("input", { type: "text", value: newGroup.code, onChange: (event) => setNewGroup((prev) => ({ ...prev, code: event.target.value })), disabled: mutationBusy })] }), _jsxs("label", { children: ["\u041D\u0430\u0437\u0432\u0430", _jsx("input", { type: "text", value: newGroup.displayName, onChange: (event) => setNewGroup((prev) => ({ ...prev, displayName: event.target.value })), disabled: mutationBusy })] }), _jsx("button", { type: "button", onClick: handleCreateGroup, disabled: mutationBusy, children: "\u0414\u043E\u0434\u0430\u0442\u0438" })] })] }), _jsxs("div", { className: "admin-card", children: [_jsx("h3", { children: "\u0421\u043F\u0438\u0441\u043E\u043A \u0433\u0440\u0443\u043F" }), _jsxs("div", { className: "admin-table", children: [_jsxs("div", { className: "admin-table__header", children: [_jsx("span", { children: "\u041A\u043E\u0434" }), _jsx("span", { children: "\u041D\u0430\u0437\u0432\u0430" }), _jsx("span", { className: "admin-table__actions", "aria-hidden": true })] }), filteredGroups.map((group) => {
                                    const isEditing = editingGroupId === group.id;
                                    return (_jsxs("div", { className: "admin-table__row", children: [_jsx("div", { children: isEditing ? (_jsx("input", { type: "text", value: groupForm.code, onChange: (event) => setGroupForm((prev) => ({ ...prev, code: event.target.value })), disabled: mutationBusy })) : (_jsx("strong", { children: group.code })) }), _jsx("div", { children: isEditing ? (_jsx("input", { type: "text", value: groupForm.displayName, onChange: (event) => setGroupForm((prev) => ({ ...prev, displayName: event.target.value })), disabled: mutationBusy })) : (group.displayName) }), _jsx("div", { className: "admin-table__actions", children: isEditing ? (_jsxs(_Fragment, { children: [_jsx("button", { type: "button", onClick: handleUpdateGroup, disabled: mutationBusy, children: "\u0417\u0431\u0435\u0440\u0435\u0433\u0442\u0438" }), _jsx("button", { type: "button", className: "secondary", onClick: cancelGroupEdit, children: "\u0421\u043A\u0430\u0441\u0443\u0432\u0430\u0442\u0438" })] })) : (_jsxs(_Fragment, { children: [_jsx("button", { type: "button", onClick: () => startGroupEdit(group), children: "\u0420\u0435\u0434\u0430\u0433\u0443\u0432\u0430\u0442\u0438" }), _jsx("button", { type: "button", className: "danger", onClick: () => handleDeleteGroup(group), disabled: mutationBusy, children: "\u0412\u0438\u0434\u0430\u043B\u0438\u0442\u0438" })] })) })] }, group.id));
                                }), filteredGroups.length === 0 && (_jsx("div", { className: "admin-empty", children: "\u041D\u0435\u043C\u0430\u0454 \u0437\u0431\u0456\u0433\u0456\u0432 \u0437\u0430 \u0437\u0430\u043F\u0438\u0442\u043E\u043C" }))] })] })] }));
    };
    const renderSubgroupsTab = (searchTerm) => {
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
            const subgroupMatches = groupSubgroups.some((subgroup) => [subgroup.name, subgroup.position.toString()].some((value) => value.toLowerCase().includes(normalized)));
            return groupMatches || subgroupMatches;
        });
        return (_jsxs("div", { className: "admin-section", children: [groupsToRender.map((group) => {
                    const groupSubgroups = groupedSubgroups.get(group.code) ?? [];
                    const filteredSubgroups = normalized
                        ? groupSubgroups.filter((subgroup) => [subgroup.name, subgroup.position.toString()].some((value) => value.toLowerCase().includes(normalized)))
                        : groupSubgroups;
                    const isEditingCurrent = (id) => editingSubgroupId === id;
                    const form = getSubgroupForm(group.code);
                    return (_jsxs("div", { className: "admin-card", children: [_jsxs("div", { className: "admin-card__header", children: [_jsxs("h3", { children: ["\u041F\u0456\u0434\u0433\u0440\u0443\u043F\u0438 \u0434\u043B\u044F ", group.displayName, " (", group.code, ")"] }), _jsxs("div", { className: "admin-form-inline", children: [_jsx("input", { type: "text", placeholder: "\u041D\u0430\u0437\u0432\u0430", value: form.name, onChange: (event) => setSubgroupFormForGroup(group.code, {
                                                    ...form,
                                                    name: event.target.value
                                                }), disabled: mutationBusy }), _jsx("input", { type: "number", min: 1, value: form.position, onChange: (event) => setSubgroupFormForGroup(group.code, {
                                                    ...form,
                                                    position: Number(event.target.value)
                                                }), disabled: mutationBusy }), _jsx("button", { type: "button", onClick: () => handleCreateSubgroup(group), disabled: mutationBusy, children: "\u0414\u043E\u0434\u0430\u0442\u0438" })] })] }), _jsxs("div", { className: "admin-table", children: [_jsxs("div", { className: "admin-table__header", children: [_jsx("span", { children: "\u041D\u0430\u0437\u0432\u0430" }), _jsx("span", { children: "\u041F\u043E\u0437\u0438\u0446\u0456\u044F" }), _jsx("span", { className: "admin-table__actions", "aria-hidden": true })] }), filteredSubgroups.map((subgroup) => {
                                        const isEditing = isEditingCurrent(subgroup.id);
                                        return (_jsxs("div", { className: "admin-table__row", children: [_jsx("div", { children: isEditing ? (_jsx("input", { type: "text", value: subgroupForm.name, onChange: (event) => setSubgroupForm((prev) => ({ ...prev, name: event.target.value })), disabled: mutationBusy })) : (_jsx("strong", { children: subgroup.name })) }), _jsx("div", { children: isEditing ? (_jsx("input", { type: "number", min: 1, value: subgroupForm.position, onChange: (event) => setSubgroupForm((prev) => ({ ...prev, position: Number(event.target.value) })), disabled: mutationBusy })) : (subgroup.position) }), _jsx("div", { className: "admin-table__actions", children: isEditing ? (_jsxs(_Fragment, { children: [_jsx("button", { type: "button", onClick: handleUpdateSubgroup, disabled: mutationBusy, children: "\u0417\u0431\u0435\u0440\u0435\u0433\u0442\u0438" }), _jsx("button", { type: "button", className: "secondary", onClick: cancelSubgroupEdit, children: "\u0421\u043A\u0430\u0441\u0443\u0432\u0430\u0442\u0438" })] })) : (_jsxs(_Fragment, { children: [_jsx("button", { type: "button", onClick: () => startSubgroupEdit(subgroup), children: "\u0420\u0435\u0434\u0430\u0433\u0443\u0432\u0430\u0442\u0438" }), _jsx("button", { type: "button", className: "danger", onClick: () => handleDeleteSubgroup(subgroup), disabled: mutationBusy, children: "\u0412\u0438\u0434\u0430\u043B\u0438\u0442\u0438" })] })) })] }, subgroup.id));
                                    }), filteredSubgroups.length === 0 && (_jsx("div", { className: "admin-empty", children: normalized ? "Немає збігів для цієї групи" : "Для цієї групи ще немає підгруп." }))] })] }, group.id));
                }), groupsToRender.length === 0 && (_jsx("div", { className: "admin-empty", children: "\u041D\u0435\u043C\u0430\u0454 \u0433\u0440\u0443\u043F, \u0449\u043E \u0432\u0456\u0434\u043F\u043E\u0432\u0456\u0434\u0430\u044E\u0442\u044C \u0437\u0430\u043F\u0438\u0442\u0443" }))] }));
    };
    const renderUsersTab = (items, tabRole, searchTerm) => {
        const normalized = searchTerm.trim().toLowerCase();
        const filteredItems = normalized
            ? items.filter((item) => [item.username, item.fullName ?? "", ROLE_LABEL[item.role], item.groupId ?? ""].some((value) => value.toLowerCase().includes(normalized)))
            : items;
        const heading = tabRole === "teacher" ? "Викладачі" : tabRole === "student" ? "Студенти" : "Деканат";
        const createHeading = tabRole === "teacher"
            ? "Додати викладача"
            : tabRole === "student"
                ? "Додати студента"
                : "Додати співробітника деканату";
        const createForm = createUserForms[tabRole];
        return (_jsxs("div", { className: "admin-section", children: [_jsxs("div", { className: "admin-card", children: [_jsx("h3", { children: createHeading }), _jsxs("div", { className: "admin-form-grid", children: [_jsxs("label", { children: ["\u041B\u043E\u0433\u0456\u043D", _jsx("input", { type: "text", value: createForm.username, onChange: (event) => setCreateUserForms((prev) => ({
                                                ...prev,
                                                [tabRole]: { ...prev[tabRole], username: event.target.value }
                                            })), disabled: mutationBusy })] }), _jsxs("label", { children: ["\u041F\u043E\u0432\u043D\u0435 \u0456\u043C'\u044F", _jsx("input", { type: "text", value: createForm.fullName, onChange: (event) => setCreateUserForms((prev) => ({
                                                ...prev,
                                                [tabRole]: { ...prev[tabRole], fullName: event.target.value }
                                            })), disabled: mutationBusy, placeholder: "\u041D\u0435\u043E\u0431\u043E\u0432'\u044F\u0437\u043A\u043E\u0432\u043E" })] }), tabRole === "student" && (_jsxs("label", { children: ["\u0413\u0440\u0443\u043F\u0430", _jsx("input", { type: "text", value: createForm.groupId, onChange: (event) => setCreateUserForms((prev) => ({
                                                ...prev,
                                                [tabRole]: { ...prev[tabRole], groupId: event.target.value }
                                            })), disabled: mutationBusy })] })), _jsxs("label", { children: ["\u041F\u0430\u0440\u043E\u043B\u044C", _jsx("input", { type: "password", value: createForm.password, onChange: (event) => setCreateUserForms((prev) => ({
                                                ...prev,
                                                [tabRole]: { ...prev[tabRole], password: event.target.value }
                                            })), disabled: mutationBusy, placeholder: "\u042F\u043A\u0449\u043E \u043F\u043E\u0440\u043E\u0436\u043D\u044C\u043E \u2014 password123" })] }), _jsx("button", { type: "button", onClick: () => handleCreateUser(tabRole), disabled: mutationBusy, children: "\u0421\u0442\u0432\u043E\u0440\u0438\u0442\u0438" })] }), _jsx("p", { className: "admin-muted", children: "\u042F\u043A\u0449\u043E \u0437\u0430\u043B\u0438\u0448\u0438\u0442\u0438 \u043F\u043E\u043B\u0435 \u043F\u0430\u0440\u043E\u043B\u044F \u043F\u043E\u0440\u043E\u0436\u043D\u0456\u043C, \u0431\u0443\u0434\u0435 \u0432\u0441\u0442\u0430\u043D\u043E\u0432\u043B\u0435\u043D\u043E \u043F\u0430\u0440\u043E\u043B\u044C \u0437\u0430 \u0437\u0430\u043C\u043E\u0432\u0447\u0443\u0432\u0430\u043D\u043D\u044F\u043C password123 (\u0437\u043D\u0430\u0447\u0435\u043D\u043D\u044F \u0432\u0456\u0434\u043E\u0431\u0440\u0430\u0437\u0438\u0442\u044C\u0441\u044F \u0443 \u043F\u043E\u0432\u0456\u0434\u043E\u043C\u043B\u0435\u043D\u043D\u0456 \u043F\u0456\u0441\u043B\u044F \u0441\u0442\u0432\u043E\u0440\u0435\u043D\u043D\u044F)." })] }), _jsxs("div", { className: "admin-card", children: [_jsx("h3", { children: heading }), _jsxs("div", { className: "admin-table admin-table--users", children: [_jsxs("div", { className: "admin-table__header", children: [_jsx("span", { children: "\u041B\u043E\u0433\u0456\u043D" }), _jsx("span", { children: "\u041F\u0406\u0411" }), _jsx("span", { children: "\u0420\u043E\u043B\u044C" }), _jsx("span", { children: "\u0413\u0440\u0443\u043F\u0430" }), _jsx("span", { className: "admin-table__actions", "aria-hidden": true })] }), filteredItems.map((item) => {
                                    const isEditing = tabRole === "teacher"
                                        ? editingTeacherId === item.id
                                        : tabRole === "student"
                                            ? editingStudentId === item.id
                                            : editingDeanId === item.id;
                                    return (_jsxs("div", { className: "admin-table__row", children: [_jsx("div", { children: isEditing ? (_jsx("input", { type: "text", value: userForm.username, onChange: (event) => setUserForm((prev) => ({ ...prev, username: event.target.value })), disabled: mutationBusy })) : (_jsx("strong", { children: item.username })) }), _jsx("div", { children: isEditing ? (_jsx("input", { type: "text", value: userForm.fullName, onChange: (event) => setUserForm((prev) => ({ ...prev, fullName: event.target.value })), disabled: mutationBusy, placeholder: "\u041F\u0406\u0411" })) : (item.fullName ?? "—") }), _jsx("div", { children: isEditing ? (_jsx("select", { value: userForm.role, onChange: (event) => {
                                                        const nextRole = event.target.value;
                                                        setUserForm((prev) => ({
                                                            ...prev,
                                                            role: nextRole,
                                                            groupId: nextRole === "student" ? prev.groupId : null
                                                        }));
                                                    }, disabled: mutationBusy, children: ROLE_OPTIONS.map((option) => (_jsx("option", { value: option, children: ROLE_LABEL[option] }, option))) })) : (ROLE_LABEL[item.role]) }), _jsx("div", { children: isEditing ? (userForm.role === "student" ? (_jsx("input", { type: "text", value: userForm.groupId ?? "", onChange: (event) => setUserForm((prev) => ({
                                                        ...prev,
                                                        groupId: event.target.value ? event.target.value : null
                                                    })), disabled: mutationBusy })) : (_jsx("span", { className: "admin-muted", children: "\u041D\u0435 \u0432\u0438\u043C\u0430\u0433\u0430\u0454\u0442\u044C\u0441\u044F" }))) : item.role === "student" ? (item.groupId ?? "—") : ("—") }), _jsx("div", { className: "admin-table__actions", children: isEditing ? (_jsxs(_Fragment, { children: [_jsx("button", { type: "button", onClick: () => handleUpdateUser(item.id), disabled: mutationBusy, children: "\u0417\u0431\u0435\u0440\u0435\u0433\u0442\u0438" }), _jsx("button", { type: "button", className: "secondary", onClick: cancelUserEdit, children: "\u0421\u043A\u0430\u0441\u0443\u0432\u0430\u0442\u0438" })] })) : (_jsxs(_Fragment, { children: [_jsx("button", { type: "button", onClick: () => startUserEdit(item, tabRole), children: "\u0420\u0435\u0434\u0430\u0433\u0443\u0432\u0430\u0442\u0438" }), _jsx("button", { type: "button", onClick: () => handleResetPassword(item), disabled: mutationBusy, children: "\u0421\u043A\u0438\u043D\u0443\u0442\u0438 \u043F\u0430\u0440\u043E\u043B\u044C" }), _jsx("button", { type: "button", className: "danger", onClick: () => handleDeleteUser(item), disabled: mutationBusy, children: "\u0412\u0438\u0434\u0430\u043B\u0438\u0442\u0438" })] })) })] }, item.id));
                                }), filteredItems.length === 0 && (_jsx("div", { className: "admin-empty", children: "\u041D\u0435\u043C\u0430\u0454 \u043A\u043E\u0440\u0438\u0441\u0442\u0443\u0432\u0430\u0447\u0456\u0432, \u0449\u043E \u0432\u0456\u0434\u043F\u043E\u0432\u0456\u0434\u0430\u044E\u0442\u044C \u0437\u0430\u043F\u0438\u0442\u0443" }))] })] })] }));
    };
    const renderChangeRequestsTab = (searchTerm) => {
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
        return (_jsxs("div", { className: "admin-card admin-card--requests", children: [_jsxs("div", { className: "admin-card__header admin-card__header--stacked", children: [_jsxs("div", { children: [_jsx("h3", { children: "\u0417\u0430\u043F\u0438\u0442\u0438 \u043D\u0430 \u0437\u043C\u0456\u043D\u0438 \u0440\u043E\u0437\u043A\u043B\u0430\u0434\u0443" }), _jsx("p", { className: "admin-muted", children: "\u041E\u043F\u0440\u0430\u0446\u044C\u043E\u0432\u0443\u0439\u0442\u0435 \u043F\u0440\u043E\u043F\u043E\u0437\u0438\u0446\u0456\u0457 \u0432\u0438\u043A\u043B\u0430\u0434\u0430\u0447\u0456\u0432 \u0449\u043E\u0434\u043E \u0437\u043C\u0456\u043D\u0438 \u0447\u0430\u0441\u0443, \u0430\u0443\u0434\u0438\u0442\u043E\u0440\u0456\u0439 \u0447\u0438 \u0442\u0438\u043F\u0443 \u0437\u0430\u043D\u044F\u0442\u044C" })] }), _jsxs("div", { className: "admin-request-controls", children: [_jsx("div", { className: "admin-request-filters", role: "group", "aria-label": "\u0424\u0456\u043B\u044C\u0442\u0440 \u0437\u0430 \u0441\u0442\u0430\u0442\u0443\u0441\u043E\u043C", children: CHANGE_STATUS_FILTERS.map((option) => (_jsx("button", { type: "button", className: option.value === changeStatusFilter ? "active" : "", onClick: () => setChangeStatusFilter(option.value), disabled: changeRequestsLoading && option.value !== changeStatusFilter, children: option.label }, option.value))) }), _jsx("button", { type: "button", onClick: handleRefreshChangeRequests, disabled: changeRequestsLoading, children: "\u041E\u043D\u043E\u0432\u0438\u0442\u0438" })] })] }), changeRequestsLoading && _jsx("p", { children: "\u0417\u0430\u0432\u0430\u043D\u0442\u0430\u0436\u0435\u043D\u043D\u044F \u0437\u0430\u043F\u0438\u0442\u0456\u0432..." }), changeRequestsError && _jsx("p", { className: "error-message", children: changeRequestsError }), !changeRequestsLoading && !changeRequestsError && filteredRequests.length === 0 ? (_jsx("p", { className: "admin-empty", children: normalized ? "Не знайдено запитів за вашим запитом" : "Запитів поки немає" })) : (_jsx("div", { className: "admin-request-list", children: filteredRequests.map((request) => {
                        const changeItems = buildChangeItems(request);
                        const subgroup = findRequestSubgroup(request);
                        const dayLabel = DAY_LABELS[request.originalEntry.dayOfWeek] ??
                            `День ${request.originalEntry.dayOfWeek + 1}`;
                        const weekLabel = WEEK_VARIANT_LABEL[request.originalEntry.weekType] ?? request.originalEntry.weekType;
                        const lessonTypeLabel = LESSON_TYPE_LABEL[request.originalEntry.lessonType] ?? request.originalEntry.lessonType;
                        const originalClassroom = getOriginalClassroom(request) || "—";
                        const currentChanged = hasCurrentEntryChanged(request);
                        return (_jsxs("article", { className: `admin-request-card status-${request.status}`, children: [_jsxs("header", { className: "admin-request-card__header", children: [_jsxs("div", { children: [_jsxs("h4", { children: [request.originalEntry.subject, " \u2014 ", request.originalEntry.groupId] }), _jsxs("p", { className: "admin-request-card__context", children: [dayLabel, ", ", request.originalEntry.timeSlot, ", ", weekLabel] }), _jsxs("p", { className: "admin-request-card__context", children: ["\u0422\u0438\u043F: ", lessonTypeLabel, " \u00B7 \u0410\u0443\u0434\u0438\u0442\u043E\u0440\u0456\u044F: ", originalClassroom] }), subgroup ? (_jsxs("p", { className: "admin-request-card__context", children: ["\u041F\u0456\u0434\u0433\u0440\u0443\u043F\u0430: ", subgroup.name] })) : (_jsx("p", { className: "admin-request-card__context", children: "\u041F\u043E\u0432\u043D\u0430 \u0433\u0440\u0443\u043F\u0430" }))] }), _jsxs("div", { className: "admin-request-card__status", "aria-label": "\u0406\u043D\u0444\u043E\u0440\u043C\u0430\u0446\u0456\u044F \u043F\u0440\u043E \u0437\u0430\u043F\u0438\u0442", children: [_jsx("span", { className: `status-badge status-${request.status}`, children: CHANGE_STATUS_LABEL[request.status] }), _jsxs("span", { children: ["\u0412\u0438\u043A\u043B\u0430\u0434\u0430\u0447: ", request.teacherName ?? request.teacherId] }), _jsxs("span", { children: ["\u0421\u0442\u0432\u043E\u0440\u0435\u043D\u043E: ", formatDateTime(request.createdAt)] }), request.status !== "pending" && (_jsxs("span", { children: ["\u041E\u043F\u0440\u0430\u0446\u044C\u043E\u0432\u0430\u043D\u043E: ", formatDateTime(request.resolvedAt), request.resolvedBy ? ` — ${request.resolvedBy}` : ""] }))] })] }), _jsxs("div", { className: "admin-request-card__body", children: [currentChanged && request.currentEntry && (_jsx("p", { className: "admin-request-warning", children: "\u0420\u043E\u0437\u043A\u043B\u0430\u0434 \u0434\u043B\u044F \u0446\u044C\u043E\u0433\u043E \u0437\u0430\u043F\u0438\u0441\u0443 \u0432\u0436\u0435 \u0431\u0443\u043B\u043E \u0437\u043C\u0456\u043D\u0435\u043D\u043E \u043F\u0456\u0441\u043B\u044F \u0441\u0442\u0432\u043E\u0440\u0435\u043D\u043D\u044F \u0437\u0430\u043F\u0438\u0442\u0443." })), changeItems.length > 0 ? (_jsx("ul", { className: "admin-request-changes", children: changeItems.map((item) => (_jsxs("li", { children: [_jsx("strong", { children: item.label }), _jsxs("span", { children: [item.from, " \u2192 ", item.to] })] }, item.label))) })) : (_jsx("p", { className: "admin-muted", children: "\u0426\u0435\u0439 \u0437\u0430\u043F\u0438\u0442 \u043D\u0435 \u043C\u0456\u0441\u0442\u0438\u0442\u044C \u0437\u043C\u0456\u043D" })), request.note && (_jsxs("p", { className: "admin-request-note", children: [_jsx("strong", { children: "\u041A\u043E\u043C\u0435\u043D\u0442\u0430\u0440 \u0432\u0438\u043A\u043B\u0430\u0434\u0430\u0447\u0430:" }), " ", request.note] })), request.status !== "pending" && request.resolutionNote && (_jsxs("p", { className: "admin-request-note", children: [_jsx("strong", { children: "\u041A\u043E\u043C\u0435\u043D\u0442\u0430\u0440 \u0434\u0435\u043A\u0430\u043D\u0430\u0442\u0443:" }), " ", request.resolutionNote] }))] }), request.status === "pending" && (_jsxs("footer", { className: "admin-request-card__actions", children: [_jsx("button", { type: "button", onClick: () => openActionModal(request, "approve"), children: "\u0421\u0445\u0432\u0430\u043B\u0438\u0442\u0438" }), _jsx("button", { type: "button", className: "danger", onClick: () => openActionModal(request, "reject"), children: "\u0412\u0456\u0434\u0445\u0438\u043B\u0438\u0442\u0438" })] }))] }, request.id));
                    }) }))] }));
    };
    const renderLogsTab = (searchTerm) => {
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
        return (_jsxs("div", { className: "admin-card", children: [_jsxs("div", { className: "admin-card__header", children: [_jsx("h3", { children: "\u0416\u0443\u0440\u043D\u0430\u043B \u0434\u0456\u0439" }), _jsx("button", { type: "button", onClick: loadLogs, disabled: logsLoading, children: "\u041E\u043D\u043E\u0432\u0438\u0442\u0438" })] }), _jsxs("div", { className: "admin-table admin-table--stacked", children: [_jsxs("div", { className: "admin-table__header", children: [_jsx("span", { children: "\u0427\u0430\u0441" }), _jsx("span", { children: "\u041A\u043E\u0440\u0438\u0441\u0442\u0443\u0432\u0430\u0447" }), _jsx("span", { children: "\u0414\u0456\u044F" }), _jsx("span", { children: "\u041E\u0431'\u0454\u043A\u0442" }), _jsx("span", { children: "\u0414\u0435\u0442\u0430\u043B\u0456" })] }), filteredLogs.map((entry) => {
                            const parsedDetails = parseAuditDetails(entry.details);
                            return (_jsxs("div", { className: "admin-table__row", children: [_jsx("div", { children: new Date(entry.createdAt).toLocaleString() }), _jsx("div", { children: entry.username ?? "—" }), _jsx("div", { children: entry.action }), _jsxs("div", { children: [entry.entityType, entry.entityId ? ` #${entry.entityId}` : ""] }), _jsx("div", { children: parsedDetails ? (_jsx("pre", { className: "admin-log-details", children: parsedDetails })) : ("—") })] }, entry.id));
                        }), filteredLogs.length === 0 && (_jsx("div", { className: "admin-empty", children: normalized ? "Немає записів за вашим запитом" : "Журнал ще не містить записів" }))] })] }));
    };
    const parseAuditDetails = (details) => {
        if (!details) {
            return null;
        }
        try {
            const parsed = JSON.parse(details);
            return JSON.stringify(parsed, null, 2);
        }
        catch (error) {
            return details;
        }
    };
    const renderActiveTab = () => {
        if (loading && !overview) {
            return _jsx("p", { children: "\u0417\u0430\u0432\u0430\u043D\u0442\u0430\u0436\u0435\u043D\u043D\u044F..." });
        }
        switch (activeTab) {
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
            case "logs":
                return renderLogsTab(currentSearch);
            default:
                return null;
        }
    };
    return (_jsxs("div", { className: "admin-page", children: [_jsxs("header", { className: "admin-header", children: [_jsxs("div", { children: [_jsx("h1", { children: "\u0410\u0434\u043C\u0456\u043D \u043F\u0430\u043D\u0435\u043B\u044C" }), user && _jsxs("p", { children: ["\u0412\u0456\u0442\u0430\u0454\u043C\u043E, ", user.username, " (", user.role, ")"] })] }), _jsxs("div", { className: "admin-header__actions", children: [_jsx("button", { type: "button", className: "secondary", onClick: () => navigate("/editor"), children: "\u0414\u043E \u0440\u043E\u0437\u043A\u043B\u0430\u0434\u0443" }), _jsx("button", { type: "button", onClick: () => {
                                    clearAuth();
                                    navigate("/");
                                }, children: "\u0412\u0438\u0439\u0442\u0438" })] })] }), _jsx("nav", { className: "admin-tabs", "aria-label": "\u0410\u0434\u043C\u0456\u043D-\u0440\u043E\u0437\u0434\u0456\u043B\u0438", children: TABS.map((tab) => (_jsx("button", { type: "button", className: tab.key === activeTab ? "active" : "", onClick: () => setActiveTab(tab.key), children: tab.label }, tab.key))) }), error && _jsx("p", { className: "error-message", children: error }), status && _jsx("p", { className: "status-message", children: status }), _jsxs("div", { className: "admin-search", children: [_jsx("input", { type: "search", placeholder: SEARCH_PLACEHOLDERS[activeTab], value: currentSearch, onChange: (event) => handleSearchChange(event.target.value) }), currentSearch && (_jsx("button", { type: "button", className: "secondary", onClick: () => handleSearchChange(""), children: "\u041E\u0447\u0438\u0441\u0442\u0438\u0442\u0438" }))] }), _jsx("div", { className: "admin-content", children: renderActiveTab() }), actionModal && (_jsx("div", { className: "modal-overlay", role: "dialog", "aria-modal": "true", children: _jsxs("div", { className: "modal", children: [_jsx("h2", { children: actionModal.mode === "approve" ? "Схвалити запит" : "Відхилити запит" }), _jsxs("p", { className: "modal-subtitle", children: [actionModal.request.originalEntry.subject, " \u2014 ", actionModal.request.originalEntry.groupId, actionModal.request.subgroupName ? ` (${actionModal.request.subgroupName})` : ""] }), _jsxs("form", { className: "modal-form", onSubmit: handleSubmitAction, children: [_jsxs("label", { children: ["\u041A\u043E\u043C\u0435\u043D\u0442\u0430\u0440 \u0434\u043B\u044F \u0432\u0438\u043A\u043B\u0430\u0434\u0430\u0447\u0430", _jsx("textarea", { value: actionNote, onChange: (event) => setActionNote(event.target.value), rows: 3, placeholder: "\u041F\u043E\u044F\u0441\u043D\u0456\u0442\u044C \u0440\u0456\u0448\u0435\u043D\u043D\u044F (\u043D\u0435\u043E\u0431\u043E\u0432'\u044F\u0437\u043A\u043E\u0432\u043E)" })] }), actionError && _jsx("p", { className: "error-message", children: actionError }), _jsxs("div", { className: "modal-actions", children: [_jsx("button", { type: "submit", disabled: actionBusy, children: actionBusy
                                                ? "Збереження..."
                                                : actionModal.mode === "approve"
                                                    ? "Схвалити"
                                                    : "Відхилити" }), _jsx("button", { type: "button", className: "secondary", onClick: closeActionModal, disabled: actionBusy, children: "\u0421\u043A\u0430\u0441\u0443\u0432\u0430\u0442\u0438" })] })] })] }) }))] }));
};
export default AdminPage;
