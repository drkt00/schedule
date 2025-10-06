import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { createScheduleChangeRequest, fetchTeacherChangeRequests, fetchTeacherSchedule } from "../api/schedule";
import { useAuthStore } from "../store/authStore";
import { LESSON_TYPE_LABEL, LESSON_TYPES, ROLE_LABEL, TIME_SLOTS, WEEK_VARIANTS, WEEK_VARIANT_LABEL } from "../types";
const DAY_OPTIONS = [
    { value: 0, label: "Понеділок", short: "Пн" },
    { value: 1, label: "Вівторок", short: "Вт" },
    { value: 2, label: "Середа", short: "Ср" },
    { value: 3, label: "Четвер", short: "Чт" },
    { value: 4, label: "П’ятниця", short: "Пт" }
];
const STATUS_LABEL = {
    pending: "Очікує",
    approved: "Схвалено",
    rejected: "Відхилено"
};
const DEFAULT_REQUEST_FORM = {
    classroom: "",
    dayOfWeek: DAY_OPTIONS[0]?.value ?? 0,
    timeSlot: TIME_SLOTS[0],
    weekType: WEEK_VARIANTS[0],
    lessonType: LESSON_TYPES[0],
    note: ""
};
const getTimeSlotOrder = (slot) => {
    const index = TIME_SLOTS.indexOf(slot);
    return index >= 0 ? index : TIME_SLOTS.length;
};
const flattenTeacherLessons = (entries, teacherId) => {
    const lessons = [];
    entries.forEach((entry) => {
        if (!entry.id) {
            return;
        }
        const relevantSubgroups = entry.subgroups?.filter((subgroup) => !teacherId || subgroup.teacherId === teacherId) ?? [];
        if (relevantSubgroups.length > 0) {
            relevantSubgroups.forEach((subgroup, index) => {
                lessons.push({
                    id: `${entry.id}-sub-${index}`,
                    scheduleId: entry.id,
                    groupId: entry.groupId,
                    subject: subgroup.subject,
                    classroom: subgroup.classroom,
                    lessonType: subgroup.lessonType,
                    weekType: entry.weekType,
                    dayOfWeek: entry.dayOfWeek,
                    timeSlot: entry.timeSlot,
                    subgroupName: subgroup.name
                });
            });
            return;
        }
        if (!teacherId || entry.teacherId === teacherId) {
            lessons.push({
                id: `${entry.id}-main`,
                scheduleId: entry.id,
                groupId: entry.groupId,
                subject: entry.subject,
                classroom: entry.classroom,
                lessonType: entry.lessonType,
                weekType: entry.weekType,
                dayOfWeek: entry.dayOfWeek,
                timeSlot: entry.timeSlot
            });
        }
    });
    return lessons;
};
const formatDateTime = (value) => {
    if (!value) {
        return "";
    }
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return value;
    }
    return date.toLocaleString("uk-UA", {
        hour: "2-digit",
        minute: "2-digit",
        day: "2-digit",
        month: "2-digit"
    });
};
const getSubgroupClassroom = (request) => {
    if (!request.subgroupName) {
        return request.originalEntry.classroom;
    }
    const subgroup = request.originalEntry.subgroups?.find((item) => item.name === request.subgroupName);
    return subgroup?.classroom ?? request.originalEntry.classroom;
};
const getSubgroupLessonType = (request) => {
    if (!request.subgroupName) {
        return request.originalEntry.lessonType;
    }
    const subgroup = request.originalEntry.subgroups?.find((item) => item.name === request.subgroupName);
    return subgroup?.lessonType ?? request.originalEntry.lessonType;
};
const TeacherSchedulePage = () => {
    const navigate = useNavigate();
    const { user, clearAuth } = useAuthStore();
    const [entries, setEntries] = useState([]);
    const [changeRequests, setChangeRequests] = useState([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [requestsLoading, setRequestsLoading] = useState(false);
    const [requestsError, setRequestsError] = useState(null);
    const [activeTab, setActiveTab] = useState("schedule");
    const [viewMode, setViewMode] = useState("day");
    const [selectedWeekType, setSelectedWeekType] = useState(WEEK_VARIANTS[0]);
    const [selectedDay, setSelectedDay] = useState(DAY_OPTIONS[0]?.value ?? 0);
    const [initialized, setInitialized] = useState(false);
    const [statusMessage, setStatusMessage] = useState(null);
    const [unreadCount, setUnreadCount] = useState(0);
    const [requestsOpen, setRequestsOpen] = useState(false);
    const [requestModalOpen, setRequestModalOpen] = useState(false);
    const [requestLesson, setRequestLesson] = useState(null);
    const [requestForm, setRequestForm] = useState({
        ...DEFAULT_REQUEST_FORM
    });
    const [requestStream, setRequestStream] = useState("");
    const [requestError, setRequestError] = useState(null);
    const [requestSubmitting, setRequestSubmitting] = useState(false);
    const [requestIsRemoval, setRequestIsRemoval] = useState(false);
    // panel replaced by tab view
    const loadSchedule = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const data = await fetchTeacherSchedule();
            setEntries(data);
        }
        catch (err) {
            const message = err instanceof Error ? err.message : "Не вдалося завантажити розклад";
            setError(message);
        }
        finally {
            setLoading(false);
        }
    }, []);
    const loadChangeRequests = useCallback(async () => {
        setRequestsLoading(true);
        setRequestsError(null);
        try {
            const data = await fetchTeacherChangeRequests();
            setChangeRequests(data);
            // unread = pending
            setUnreadCount(data.filter((r) => r.status === "pending").length);
        }
        catch (err) {
            const message = err instanceof Error ? err.message : "Не вдалося завантажити запити";
            setRequestsError(message);
        }
        finally {
            setRequestsLoading(false);
        }
    }, []);
    useEffect(() => {
        void loadSchedule();
        void loadChangeRequests();
    }, [loadSchedule, loadChangeRequests]);
    useEffect(() => {
        if (initialized || entries.length === 0) {
            return;
        }
        const variantWithEntries = WEEK_VARIANTS.find((variant) => entries.some((item) => item.weekType === variant));
        if (variantWithEntries) {
            setSelectedWeekType(variantWithEntries);
            const days = entries
                .filter((item) => item.weekType === variantWithEntries)
                .map((item) => item.dayOfWeek);
            if (days.length > 0) {
                setSelectedDay(Math.min(...days));
            }
        }
        else {
            setSelectedDay(entries[0]?.dayOfWeek ?? DAY_OPTIONS[0]?.value ?? 0);
        }
        setInitialized(true);
    }, [entries, initialized]);
    const teacherId = user?.username;
    const lessons = useMemo(() => {
        const flattened = flattenTeacherLessons(entries, teacherId);
        return flattened.sort((a, b) => {
            const weekDiff = WEEK_VARIANTS.indexOf(a.weekType) - WEEK_VARIANTS.indexOf(b.weekType);
            if (weekDiff !== 0) {
                return weekDiff;
            }
            if (a.dayOfWeek !== b.dayOfWeek) {
                return a.dayOfWeek - b.dayOfWeek;
            }
            const slotDiff = getTimeSlotOrder(a.timeSlot) - getTimeSlotOrder(b.timeSlot);
            if (slotDiff !== 0) {
                return slotDiff;
            }
            return a.subject.localeCompare(b.subject);
        });
    }, [entries, teacherId]);
    const lessonsByWeek = useMemo(() => {
        const record = {};
        WEEK_VARIANTS.forEach((variant) => {
            record[variant] = [];
        });
        lessons.forEach((lesson) => {
            record[lesson.weekType].push(lesson);
        });
        return record;
    }, [lessons]);
    useEffect(() => {
        const weekLessons = lessonsByWeek[selectedWeekType] ?? [];
        if (weekLessons.length === 0) {
            return;
        }
        const exists = weekLessons.some((lesson) => lesson.dayOfWeek === selectedDay);
        if (!exists) {
            const minDay = weekLessons.reduce((min, lesson) => (lesson.dayOfWeek < min ? lesson.dayOfWeek : min), weekLessons[0].dayOfWeek);
            setSelectedDay(minDay);
        }
    }, [lessonsByWeek, selectedWeekType, selectedDay]);
    const weekLessons = lessonsByWeek[selectedWeekType] ?? [];
    const dailyLessons = useMemo(() => {
        return weekLessons
            .filter((lesson) => lesson.dayOfWeek === selectedDay)
            .sort((a, b) => getTimeSlotOrder(a.timeSlot) - getTimeSlotOrder(b.timeSlot));
    }, [weekLessons, selectedDay]);
    const weeklyMatrix = useMemo(() => {
        const map = new Map();
        weekLessons.forEach((lesson) => {
            const key = `${lesson.dayOfWeek}-${lesson.timeSlot}`;
            const current = map.get(key) ?? [];
            current.push(lesson);
            current.sort((a, b) => a.groupId.localeCompare(b.groupId));
            map.set(key, current);
        });
        return map;
    }, [weekLessons]);
    const selectedDayLabel = DAY_OPTIONS.find((day) => day.value === selectedDay)?.label ?? "";
    const selectedDayShort = DAY_OPTIONS.find((day) => day.value === selectedDay)?.short ?? "";
    const handleSignOut = () => {
        clearAuth();
        navigate("/", { replace: true });
    };
    const handleRefresh = () => {
        void loadSchedule();
        void loadChangeRequests();
    };
    const openRequestModal = (lesson, removal = false) => {
        setRequestLesson(lesson);
        setRequestForm({
            classroom: lesson.classroom,
            dayOfWeek: lesson.dayOfWeek,
            timeSlot: lesson.timeSlot,
            weekType: lesson.weekType,
            lessonType: lesson.lessonType,
            note: ""
        });
        // default stream derived from groupId suffix (kept for compatibility)
        const parts = lesson.groupId.split("-");
        setRequestStream(parts[parts.length - 1] ?? "");
        setRequestIsRemoval(Boolean(removal));
        setRequestError(null);
        setRequestModalOpen(true);
    };
    const closeRequestModal = () => {
        setRequestModalOpen(false);
        setRequestLesson(null);
        setRequestError(null);
        setRequestForm({ ...DEFAULT_REQUEST_FORM });
    };
    const handleRequestChange = (field, value) => {
        setRequestForm((prev) => ({ ...prev, [field]: value }));
    };
    const handleSubmitRequest = async (event) => {
        event.preventDefault();
        if (!requestLesson) {
            return;
        }
        setRequestError(null);
        const trimmedClassroom = requestForm.classroom.trim();
        const trimmedNote = requestForm.note.trim();
        const changes = {};
        if (trimmedClassroom && trimmedClassroom !== requestLesson.classroom) {
            changes.classroom = trimmedClassroom;
        }
        if (requestForm.dayOfWeek !== requestLesson.dayOfWeek) {
            changes.dayOfWeek = requestForm.dayOfWeek;
        }
        if (requestForm.timeSlot !== requestLesson.timeSlot) {
            changes.timeSlot = requestForm.timeSlot;
        }
        if (requestForm.weekType !== requestLesson.weekType) {
            changes.weekType = requestForm.weekType;
        }
        if (requestForm.lessonType !== requestLesson.lessonType) {
            changes.lessonType = requestForm.lessonType;
        }
        if (Object.keys(changes).length === 0 && !requestIsRemoval) {
            setRequestError("Змініть хоча б одне поле перед відправкою.");
            return;
        }
        setRequestSubmitting(true);
        try {
            const payload = {
                scheduleId: requestLesson.scheduleId,
                changes,
                note: trimmedNote ? trimmedNote : undefined,
                subgroupName: requestLesson.subgroupName ?? undefined,
                stream: requestStream ? requestStream : undefined,
                // removal flag
                remove: requestIsRemoval ? true : undefined
            };
            const created = await createScheduleChangeRequest(payload);
            setChangeRequests((prev) => [created, ...prev]);
            if (created.status === "pending") {
                setUnreadCount((n) => n + 1);
            }
            setRequestModalOpen(false);
            setRequestLesson(null);
            setStatusMessage("Запит на зміну розкладу надіслано до деканату.");
        }
        catch (err) {
            const message = err instanceof Error ? err.message : "Не вдалося створити запит";
            setRequestError(message);
        }
        finally {
            setRequestSubmitting(false);
        }
    };
    const renderLessonDetails = (lesson) => {
        const slotIndex = getTimeSlotOrder(lesson.timeSlot) + 1;
        return (_jsxs("div", { className: "teacher-lesson-card", children: [_jsxs("header", { className: "teacher-lesson-card__header", children: [_jsx("span", { className: "teacher-lesson-card__pair", children: `${slotIndex} пара — ${lesson.timeSlot}` }), _jsxs("span", { className: "teacher-lesson-card__group", children: [lesson.groupId, lesson.subgroupName ? ` (${lesson.subgroupName})` : ""] })] }), _jsxs("div", { className: "teacher-lesson-card__body", children: [_jsx("h3", { children: lesson.subject }), _jsx("p", { children: LESSON_TYPE_LABEL[lesson.lessonType] }), _jsxs("p", { children: ["\u0410\u0443\u0434\u0438\u0442\u043E\u0440\u0456\u044F: ", lesson.classroom] })] }), _jsxs("div", { className: "teacher-lesson-card__actions", children: [_jsx("button", { className: "btn btn--secondary", onClick: () => openRequestModal(lesson, false), children: "\u0417\u0430\u043F\u0440\u043E\u043F\u043E\u043D\u0443\u0432\u0430\u0442\u0438 \u0437\u043C\u0456\u043D\u0443" }), _jsx("button", { className: "btn btn--danger", onClick: () => openRequestModal(lesson, true), children: "\u0417\u043D\u044F\u0442\u0438 \u043F\u0430\u0440\u0443" })] })] }, lesson.id));
    };
    const buildChangeList = (request) => {
        const changes = [];
        if (request.changes.classroom) {
            changes.push({
                label: "Аудиторія",
                from: getSubgroupClassroom(request) ?? "—",
                to: request.changes.classroom
            });
        }
        if (request.changes.dayOfWeek !== undefined) {
            const label = DAY_OPTIONS.find((day) => day.value === request.originalEntry.dayOfWeek)?.label;
            const nextLabel = DAY_OPTIONS.find((day) => day.value === request.changes.dayOfWeek)?.label;
            changes.push({
                label: "День",
                from: label ?? String(request.originalEntry.dayOfWeek + 1),
                to: nextLabel ?? String((request.changes.dayOfWeek ?? 0) + 1)
            });
        }
        if (request.changes.timeSlot) {
            changes.push({
                label: "Пара",
                from: request.originalEntry.timeSlot,
                to: request.changes.timeSlot
            });
        }
        if (request.changes.weekType) {
            changes.push({
                label: "Тиждень",
                from: WEEK_VARIANT_LABEL[request.originalEntry.weekType],
                to: WEEK_VARIANT_LABEL[request.changes.weekType]
            });
        }
        if (request.changes.lessonType) {
            changes.push({
                label: "Тип заняття",
                from: LESSON_TYPE_LABEL[getSubgroupLessonType(request)],
                to: LESSON_TYPE_LABEL[request.changes.lessonType]
            });
        }
        return changes;
    };
    return (_jsxs("div", { className: "teacher-page", children: [_jsxs("header", { className: "teacher-header", children: [_jsxs("div", { children: [_jsx("h1", { children: "\u041C\u0456\u0439 \u0440\u043E\u0437\u043A\u043B\u0430\u0434" }), user && (_jsxs("p", { children: [user.username, " \u2014 ", ROLE_LABEL[user.role]] }))] }), _jsxs("div", { className: "teacher-header__actions", children: [_jsx("button", { className: "btn btn--secondary", onClick: handleRefresh, disabled: loading || requestsLoading, children: "\u041E\u043D\u043E\u0432\u0438\u0442\u0438" }), _jsx("button", { className: "btn btn--ghost", onClick: handleSignOut, children: "\u0412\u0438\u0439\u0442\u0438" })] })] }), statusMessage && _jsx("p", { className: "status-message", children: statusMessage }), _jsxs("section", { className: "teacher-controls", children: [_jsxs("div", { className: "teacher-controls__group", children: [_jsx("span", { children: "\u041F\u0435\u0440\u0435\u0433\u043B\u044F\u0434" }), _jsxs("div", { className: "teacher-view-toggle", children: [_jsx("button", { className: viewMode === "day" ? "active" : "", onClick: () => setViewMode("day"), children: "\u0414\u0435\u043D\u044C" }), _jsx("button", { className: viewMode === "week" ? "active" : "", onClick: () => setViewMode("week"), children: "\u0422\u0438\u0436\u0434\u0435\u043D\u044C" })] })] }), _jsx("div", { className: "teacher-controls__group", children: _jsxs("label", { children: ["\u0422\u0438\u0436\u0434\u0435\u043D\u044C", _jsx("select", { value: selectedWeekType, onChange: (event) => setSelectedWeekType(event.target.value), children: WEEK_VARIANTS.map((variant) => (_jsx("option", { value: variant, children: WEEK_VARIANT_LABEL[variant] }, variant))) })] }) }), viewMode === "day" && (_jsxs("div", { className: "teacher-controls__group", children: [_jsx("span", { children: "\u0414\u0435\u043D\u044C" }), _jsx("div", { className: "teacher-day-toggle", children: DAY_OPTIONS.map((day) => (_jsx("button", { className: day.value === selectedDay ? "active" : "", onClick: () => setSelectedDay(day.value), children: day.short }, day.value))) })] }))] }), loading && _jsx("p", { children: "\u0417\u0430\u0432\u0430\u043D\u0442\u0430\u0436\u0435\u043D\u043D\u044F \u0440\u043E\u0437\u043A\u043B\u0430\u0434\u0443..." }), activeTab === "schedule" && error && _jsx("p", { className: "error-message", children: error }), !loading && !error && (_jsx("section", { className: "teacher-schedule", children: lessons.length === 0 ? (_jsx("p", { className: "teacher-empty", children: "\u0414\u043B\u044F \u0432\u0430\u0441 \u043D\u0435\u043C\u0430\u0454 \u0437\u0430\u043F\u043B\u0430\u043D\u043E\u0432\u0430\u043D\u0438\u0445 \u0437\u0430\u043D\u044F\u0442\u044C." })) : viewMode === "day" ? (_jsxs("div", { className: "teacher-day-view", children: [_jsxs("header", { className: "teacher-day-view__header", children: [_jsxs("h2", { children: [selectedDayLabel, " \u2014 ", WEEK_VARIANT_LABEL[selectedWeekType]] }), _jsx("span", { children: selectedDayShort })] }), dailyLessons.length === 0 ? (_jsx("p", { className: "teacher-empty", children: "\u0423 \u0446\u0435\u0439 \u0434\u0435\u043D\u044C \u043D\u0435\u043C\u0430\u0454 \u0437\u0430\u043D\u044F\u0442\u044C." })) : (_jsx("div", { className: "teacher-lesson-list", children: dailyLessons.map((lesson) => renderLessonDetails(lesson)) }))] })) : (_jsx("div", { className: "teacher-week-view", children: _jsxs("table", { children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "\u041F\u0430\u0440\u0430" }), DAY_OPTIONS.map((day) => (_jsx("th", { children: day.short }, day.value)))] }) }), _jsx("tbody", { children: TIME_SLOTS.map((slot, index) => (_jsxs("tr", { children: [_jsxs("td", { className: "teacher-week-view__time", children: [_jsxs("span", { children: [index + 1, " \u043F\u0430\u0440\u0430"] }), _jsx("span", { children: slot })] }), DAY_OPTIONS.map((day) => {
                                            const key = `${day.value}-${slot}`;
                                            const cellLessons = weeklyMatrix.get(key) ?? [];
                                            return (_jsx("td", { children: cellLessons.length === 0 ? (_jsx("span", { className: "teacher-week-view__empty", children: "\u2014" })) : (cellLessons.map((lesson) => (_jsxs("div", { className: "teacher-week-view__lesson", children: [_jsx("strong", { children: lesson.subject }), _jsx("span", { children: lesson.groupId }), lesson.subgroupName && _jsxs("span", { children: ["(", lesson.subgroupName, ")"] }), _jsx("span", { children: LESSON_TYPE_LABEL[lesson.lessonType] }), _jsxs("span", { children: ["\u0410\u0443\u0434. ", lesson.classroom] })] }, lesson.id)))) }, key));
                                        })] }, slot))) })] }) })) })), _jsxs("section", { className: "teacher-request-panel", children: [_jsxs("button", { className: `btn btn--ghost teacher-request-toggle ${requestsOpen ? "open" : ""}`, onClick: () => setRequestsOpen((v) => !v), "aria-expanded": requestsOpen, children: [_jsx("span", { className: "toggle-label", children: "\u0406\u0441\u0442\u043E\u0440\u0456\u044F \u0437\u043C\u0456\u043D" }), _jsx("span", { className: "toggle-count", children: changeRequests.length }), _jsx("span", { className: "toggle-arrow", "aria-hidden": true })] }), _jsxs("div", { className: `teacher-request-panel__body ${requestsOpen ? "open" : ""}`, children: [requestsLoading && _jsx("p", { children: "\u0417\u0430\u0432\u0430\u043D\u0442\u0430\u0436\u0435\u043D\u043D\u044F \u0437\u0430\u043F\u0438\u0442\u0456\u0432..." }), requestsError && _jsx("p", { className: "error-message", children: requestsError }), !requestsLoading && !requestsError && changeRequests.length === 0 && (_jsx("p", { className: "teacher-empty", children: "\u0417\u0430\u043F\u0438\u0442\u0456\u0432 \u043F\u043E\u043A\u0438 \u043D\u0435\u043C\u0430\u0454." })), !requestsLoading && !requestsError && changeRequests.length > 0 && (_jsx("div", { className: "teacher-request-list", children: changeRequests.map((request) => {
                                    const changes = buildChangeList(request);
                                    const originalSubgroup = request.subgroupName
                                        ? request.originalEntry.subgroups?.find((item) => item.name === request.subgroupName)
                                        : undefined;
                                    return (_jsxs("article", { className: "teacher-request-card", children: [_jsxs("header", { className: "teacher-request-card__header", children: [_jsxs("div", { children: [_jsxs("h3", { children: [request.originalEntry.subject, " \u2014 ", request.originalEntry.groupId, request.subgroupName ? ` (${request.subgroupName})` : ""] }), _jsxs("span", { className: "teacher-request-card__meta", children: ["\u0421\u0442\u0432\u043E\u0440\u0435\u043D\u043E: ", formatDateTime(request.createdAt)] })] }), _jsx("span", { className: `teacher-request-status status-${request.status}`, children: STATUS_LABEL[request.status] })] }), _jsxs("div", { className: "teacher-request-card__body", children: [changes.length > 0 && (_jsx("ul", { className: "teacher-request-changes", children: changes.map((change) => (_jsxs("li", { children: [_jsx("strong", { children: change.label }), _jsxs("span", { children: [change.from, " \u2192 ", change.to] })] }, change.label))) })), request.note && (_jsxs("p", { className: "teacher-request-note", children: [_jsx("strong", { children: "\u041A\u043E\u043C\u0435\u043D\u0442\u0430\u0440 \u0432\u0438\u043A\u043B\u0430\u0434\u0430\u0447\u0430:" }), " ", request.note] })), request.status !== "pending" && (_jsxs("div", { className: "teacher-request-resolution", children: [_jsxs("p", { children: ["\u041E\u043D\u043E\u0432\u043B\u0435\u043D\u043E: ", formatDateTime(request.resolvedAt), request.resolvedBy ? ` — ${request.resolvedBy}` : ""] }), request.resolutionNote && (_jsxs("p", { children: [_jsx("strong", { children: "\u041A\u043E\u043C\u0435\u043D\u0442\u0430\u0440 \u0434\u0435\u043A\u0430\u043D\u0430\u0442\u0443:" }), " ", request.resolutionNote] }))] })), request.status === "pending" && originalSubgroup && (_jsxs("p", { className: "teacher-request-hint", children: ["\u041F\u043E\u0442\u043E\u0447\u043D\u0430 \u0430\u0443\u0434\u0438\u0442\u043E\u0440\u0456\u044F: ", originalSubgroup.classroom] }))] })] }, request.id));
                                }) }))] })] }), requestModalOpen && requestLesson && (_jsx("div", { className: "modal-overlay", role: "dialog", "aria-modal": "true", children: _jsxs("div", { className: "modal", children: [_jsx("h2", { children: "\u0417\u0430\u043F\u0440\u043E\u043F\u043E\u043D\u0443\u0432\u0430\u0442\u0438 \u0437\u043C\u0456\u043D\u0443" }), _jsxs("p", { className: "modal-subtitle", children: [requestLesson.subject, " \u2014 ", requestLesson.groupId, requestLesson.subgroupName ? ` (${requestLesson.subgroupName})` : ""] }), _jsxs("form", { className: "modal-form", onSubmit: handleSubmitRequest, children: [_jsxs("label", { children: ["\u0410\u0443\u0434\u0438\u0442\u043E\u0440\u0456\u044F", _jsx("input", { type: "text", value: requestForm.classroom, onChange: (event) => handleRequestChange("classroom", event.target.value) })] }), _jsxs("label", { children: ["\u0414\u0435\u043D\u044C", _jsx("select", { value: requestForm.dayOfWeek, onChange: (event) => handleRequestChange("dayOfWeek", Number(event.target.value)), children: DAY_OPTIONS.map((day) => (_jsx("option", { value: day.value, children: day.label }, day.value))) })] }), _jsxs("label", { children: ["\u041F\u0430\u0440\u0430", _jsx("select", { value: requestForm.timeSlot, onChange: (event) => handleRequestChange("timeSlot", event.target.value), children: TIME_SLOTS.map((slot) => (_jsx("option", { value: slot, children: slot }, slot))) })] }), _jsxs("label", { children: ["\u0422\u0438\u0436\u0434\u0435\u043D\u044C", _jsx("select", { value: requestForm.weekType, onChange: (event) => handleRequestChange("weekType", event.target.value), children: WEEK_VARIANTS.map((variant) => (_jsx("option", { value: variant, children: WEEK_VARIANT_LABEL[variant] }, variant))) })] }), _jsxs("label", { children: ["\u0422\u0438\u043F \u0437\u0430\u043D\u044F\u0442\u0442\u044F", _jsx("select", { value: requestForm.lessonType, onChange: (event) => handleRequestChange("lessonType", event.target.value), children: LESSON_TYPES.map((type) => (_jsx("option", { value: type, children: LESSON_TYPE_LABEL[type] }, type))) })] }), _jsxs("label", { children: ["\u041A\u043E\u043C\u0435\u043D\u0442\u0430\u0440 \u0434\u043B\u044F \u0434\u0435\u043A\u0430\u043D\u0430\u0442\u0443", _jsx("textarea", { value: requestForm.note, onChange: (event) => handleRequestChange("note", event.target.value), rows: 3, placeholder: "\u041E\u043F\u0438\u0448\u0456\u0442\u044C \u043F\u0440\u0438\u0447\u0438\u043D\u0443 \u0437\u043C\u0456\u043D" })] }), requestIsRemoval && (_jsx("p", { className: "form-hint", children: "\u0426\u0435\u0439 \u0437\u0430\u043F\u0438\u0442 \u043F\u0440\u0438\u0437\u043D\u0430\u0447\u0435\u043D\u043E \u0434\u043B\u044F \u0437\u043D\u044F\u0442\u0442\u044F \u043F\u0430\u0440\u0438." })), requestError && _jsx("p", { className: "error-message", children: requestError }), _jsxs("div", { className: "modal-actions", children: [_jsx("button", { type: "submit", className: requestIsRemoval ? "btn btn--danger" : "btn btn--primary", disabled: requestSubmitting, children: requestSubmitting ? "Надсилання..." : requestIsRemoval ? "Надіслати запит на зняття" : "Надіслати запит" }), _jsx("button", { type: "button", className: "btn btn--ghost", onClick: closeRequestModal, children: "\u0421\u043A\u0430\u0441\u0443\u0432\u0430\u0442\u0438" })] })] })] }) }))] }));
};
export default TeacherSchedulePage;
