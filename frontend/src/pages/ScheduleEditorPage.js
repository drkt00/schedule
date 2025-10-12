import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useState } from "react";
import { DndProvider } from "react-dnd";
import { HTML5Backend } from "react-dnd-html5-backend";
import { useNavigate } from "react-router-dom";
import { createScheduleEntry, deleteScheduleEntry, fetchSchedule, updateScheduleEntry } from "../api/schedule";
import { useAuthStore, isAdmin, isDean } from "../store/authStore";
import { TIME_SLOTS, WEEK_VARIANT_LABEL, WEEK_VARIANTS } from "../types";
import ScheduleBoard from "../components/ScheduleBoard";
import ScheduleForm from "../components/ScheduleForm";
import { parseApiError } from "../utils/apiErrors";
import { describeScheduleConflict } from "../utils/conflicts";
import { fetchGroups } from "../api/meta";
import AppLogo from "../components/AppLogo";
const ScheduleEditorPage = () => {
    const { user, clearAuth } = useAuthStore();
    const hasAdminAccess = isAdmin(user?.role);
    const hasDeanAccess = isDean(user?.role);
    const navigate = useNavigate();
    const [entries, setEntries] = useState([]);
    const [allGroups, setAllGroups] = useState([]);
    const [selectedEntry, setSelectedEntry] = useState(null);
    const [isFormOpen, setIsFormOpen] = useState(false);
    const [groupIdFilter, setGroupIdFilter] = useState(user?.groupId ?? "");
    const [selectedWeekType, setSelectedWeekType] = useState("all");
    const [status, setStatus] = useState(null);
    const [error, setError] = useState(null);
    const [formError, setFormError] = useState(null);
    const [loading, setLoading] = useState(false);
    const [conflicts, setConflicts] = useState(null);
    const loadData = async (groupId) => {
        setLoading(true);
        setError(null);
        setConflicts(null);
        try {
            const data = await fetchSchedule(groupId);
            setEntries(data);
            setStatus(data.length === 0 ? "Розклад порожній. Додайте перший запис." : null);
        }
        catch (err) {
            const { message } = parseApiError(err, "Не вдалося завантажити розклад");
            setError(message);
        }
        finally {
            setLoading(false);
        }
    };
    useEffect(() => {
        void loadData(groupIdFilter || undefined);
        // fetch all groups proactively so editor can show them in filters and form without opening
        void (async () => {
            try {
                const groups = await fetchGroups();
                setAllGroups(groups);
            }
            catch (e) {
                // ignore
            }
        })();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    // If opened with ?scheduleId=..., open the form for editing after data loads
    useEffect(() => {
        const params = new URLSearchParams(location.search);
        const scheduleIdParam = params.get("scheduleId");
        if (!scheduleIdParam)
            return;
        const id = Number(scheduleIdParam);
        if (Number.isNaN(id))
            return;
        const entry = entries.find((e) => e.id === id);
        if (entry) {
            setSelectedEntry(entry);
            setFormError(null);
            setConflicts(null);
            setIsFormOpen(true);
        }
        // remove param from URL so repeated navigation doesn't reopen
        params.delete("scheduleId");
        window.history.replaceState({}, "", `${location.pathname}${params.toString() ? "?" + params.toString() : ""}`);
    }, [entries]);
    const timeSlots = useMemo(() => {
        const unique = new Set(TIME_SLOTS);
        entries.forEach((entry) => unique.add(entry.timeSlot));
        return TIME_SLOTS.filter((slot) => unique.has(slot));
    }, [entries]);
    const entriesByVariant = useMemo(() => {
        return WEEK_VARIANTS.reduce((acc, variant) => {
            acc[variant] = entries.filter((entry) => entry.weekType === variant);
            return acc;
        }, {});
    }, [entries]);
    const variantsToRender = useMemo(() => {
        return selectedWeekType === "all" ? WEEK_VARIANTS : [selectedWeekType];
    }, [selectedWeekType]);
    const handleOpenCreate = () => {
        setSelectedEntry(null);
        setFormError(null);
        setConflicts(null);
        setIsFormOpen(true);
    };
    const handleEdit = (entry) => {
        setSelectedEntry(entry);
        setFormError(null);
        setConflicts(null);
        setIsFormOpen(true);
    };
    const handleCloseForm = () => {
        setIsFormOpen(false);
        setSelectedEntry(null);
        setFormError(null);
        setConflicts(null);
    };
    const handleDelete = async (id) => {
        try {
            await deleteScheduleEntry(id);
            setEntries((prev) => prev.filter((item) => item.id !== id));
            setConflicts(null);
        }
        catch (err) {
            const { message } = parseApiError(err, "Не вдалося видалити запис");
            setError(message);
        }
    };
    const handleMove = async (id, dayOfWeek, timeSlot, weekType) => {
        try {
            const entry = entries.find((item) => item.id === id);
            if (!entry)
                return;
            const { id: _id, ...rest } = entry;
            const payload = {
                ...rest,
                dayOfWeek,
                timeSlot,
                weekType
            };
            await updateScheduleEntry(id, payload);
            setEntries((prev) => prev.map((item) => (item.id === id ? { ...item, dayOfWeek, timeSlot, weekType } : item)));
            setConflicts(null);
            setError(null);
        }
        catch (err) {
            const { message, status, conflicts: conflictList } = parseApiError(err, "Не вдалося перемістити запис");
            if (status === 409 && conflictList) {
                setConflicts(conflictList);
            }
            else {
                setConflicts(null);
            }
            setError(message);
        }
    };
    const handleSubmit = async (payload, id, mode) => {
        try {
            if (id) {
                const updated = await updateScheduleEntry(id, payload, mode);
                if (mode === "following") {
                    await loadData(groupIdFilter || undefined);
                }
                else {
                    setEntries((prev) => prev.map((item) => (item.id === id ? updated : item)));
                }
            }
            else {
                const created = await createScheduleEntry(payload, mode);
                if (mode === "following") {
                    await loadData(groupIdFilter || undefined);
                }
                else {
                    setEntries((prev) => [...prev, created]);
                }
            }
            setError(null);
            setFormError(null);
            setConflicts(null);
            handleCloseForm();
        }
        catch (err) {
            const { message, status, conflicts: conflictList } = parseApiError(err, "Не вдалося зберегти запис");
            if (status === 409 && conflictList) {
                setConflicts(conflictList);
            }
            else {
                setConflicts(null);
            }
            setFormError(message);
        }
    };
    return (_jsxs("div", { className: "editor-page", children: [_jsxs("header", { className: "editor-header", children: [_jsxs("div", { className: "editor-header__brand", children: [_jsx(AppLogo, { size: 56, withTitle: false }), _jsxs("div", { className: "editor-header__meta", children: [_jsx("h1", { children: "\u0420\u0435\u0434\u0430\u043A\u0442\u043E\u0440 \u0440\u043E\u0437\u043A\u043B\u0430\u0434\u0443" }), user && _jsxs("p", { children: ["\u0412\u0456\u0442\u0430\u0454\u043C\u043E, ", user.username, " (", user.role, ")"] })] })] }), _jsxs("div", { className: "editor-header__actions", children: [hasAdminAccess && (_jsx("button", { className: "btn btn--secondary", onClick: () => navigate("/admin"), children: "\u0410\u0434\u043C\u0456\u043D \u043F\u0430\u043D\u0435\u043B\u044C" })), hasDeanAccess && (_jsx("button", { className: "btn btn--secondary", onClick: () => navigate("/dean"), children: "\u0417\u0430\u043F\u0438\u0442\u0438 \u0432\u0438\u043A\u043B\u0430\u0434\u0430\u0447\u0456\u0432" })), _jsx("button", { className: "btn btn--ghost", onClick: () => {
                                    clearAuth();
                                    navigate("/");
                                }, children: "\u0412\u0438\u0439\u0442\u0438" })] })] }), _jsxs("section", { className: "editor-controls", children: [_jsxs("div", { className: "control-group", children: [_jsxs("label", { children: ["\u0413\u0440\u0443\u043F\u0430", _jsx("input", { type: "text", value: groupIdFilter, onChange: (event) => setGroupIdFilter(event.target.value), placeholder: "\u041D\u0430\u043F\u0440\u0438\u043A\u043B\u0430\u0434, \u041A\u041D-21" })] }), _jsx("button", { className: "btn btn--secondary", onClick: () => void loadData(groupIdFilter || undefined), children: "\u0417\u0430\u0432\u0430\u043D\u0442\u0430\u0436\u0438\u0442\u0438" })] }), _jsxs("div", { className: "control-group", children: [_jsxs("label", { children: ["\u0422\u0438\u043F \u0442\u0438\u0436\u043D\u044F", _jsxs("select", { value: selectedWeekType, onChange: (event) => setSelectedWeekType(event.target.value), children: [_jsx("option", { value: "all", children: "\u0423\u0441\u0435" }), WEEK_VARIANTS.map((variant) => (_jsx("option", { value: variant, children: WEEK_VARIANT_LABEL[variant] }, variant)))] })] }), _jsx("button", { className: "btn btn--primary", onClick: handleOpenCreate, children: "\u0414\u043E\u0434\u0430\u0442\u0438 \u043F\u0430\u0440\u0443" })] })] }), loading && _jsx("p", { children: "\u0417\u0430\u0432\u0430\u043D\u0442\u0430\u0436\u0435\u043D\u043D\u044F..." }), status && !loading && _jsx("p", { children: status }), error && _jsx("p", { className: "error-message", children: error }), conflicts && conflicts.length > 0 && (() => {
                const seen = new Set();
                const unique = conflicts.filter((c) => {
                    const msg = describeScheduleConflict(c);
                    if (seen.has(msg))
                        return false;
                    seen.add(msg);
                    return true;
                });
                return (_jsxs("div", { className: "conflict-summary", role: "alert", children: [_jsx("h2", { children: "\u041A\u043E\u043D\u0444\u043B\u0456\u043A\u0442\u0438 \u0440\u043E\u0437\u043A\u043B\u0430\u0434\u0443" }), _jsx("ul", { children: unique.map((conflict, index) => (_jsx("li", { children: describeScheduleConflict(conflict) }, `${conflict.entryId}-${conflict.type}-${conflict.subgroupName ?? "main"}-${index}`))) })] }));
            })(), _jsx(DndProvider, { backend: HTML5Backend, children: _jsx("div", { className: `schedule-variant-layout variant-count-${variantsToRender.length}`, children: variantsToRender.map((variant) => (_jsxs("section", { className: "variant-column", children: [_jsx(ScheduleBoard, { entries: entriesByVariant[variant] ?? [], timeSlots: timeSlots, weekType: variant, onMove: handleMove, onEdit: handleEdit, onDelete: handleDelete }), entriesByVariant[variant]?.length === 0 && (_jsxs("p", { className: "empty-variant", children: ["\u041D\u0435\u043C\u0430\u0454 \u0437\u0430\u043D\u044F\u0442\u044C \u0434\u043B\u044F ", WEEK_VARIANT_LABEL[variant]] }))] }, variant))) }) }), _jsx(ScheduleForm, { isOpen: isFormOpen, onClose: handleCloseForm, onSubmit: handleSubmit, initialData: selectedEntry ?? undefined, errorMessage: formError, conflicts: conflicts, 
                // provide groups so the form can render group list immediately
                allGroups: allGroups, currentUserRole: user?.role ?? null })] }));
};
export default ScheduleEditorPage;
