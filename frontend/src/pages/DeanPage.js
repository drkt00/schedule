import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { approveScheduleChangeRequest, fetchChangeRequests, rejectScheduleChangeRequest } from "../api/schedule";
import { LESSON_TYPE_LABEL, WEEK_VARIANT_LABEL } from "../types";
import { useAuthStore } from "../store/authStore";
import { parseApiError } from "../utils/apiErrors";
import { describeScheduleConflict } from "../utils/conflicts";
const DAY_LABELS = [
    "Понеділок",
    "Вівторок",
    "Середа",
    "Четвер",
    "П’ятниця",
    "Субота",
    "Неділя"
];
const STATUS_FILTERS = [
    { value: "all", label: "Усі" },
    { value: "pending", label: "Очікують" },
    { value: "approved", label: "Схвалені" },
    { value: "rejected", label: "Відхилені" }
];
const STATUS_LABEL = {
    pending: "Очікує",
    approved: "Схвалено",
    rejected: "Відхилено"
};
const DeanPage = () => {
    const navigate = useNavigate();
    const { user, clearAuth } = useAuthStore();
    const [changeRequests, setChangeRequests] = useState([]);
    const [statusFilter, setStatusFilter] = useState("pending");
    const [search, setSearch] = useState("");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [busy, setBusy] = useState(false);
    const [actionNote, setActionNote] = useState("");
    const [actionError, setActionError] = useState(null);
    const [actionConflicts, setActionConflicts] = useState(null);
    const [actionModal, setActionModal] = useState(null);
    const [toast, setToast] = useState(null);
    useEffect(() => {
        void loadChangeRequests(statusFilter);
    }, [statusFilter]);
    useEffect(() => {
        if (!toast) {
            return;
        }
        const timeout = window.setTimeout(() => setToast(null), 4000);
        return () => window.clearTimeout(timeout);
    }, [toast]);
    const loadChangeRequests = async (targetStatus) => {
        setLoading(true);
        setError(null);
        try {
            const data = await fetchChangeRequests(targetStatus === "all" ? undefined : targetStatus);
            setChangeRequests(data);
        }
        catch (err) {
            const { message } = parseApiError(err, "Не вдалося завантажити запити");
            setError(message);
        }
        finally {
            setLoading(false);
        }
    };
    const filteredRequests = useMemo(() => {
        const normalized = search.trim().toLowerCase();
        if (!normalized) {
            return changeRequests;
        }
        return changeRequests.filter((request) => {
            const changeItems = buildChangeItems(request);
            const haystack = [
                request.originalEntry.subject,
                request.originalEntry.groupId,
                request.teacherName ?? request.teacherId,
                request.subgroupName ?? "",
                request.note ?? "",
                request.resolutionNote ?? "",
                STATUS_LABEL[request.status],
                DAY_LABELS[request.originalEntry.dayOfWeek] ?? "",
                request.originalEntry.timeSlot,
                WEEK_VARIANT_LABEL[request.originalEntry.weekType] ?? request.originalEntry.weekType,
                changeItems.map((item) => `${item.label} ${item.from} ${item.to}`).join(" ")
            ]
                .join(" ")
                .toLowerCase();
            return haystack.includes(normalized);
        });
    }, [changeRequests, search]);
    const openActionModal = (request, mode) => {
        setActionModal({ request, mode });
        setActionNote("");
        setActionError(null);
        setActionConflicts(null);
    };
    const closeActionModal = () => {
        setActionModal(null);
        setActionNote("");
        setActionError(null);
        setActionConflicts(null);
    };
    const handleSubmitAction = async (event) => {
        event.preventDefault();
        if (!actionModal) {
            return;
        }
        setBusy(true);
        setActionError(null);
        try {
            const payload = actionNote.trim() ? { resolutionNote: actionNote.trim() } : undefined;
            if (actionModal.mode === "approve") {
                await approveScheduleChangeRequest(actionModal.request.id, payload);
                setToast("Запит схвалено");
            }
            else {
                await rejectScheduleChangeRequest(actionModal.request.id, payload);
                setToast("Запит відхилено");
            }
            closeActionModal();
            await loadChangeRequests(statusFilter);
        }
        catch (err) {
            const { message, status, conflicts } = parseApiError(err, "Не вдалося оновити запит");
            if (status === 409 && conflicts) {
                setActionConflicts(conflicts);
            }
            else {
                setActionConflicts(null);
            }
            setActionError(message);
        }
        finally {
            setBusy(false);
        }
    };
    const handleSignOut = () => {
        clearAuth();
        navigate("/", { replace: true });
    };
    return (_jsxs("div", { className: "editor-page", children: [_jsxs("header", { className: "editor-header", children: [_jsxs("div", { children: [_jsx("h1", { children: "\u0417\u0430\u043F\u0438\u0442\u0438 \u043D\u0430 \u0437\u043C\u0456\u043D\u0438" }), user && _jsxs("p", { children: ["\u0412\u0456\u0442\u0430\u0454\u043C\u043E, ", user.username, " (", user.role, ")"] }), toast && _jsx("p", { className: "status-message", children: toast }), error && _jsx("p", { className: "error-message", children: error })] }), _jsxs("div", { className: "editor-header__actions", children: [_jsx("button", { onClick: () => navigate("/editor"), children: "\u0420\u0435\u0434\u0430\u043A\u0442\u043E\u0440 \u0440\u043E\u0437\u043A\u043B\u0430\u0434\u0443" }), _jsx("button", { className: "secondary", onClick: handleSignOut, children: "\u0412\u0438\u0439\u0442\u0438" })] })] }), _jsx("section", { className: "admin-section", children: _jsxs("div", { className: "admin-card admin-card--requests", children: [_jsxs("div", { className: "admin-card__header admin-card__header--stacked", children: [_jsxs("div", { children: [_jsx("h3", { children: "\u041A\u0435\u0440\u0443\u0432\u0430\u043D\u043D\u044F \u0437\u0430\u043F\u0438\u0442\u0430\u043C\u0438" }), _jsx("p", { className: "admin-muted", children: "\u0421\u0445\u0432\u0430\u043B\u044E\u0439\u0442\u0435 \u0430\u0431\u043E \u0432\u0456\u0434\u0445\u0438\u043B\u044F\u0439\u0442\u0435 \u043F\u0440\u043E\u043F\u043E\u0437\u0438\u0446\u0456\u0457 \u0432\u0438\u043A\u043B\u0430\u0434\u0430\u0447\u0456\u0432 \u0437\u043C\u0456\u043D\u0438\u0442\u0438 \u0440\u043E\u0437\u043A\u043B\u0430\u0434" })] }), _jsxs("div", { className: "admin-request-controls", children: [_jsx("div", { className: "admin-request-filters", role: "group", "aria-label": "\u0424\u0456\u043B\u044C\u0442\u0440 \u0441\u0442\u0430\u0442\u0443\u0441\u0443", children: STATUS_FILTERS.map((option) => (_jsx("button", { type: "button", className: option.value === statusFilter ? "active" : "", onClick: () => setStatusFilter(option.value), disabled: loading && option.value === statusFilter, children: option.label }, option.value))) }), _jsx("button", { type: "button", onClick: () => void loadChangeRequests(statusFilter), disabled: loading, children: "\u041E\u043D\u043E\u0432\u0438\u0442\u0438" })] })] }), _jsx("div", { className: "admin-search", role: "search", children: _jsx("input", { type: "search", placeholder: "\u041F\u043E\u0448\u0443\u043A \u0437\u0430 \u0434\u0438\u0441\u0446\u0438\u043F\u043B\u0456\u043D\u043E\u044E, \u0432\u0438\u043A\u043B\u0430\u0434\u0430\u0447\u0435\u043C \u0447\u0438 \u0430\u0443\u0434\u0438\u0442\u043E\u0440\u0456\u0454\u044E", value: search, onChange: (event) => setSearch(event.target.value) }) }), loading && _jsx("p", { children: "\u0417\u0430\u0432\u0430\u043D\u0442\u0430\u0436\u0435\u043D\u043D\u044F \u0437\u0430\u043F\u0438\u0442\u0456\u0432..." }), !loading && filteredRequests.length === 0 && (_jsx("p", { className: "admin-empty", children: search.trim() ? "Не знайдено запитів за критеріями" : "Немає запитів для відображення" })), !loading && filteredRequests.length > 0 && (_jsx("div", { className: "admin-request-list", children: filteredRequests.map((request) => {
                                const changeItems = buildChangeItems(request);
                                const dayLabel = DAY_LABELS[request.originalEntry.dayOfWeek] ??
                                    `День ${request.originalEntry.dayOfWeek + 1}`;
                                const weekLabel = WEEK_VARIANT_LABEL[request.originalEntry.weekType] ??
                                    request.originalEntry.weekType;
                                const originalClassroom = request.originalEntry.classroom;
                                return (_jsxs("article", { className: `admin-request-card status-${request.status}`, children: [_jsxs("header", { className: "admin-request-card__header", children: [_jsxs("div", { children: [_jsxs("h4", { children: [request.originalEntry.subject, " \u2014 ", request.originalEntry.groupId] }), _jsxs("p", { className: "admin-request-card__context", children: [dayLabel, ", ", request.originalEntry.timeSlot, ", ", weekLabel] }), _jsxs("p", { className: "admin-request-card__context", children: ["\u0410\u0443\u0434\u0438\u0442\u043E\u0440\u0456\u044F: ", originalClassroom] }), request.subgroupName ? (_jsxs("p", { className: "admin-request-card__context", children: ["\u041F\u0456\u0434\u0433\u0440\u0443\u043F\u0430: ", request.subgroupName] })) : (_jsx("p", { className: "admin-request-card__context", children: "\u041F\u043E\u0432\u043D\u0430 \u0433\u0440\u0443\u043F\u0430" }))] }), _jsxs("div", { className: "admin-request-card__status", "aria-label": "\u0421\u0442\u0430\u0442\u0443\u0441 \u0437\u0430\u043F\u0438\u0442\u0443", children: [_jsx("span", { className: `status-badge status-${request.status}`, children: STATUS_LABEL[request.status] }), _jsxs("span", { children: ["\u0412\u0438\u043A\u043B\u0430\u0434\u0430\u0447: ", request.teacherName ?? request.teacherId] }), _jsxs("span", { children: ["\u0421\u0442\u0432\u043E\u0440\u0435\u043D\u043E: ", formatDateTime(request.createdAt)] }), request.status !== "pending" && (_jsxs("span", { children: ["\u041E\u043F\u0440\u0430\u0446\u044C\u043E\u0432\u0430\u043D\u043E: ", formatDateTime(request.resolvedAt), request.resolvedBy ? ` — ${request.resolvedBy}` : ""] }))] })] }), _jsxs("div", { className: "admin-request-card__body", children: [changeItems.length > 0 ? (_jsx("ul", { className: "admin-request-changes", children: changeItems.map((item) => (_jsxs("li", { children: [_jsx("strong", { children: item.label }), _jsxs("span", { children: [item.from, " \u2192 ", item.to] })] }, item.label))) })) : (_jsx("p", { className: "admin-muted", children: "\u0417\u0430\u043F\u0438\u0442 \u043D\u0435 \u043C\u0456\u0441\u0442\u0438\u0442\u044C \u0437\u0430\u043F\u0440\u043E\u043F\u043E\u043D\u043E\u0432\u0430\u043D\u0438\u0445 \u0437\u043C\u0456\u043D" })), request.note && (_jsxs("p", { className: "admin-request-note", children: [_jsx("strong", { children: "\u041A\u043E\u043C\u0435\u043D\u0442\u0430\u0440 \u0432\u0438\u043A\u043B\u0430\u0434\u0430\u0447\u0430:" }), " ", request.note] })), request.status !== "pending" && request.resolutionNote && (_jsxs("p", { className: "admin-request-note", children: [_jsx("strong", { children: "\u0420\u0456\u0448\u0435\u043D\u043D\u044F:" }), " ", request.resolutionNote] }))] }), request.status === "pending" && (_jsxs("footer", { className: "admin-request-card__actions", children: [_jsx("button", { type: "button", className: "btn btn--primary", onClick: () => openActionModal(request, "approve"), children: "\u0421\u0445\u0432\u0430\u043B\u0438\u0442\u0438" }), _jsx("button", { type: "button", className: "btn btn--danger", onClick: () => openActionModal(request, "reject"), children: "\u0412\u0456\u0434\u0445\u0438\u043B\u0438\u0442\u0438" })] }))] }, request.id));
                            }) }))] }) }), actionModal && (_jsx("div", { className: "modal-overlay", role: "dialog", "aria-modal": "true", children: _jsxs("div", { className: "modal", children: [_jsx("h2", { children: actionModal.mode === "approve" ? "Схвалити запит" : "Відхилити запит" }), _jsxs("p", { className: "modal-subtitle", children: [actionModal.request.originalEntry.subject, " \u2014 ", actionModal.request.originalEntry.groupId, actionModal.request.subgroupName ? ` (${actionModal.request.subgroupName})` : ""] }), _jsxs("form", { className: "modal-form", onSubmit: handleSubmitAction, children: [_jsxs("label", { children: ["\u041A\u043E\u043C\u0435\u043D\u0442\u0430\u0440 \u0434\u0435\u043A\u0430\u043D\u0430\u0442\u0443", _jsx("textarea", { value: actionNote, onChange: (event) => setActionNote(event.target.value), placeholder: "\u041D\u0435\u043E\u0431\u043E\u0432'\u044F\u0437\u043A\u043E\u0432\u043E", rows: 4 })] }), actionError && _jsx("p", { className: "error-message", children: actionError }), actionConflicts && actionConflicts.length > 0 && (_jsxs("div", { className: "modal-conflicts", role: "alert", children: [_jsx("p", { className: "admin-muted", children: "\u0412\u0438\u044F\u0432\u043B\u0435\u043D\u043E \u043A\u043E\u043D\u0444\u043B\u0456\u043A\u0442\u0438:" }), _jsx("ul", { className: "form-conflict-list", children: actionConflicts.map((conflict, index) => (_jsx("li", { children: describeScheduleConflict(conflict) }, `${conflict.entryId}-${conflict.type}-${conflict.subgroupName ?? "main"}-${index}`))) })] })), _jsxs("div", { className: "modal-actions", children: [_jsx("button", { type: "button", className: "secondary", onClick: closeActionModal, disabled: busy, children: "\u0421\u043A\u0430\u0441\u0443\u0432\u0430\u0442\u0438" }), _jsx("button", { type: "submit", disabled: busy, children: busy ? "Збереження..." : actionModal.mode === "approve" ? "Підтвердити" : "Відхилити" })] })] })] }) }))] }));
};
function buildChangeItems(request) {
    const items = [];
    if (request.changes.classroom) {
        items.push({
            label: "Аудиторія",
            from: request.originalEntry.classroom || "—",
            to: request.changes.classroom
        });
    }
    if (typeof request.changes.dayOfWeek === "number") {
        const fromLabel = DAY_LABELS[request.originalEntry.dayOfWeek] ?? String(request.originalEntry.dayOfWeek + 1);
        const toLabel = DAY_LABELS[request.changes.dayOfWeek] ?? String(request.changes.dayOfWeek + 1);
        items.push({ label: "День", from: fromLabel, to: toLabel });
    }
    if (request.changes.timeSlot) {
        items.push({ label: "Пара", from: request.originalEntry.timeSlot, to: request.changes.timeSlot });
    }
    if (request.changes.weekType) {
        const fromLabel = WEEK_VARIANT_LABEL[request.originalEntry.weekType] ?? request.originalEntry.weekType;
        const toLabel = WEEK_VARIANT_LABEL[request.changes.weekType] ?? request.changes.weekType;
        items.push({ label: "Тиждень", from: fromLabel, to: toLabel });
    }
    if (request.changes.lessonType) {
        const fromLabel = LESSON_TYPE_LABEL[request.originalEntry.lessonType] ?? request.originalEntry.lessonType;
        const toLabel = LESSON_TYPE_LABEL[request.changes.lessonType] ?? request.changes.lessonType;
        items.push({ label: "Тип заняття", from: fromLabel, to: toLabel });
    }
    return items;
}
function formatDateTime(value) {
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
}
export default DeanPage;
