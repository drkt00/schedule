import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { fetchGroups } from "../api/meta";
import { fetchSchedule } from "../api/schedule";
import { updateProfile } from "../api/auth";
import { useAuthStore } from "../store/authStore";
import { LESSON_TYPE_LABEL, ROLE_LABEL, TIME_SLOTS, WEEK_VARIANT_LABEL, WEEK_VARIANTS } from "../types";
const DAY_OPTIONS = [
    { value: 0, label: "Понеділок", short: "Пн" },
    { value: 1, label: "Вівторок", short: "Вт" },
    { value: 2, label: "Середа", short: "Ср" },
    { value: 3, label: "Четвер", short: "Чт" },
    { value: 4, label: "П’ятниця", short: "Пт" }
];
const DEFAULT_DAY = DAY_OPTIONS[0]?.value ?? 0;
const FIRST_WEEK_START = new Date(2025, 8, 8); // 8 вересня 2025, початок 1го варіанту
const getCurrentWeekVariant = (today) => {
    const diffMs = today.getTime() - FIRST_WEEK_START.getTime();
    if (diffMs < 0) {
        return WEEK_VARIANTS[0];
    }
    const diffWeeks = Math.floor(diffMs / (7 * 24 * 60 * 60 * 1000));
    return diffWeeks % 2 === 0 ? WEEK_VARIANTS[0] : WEEK_VARIANTS[1];
};
const getCurrentDayValue = (today) => {
    const weekday = today.getDay();
    // getDay(): 0 неділя ... 6 субота; перетворюємо на 0..4 (пн-пт)
    if (weekday === 0) {
        return DAY_OPTIONS[0]?.value ?? DEFAULT_DAY;
    }
    if (weekday === 6) {
        return DAY_OPTIONS[4]?.value ?? DEFAULT_DAY;
    }
    const option = DAY_OPTIONS.find((day) => day.value === weekday - 1);
    return option ? option.value : DEFAULT_DAY;
};
const sortByTimeSlot = (slot) => {
    const index = TIME_SLOTS.indexOf(slot);
    return index === -1 ? TIME_SLOTS.length : index;
};
const StudentSchedulePage = () => {
    const navigate = useNavigate();
    const user = useAuthStore((state) => state.user);
    const setUser = useAuthStore((state) => state.setUser);
    const clearAuth = useAuthStore((state) => state.clearAuth);
    const [groups, setGroups] = useState([]);
    const [selectedGroup, setSelectedGroup] = useState(user?.groupId ?? "");
    const [schedule, setSchedule] = useState([]);
    const [loadingSchedule, setLoadingSchedule] = useState(false);
    const [loadingGroups, setLoadingGroups] = useState(false);
    const [savingGroup, setSavingGroup] = useState(false);
    const [status, setStatus] = useState(null);
    const [pendingRequestsCount, setPendingRequestsCount] = useState(0);
    const [autoRefreshRequests, setAutoRefreshRequests] = useState(false);
    const [error, setError] = useState(null);
    const [isEditingGroup, setIsEditingGroup] = useState(() => !user?.groupId);
    const [viewMode, setViewMode] = useState("day");
    const [selectedWeekType, setSelectedWeekType] = useState(() => getCurrentWeekVariant(new Date()));
    const [selectedDay, setSelectedDay] = useState(() => getCurrentDayValue(new Date()));
    const [viewInitialized, setViewInitialized] = useState(false);
    useEffect(() => {
        if (!user?.groupId) {
            setIsEditingGroup(true);
        }
        // no student-level stream selection anymore; stream is managed by деканат/editor
    }, [user?.groupId]);
    useEffect(() => {
        let tid;
        const loadCount = async () => {
            try {
                // lazy require to avoid cyclic imports at module load
                const mod = await import("../api/schedule");
                const count = await mod.fetchPendingChangeRequestsCount();
                setPendingRequestsCount(count);
            }
            catch (e) {
                // ignore
            }
        };
        if (autoRefreshRequests) {
            void loadCount();
            tid = window.setInterval(loadCount, 30000);
        }
        return () => {
            if (tid) {
                clearInterval(tid);
            }
        };
    }, [autoRefreshRequests]);
    useEffect(() => {
        const loadGroups = async () => {
            setLoadingGroups(true);
            try {
                const data = await fetchGroups();
                setGroups(data);
            }
            catch (err) {
                const message = err instanceof Error ? err.message : "Не вдалося завантажити перелік груп";
                setError(message);
            }
            finally {
                setLoadingGroups(false);
            }
        };
        void loadGroups();
    }, []);
    useEffect(() => {
        setSelectedGroup(user?.groupId ?? "");
        setViewMode("day");
        setSelectedWeekType(getCurrentWeekVariant(new Date()));
        setSelectedDay(getCurrentDayValue(new Date()));
        setViewInitialized(false);
    }, [user?.groupId]);
    const loadSchedule = async (groupId) => {
        if (!groupId) {
            setSchedule([]);
            return;
        }
        setLoadingSchedule(true);
        setError(null);
        try {
            const data = await fetchSchedule(groupId);
            setSchedule(data);
        }
        catch (err) {
            const message = err instanceof Error ? err.message : "Не вдалося завантажити розклад";
            setError(message);
        }
        finally {
            setLoadingSchedule(false);
        }
    };
    useEffect(() => {
        if (user?.groupId) {
            void loadSchedule(user.groupId);
        }
        else {
            setSchedule([]);
        }
    }, [user?.groupId]);
    useEffect(() => {
        if (viewInitialized) {
            return;
        }
        if (schedule.length === 0) {
            return;
        }
        const today = new Date();
        const currentVariant = getCurrentWeekVariant(today);
        const currentDay = getCurrentDayValue(today);
        const entriesForCurrentVariant = schedule.filter((entry) => entry.weekType === currentVariant);
        if (entriesForCurrentVariant.length > 0) {
            setSelectedWeekType(currentVariant);
            const hasToday = entriesForCurrentVariant.some((entry) => entry.dayOfWeek === currentDay);
            if (hasToday) {
                setSelectedDay(currentDay);
            }
            else {
                const minDay = entriesForCurrentVariant.reduce((min, entry) => (entry.dayOfWeek < min ? entry.dayOfWeek : min), entriesForCurrentVariant[0].dayOfWeek);
                setSelectedDay(minDay);
            }
        }
        else {
            const variantWithEntries = WEEK_VARIANTS.find((variant) => schedule.some((entry) => entry.weekType === variant));
            if (variantWithEntries) {
                setSelectedWeekType(variantWithEntries);
                const days = schedule
                    .filter((entry) => entry.weekType === variantWithEntries)
                    .map((entry) => entry.dayOfWeek);
                if (days.length > 0) {
                    setSelectedDay(Math.min(...days));
                }
            }
        }
        setViewInitialized(true);
    }, [schedule, viewInitialized]);
    useEffect(() => {
        if (schedule.length === 0) {
            return;
        }
        const entriesForWeek = schedule.filter((entry) => entry.weekType === selectedWeekType);
        if (entriesForWeek.length === 0) {
            return;
        }
        const hasDay = entriesForWeek.some((entry) => entry.dayOfWeek === selectedDay);
        if (!hasDay) {
            const minDay = entriesForWeek.reduce((min, entry) => (entry.dayOfWeek < min ? entry.dayOfWeek : min), entriesForWeek[0].dayOfWeek);
            setSelectedDay(minDay);
        }
    }, [schedule, selectedWeekType, selectedDay]);
    const weekEntries = useMemo(() => {
        return schedule.filter((entry) => entry.weekType === selectedWeekType);
    }, [schedule, selectedWeekType]);
    const weeklyMatrix = useMemo(() => {
        const matrix = new Map();
        weekEntries.forEach((entry) => {
            const key = `${entry.dayOfWeek}-${entry.timeSlot}`;
            const existing = matrix.get(key);
            if (existing) {
                existing.push(entry);
            }
            else {
                matrix.set(key, [entry]);
            }
        });
        matrix.forEach((entries) => {
            entries.sort((a, b) => {
                const timeDiff = sortByTimeSlot(a.timeSlot) - sortByTimeSlot(b.timeSlot);
                if (timeDiff !== 0) {
                    return timeDiff;
                }
                return a.subject.localeCompare(b.subject);
            });
        });
        return matrix;
    }, [weekEntries]);
    const dailyEntries = useMemo(() => {
        return weekEntries
            .filter((entry) => entry.dayOfWeek === selectedDay)
            .sort((a, b) => {
            const timeDiff = sortByTimeSlot(a.timeSlot) - sortByTimeSlot(b.timeSlot);
            if (timeDiff !== 0) {
                return timeDiff;
            }
            return a.subject.localeCompare(b.subject);
        });
    }, [weekEntries, selectedDay]);
    const availableGroups = useMemo(() => {
        if (!groups || groups.length === 0) {
            return [];
        }
        return [...groups].sort((a, b) => a.displayName.localeCompare(b.displayName));
    }, [groups]);
    const handleSaveGroup = async (event) => {
        event.preventDefault();
        if (!selectedGroup.trim()) {
            setError("Оберіть групу перед збереженням");
            return;
        }
        setSavingGroup(true);
        setError(null);
        setStatus(null);
        try {
            const updatedUser = await updateProfile({ groupId: selectedGroup.trim() });
            setUser(updatedUser);
            setStatus("Групу успішно оновлено");
            setIsEditingGroup(false);
            void loadSchedule(updatedUser.groupId);
        }
        catch (err) {
            const message = err instanceof Error ? err.message : "Не вдалося оновити профіль";
            setError(message);
        }
        finally {
            setSavingGroup(false);
        }
    };
    const handleRefresh = async () => {
        if (!user?.groupId) {
            return;
        }
        await loadSchedule(user.groupId);
    };
    const handleSignOut = () => {
        clearAuth();
        navigate("/", { replace: true });
    };
    const renderSubgroups = (subgroups) => {
        if (!subgroups || subgroups.length === 0) {
            return null;
        }
        return (_jsx("div", { className: "student-lesson-subgroups", children: subgroups.map((subgroup, index) => (_jsxs("div", { className: "student-lesson-subgroup", children: [_jsx("div", { className: "student-lesson-subgroup__name", children: subgroup.name ?? `Підгр. ${index + 1}` }), _jsxs("div", { className: "student-lesson-subgroup__details", children: [_jsx("span", { children: subgroup.subject }), _jsx("span", { children: LESSON_TYPE_LABEL[subgroup.lessonType] }), _jsx("span", { children: subgroup.teacherName ?? subgroup.teacherId }), _jsx("span", { children: subgroup.classroom })] })] }, subgroup.name ?? `${subgroup.subject}-${index}`))) }));
    };
    const hasGroup = Boolean(user?.groupId);
    const selectedDayOption = DAY_OPTIONS.find((day) => day.value === selectedDay);
    const selectedDayLabel = selectedDayOption?.label ?? `День ${selectedDay + 1}`;
    const selectedDayShort = selectedDayOption?.short ?? `${selectedDay + 1}`;
    const weekHasEntries = weekEntries.length > 0;
    return (_jsxs("div", { className: "student-page", children: [_jsxs("header", { className: "student-header", children: [_jsxs("div", { children: [_jsx("h1", { children: "\u041C\u0456\u0439 \u0440\u043E\u0437\u043A\u043B\u0430\u0434" }), user && (_jsxs("p", { className: "student-header__subtitle", children: [user.fullName ? `${user.fullName} (${ROLE_LABEL[user.role]})` : `${user.username} (${ROLE_LABEL[user.role]})`, user.role !== "student" && (_jsxs("span", { className: "request-badge", title: "\u041A\u0456\u043B\u044C\u043A\u0456\u0441\u0442\u044C \u043E\u0447\u0456\u043A\u0443\u0432\u0430\u043D\u0438\u0445 \u0437\u0430\u043F\u0438\u0442\u0456\u0432", children: [" ", pendingRequestsCount, " "] }))] })), status && _jsx("p", { className: "status-message", children: status }), error && _jsx("p", { className: "error-message", children: error })] }), _jsxs("div", { className: "student-header__actions", children: [hasGroup && (_jsx("button", { type: "button", className: "btn btn--secondary", onClick: handleRefresh, disabled: loadingSchedule, children: "\u041E\u043D\u043E\u0432\u0438\u0442\u0438 \u0440\u043E\u0437\u043A\u043B\u0430\u0434" })), user && user.role !== "student" && (_jsxs("div", { style: { display: "flex", alignItems: "center", gap: 8 }, children: [_jsx("button", { type: "button", onClick: async () => {
                                            try {
                                                const mod = await import("../api/schedule");
                                                const count = await mod.fetchPendingChangeRequestsCount();
                                                setPendingRequestsCount(count);
                                            }
                                            catch (e) {
                                                // ignore
                                            }
                                        }, children: "\u041E\u043D\u043E\u0432\u0438\u0442\u0438 \u0437\u0430\u043F\u0438\u0442\u0438" }), _jsxs("label", { style: { display: "flex", alignItems: "center", gap: 6 }, children: [_jsx("input", { type: "checkbox", checked: autoRefreshRequests, onChange: (e) => setAutoRefreshRequests(e.target.checked) }), _jsx("span", { className: "small", children: "\u0410\u0432\u0442\u043E" })] })] }))] })] }), _jsx("section", { className: "student-section", children: _jsxs("div", { className: "student-card", children: [_jsx("h2", { children: "\u0412\u0438\u0431\u0456\u0440 \u043D\u0430\u0432\u0447\u0430\u043B\u044C\u043D\u043E\u0457 \u0433\u0440\u0443\u043F\u0438" }), isEditingGroup ? (_jsxs("form", { className: "student-group-form", onSubmit: handleSaveGroup, children: [_jsxs("label", { children: ["\u0413\u0440\u0443\u043F\u0430", _jsxs("select", { value: selectedGroup, onChange: (event) => setSelectedGroup(event.target.value), disabled: loadingGroups || savingGroup, required: true, children: [_jsx("option", { value: "", disabled: true, children: loadingGroups ? "Завантаження..." : "Оберіть групу" }), availableGroups.map((group) => (_jsx("option", { value: group.code, children: group.displayName }, group.code)))] })] }), _jsxs("div", { className: "student-group-actions", children: [_jsx("button", { type: "submit", className: "btn btn--primary", disabled: savingGroup, children: savingGroup ? "Зберігаємо…" : "Зберегти" }), hasGroup && (_jsx("button", { type: "button", className: "btn btn--ghost", onClick: () => {
                                                setSelectedGroup(user?.groupId ?? "");
                                                setIsEditingGroup(false);
                                            }, disabled: savingGroup, children: "\u0421\u043A\u0430\u0441\u0443\u0432\u0430\u0442\u0438" }))] })] })) : (_jsx("div", { className: "student-group-summary", children: _jsxs("p", { children: ["\u041F\u043E\u0442\u043E\u0447\u043D\u0430 \u0433\u0440\u0443\u043F\u0430: ", _jsx("strong", { children: user?.groupId ?? "не обрано" })] }) }))] }) }), _jsx("section", { className: "student-section", children: _jsxs("div", { className: "student-card", children: [_jsx("h2", { children: "\u0420\u043E\u0437\u043A\u043B\u0430\u0434 \u0437\u0430\u043D\u044F\u0442\u044C" }), _jsx("p", { className: "student-muted", children: "\u041E\u0431\u0435\u0440\u0456\u0442\u044C \u0430\u0431\u043E \u0437\u043C\u0456\u043D\u0456\u0442\u044C \u0441\u0432\u043E\u044E \u0430\u043A\u0430\u0434\u0435\u043C\u0456\u0447\u043D\u0443 \u0433\u0440\u0443\u043F\u0443, \u0449\u043E\u0431 \u043F\u0435\u0440\u0435\u0433\u043B\u044F\u043D\u0443\u0442\u0438 \u0430\u043A\u0442\u0443\u0430\u043B\u044C\u043D\u0438\u0439 \u0440\u043E\u0437\u043A\u043B\u0430\u0434. \u0412\u0438 \u043C\u043E\u0436\u0435\u0442\u0435 \u0437\u043C\u0456\u043D\u0438\u0442\u0438 \u0432\u0438\u0431\u0456\u0440 \u0443 \u0440\u0430\u0437\u0456 \u043F\u043E\u043C\u0438\u043B\u043A\u0438." }), hasGroup && loadingSchedule && _jsx("p", { children: "\u0417\u0430\u0432\u0430\u043D\u0442\u0430\u0436\u0435\u043D\u043D\u044F \u0440\u043E\u0437\u043A\u043B\u0430\u0434\u0443\u2026" }), hasGroup && !loadingSchedule && schedule.length === 0 && (_jsx("p", { className: "student-muted", children: "\u0414\u043B\u044F \u0446\u0456\u0454\u0457 \u0433\u0440\u0443\u043F\u0438 \u0449\u0435 \u043D\u0435 \u0434\u043E\u0434\u0430\u043D\u043E \u0437\u0430\u043D\u044F\u0442\u044C." })), hasGroup && !loadingSchedule && schedule.length > 0 && (_jsxs(_Fragment, { children: [_jsxs("section", { className: "student-controls", children: [_jsxs("div", { className: "student-controls__group", children: [_jsx("span", { children: "\u041F\u0435\u0440\u0435\u0433\u043B\u044F\u0434" }), _jsxs("div", { className: "student-view-toggle", children: [_jsx("button", { type: "button", className: viewMode === "day" ? "active" : "", onClick: () => setViewMode("day"), children: "\u0414\u0435\u043D\u044C" }), _jsx("button", { type: "button", className: viewMode === "week" ? "active" : "", onClick: () => setViewMode("week"), children: "\u0422\u0438\u0436\u0434\u0435\u043D\u044C" })] })] }), _jsxs("div", { className: "student-controls__group", children: [_jsxs("label", { children: ["\u0422\u0438\u0436\u0434\u0435\u043D\u044C", _jsx("select", { value: selectedWeekType, onChange: (event) => setSelectedWeekType(event.target.value), children: WEEK_VARIANTS.map((variant) => (_jsx("option", { value: variant, children: WEEK_VARIANT_LABEL[variant] }, variant))) })] }), _jsxs("div", { className: "student-schedule-footer", style: { marginTop: 24, display: "flex", flexDirection: "column", gap: 16 }, children: [!isEditingGroup && (_jsx("button", { type: "button", className: "btn btn--ghost", onClick: () => {
                                                                setSelectedGroup(user?.groupId ?? "");
                                                                setIsEditingGroup(true);
                                                            }, children: "\u0417\u043C\u0456\u043D\u0438\u0442\u0438 \u0433\u0440\u0443\u043F\u0443" })), _jsx("button", { type: "button", className: "btn btn--ghost", onClick: handleSignOut, children: "\u0412\u0438\u0439\u0442\u0438" })] })] }), _jsx("div", { className: "student-controls__group" }), viewMode === "day" && (_jsxs("div", { className: "student-controls__group", children: [_jsx("span", { children: "\u0414\u0435\u043D\u044C" }), _jsx("div", { className: "student-day-toggle", children: DAY_OPTIONS.map((day) => (_jsx("button", { type: "button", className: day.value === selectedDay ? "active" : "", onClick: () => setSelectedDay(day.value), children: day.short }, day.value))) })] }))] }), _jsx("section", { className: "student-schedule", children: viewMode === "day" ? (_jsxs("div", { className: "student-day-view", children: [_jsxs("header", { className: "student-day-view__header", children: [_jsxs("h3", { children: [selectedDayLabel, " \u2014 ", WEEK_VARIANT_LABEL[selectedWeekType]] }), _jsx("span", { children: selectedDayShort })] }), dailyEntries.length === 0 ? (_jsx("p", { className: "student-empty", children: "\u0423 \u0446\u0435\u0439 \u0434\u0435\u043D\u044C \u043D\u0435\u043C\u0430\u0454 \u0437\u0430\u043D\u044F\u0442\u044C." })) : (_jsx("div", { className: "student-day-view__list", children: dailyEntries.map((entry) => {
                                                    const key = entry.id ??
                                                        `${entry.groupId}-${entry.subject}-${entry.timeSlot}-${entry.dayOfWeek}`;
                                                    const hasSubgroups = Boolean(entry.subgroups && entry.subgroups.length > 0);
                                                    return (_jsxs("article", { className: "student-lesson", children: [_jsxs("header", { className: "student-lesson__header", children: [_jsx("div", { className: "student-lesson__time", children: entry.timeSlot }), _jsx("div", { className: "student-lesson__title", children: entry.subject })] }), hasSubgroups ? (renderSubgroups(entry.subgroups)) : (_jsxs("div", { className: "student-lesson__details", children: [_jsx("span", { children: entry.teacherName ?? entry.teacherId }), _jsx("span", { children: entry.classroom }), _jsx("span", { children: LESSON_TYPE_LABEL[entry.lessonType] })] }))] }, key));
                                                }) }))] })) : (_jsx("div", { className: "student-week-view", children: !weekHasEntries ? (_jsx("p", { className: "student-empty", children: "\u0414\u043B\u044F \u0446\u044C\u043E\u0433\u043E \u0442\u0438\u0436\u043D\u044F \u043D\u0435\u043C\u0430\u0454 \u0437\u0430\u043D\u044F\u0442\u044C." })) : (_jsxs("table", { children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "\u041F\u0430\u0440\u0430" }), DAY_OPTIONS.map((day) => (_jsx("th", { children: day.short }, day.value)))] }) }), _jsx("tbody", { children: TIME_SLOTS.map((slot, index) => (_jsxs("tr", { children: [_jsxs("td", { className: "student-week-view__time", children: [_jsxs("span", { children: [index + 1, " \u043F\u0430\u0440\u0430"] }), _jsx("span", { children: slot })] }), DAY_OPTIONS.map((day) => {
                                                                const key = `${day.value}-${slot}`;
                                                                const cellEntries = weeklyMatrix.get(key) ?? [];
                                                                return (_jsx("td", { children: cellEntries.length === 0 ? (_jsx("span", { className: "student-week-view__empty", children: "\u2014" })) : (cellEntries.map((entry, entryIndex) => {
                                                                        const cellKey = entry.id ??
                                                                            `${entry.groupId}-${entry.subject}-${entry.timeSlot}-${entryIndex}`;
                                                                        const hasSubgroups = Boolean(entry.subgroups && entry.subgroups.length > 0);
                                                                        return (_jsx("div", { className: "student-week-view__lesson", children: hasSubgroups ? (renderSubgroups(entry.subgroups)) : (_jsxs(_Fragment, { children: [_jsx("strong", { children: entry.subject }), _jsx("span", { children: entry.teacherName ?? entry.teacherId }), _jsx("span", { children: LESSON_TYPE_LABEL[entry.lessonType] }), _jsxs("span", { children: ["\u0410\u0443\u0434. ", entry.classroom] })] })) }, cellKey));
                                                                    })) }, key));
                                                            })] }, slot))) })] })) })) })] }))] }) })] }));
};
export default StudentSchedulePage;
