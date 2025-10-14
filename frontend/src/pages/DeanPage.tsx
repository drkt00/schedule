import { FormEvent, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  approveScheduleChangeRequest,
  fetchChangeRequests,
  rejectScheduleChangeRequest
} from "../api/schedule";
import {
  LESSON_TYPE_LABEL,
  WEEK_VARIANT_LABEL,
  type ChangeRequestStatus,
  type ScheduleChangeRequest,
  type ScheduleConflict
} from "../types";
import { useAuthStore } from "../store/authStore";
import { parseApiError } from "../utils/apiErrors";
import { describeScheduleConflict } from "../utils/conflicts";
import { logoutSession } from "../api/auth";

const DAY_LABELS = [
  "Понеділок",
  "Вівторок",
  "Середа",
  "Четвер",
  "П’ятниця",
  "Субота",
  "Неділя"
];

const STATUS_FILTERS: Array<{ value: ChangeRequestStatus | "all"; label: string }> = [
  { value: "all", label: "Усі" },
  { value: "pending", label: "Очікують" },
  { value: "approved", label: "Схвалені" },
  { value: "rejected", label: "Відхилені" }
];

const STATUS_LABEL: Record<ChangeRequestStatus, string> = {
  pending: "Очікує",
  approved: "Схвалено",
  rejected: "Відхилено"
};

type ActionMode = "approve" | "reject";

interface ActionModalState {
  mode: ActionMode;
  request: ScheduleChangeRequest;
}

const DeanPage = () => {
  const navigate = useNavigate();
  const { user, clearAuth, sessionToken } = useAuthStore();

  const [changeRequests, setChangeRequests] = useState<ScheduleChangeRequest[]>([]);
  const [statusFilter, setStatusFilter] = useState<ChangeRequestStatus | "all">("pending");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionNote, setActionNote] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionConflicts, setActionConflicts] = useState<ScheduleConflict[] | null>(null);
  const [actionModal, setActionModal] = useState<ActionModalState | null>(null);
  const [toast, setToast] = useState<string | null>(null);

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

  const loadChangeRequests = async (targetStatus: ChangeRequestStatus | "all") => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchChangeRequests(targetStatus === "all" ? undefined : targetStatus);
      setChangeRequests(data);
    } catch (err: unknown) {
      const { message } = parseApiError(err, "Не вдалося завантажити запити");
      setError(message);
    } finally {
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

  const openActionModal = (request: ScheduleChangeRequest, mode: ActionMode) => {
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

  const handleSubmitAction = async (event: FormEvent<HTMLFormElement>) => {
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
      } else {
        await rejectScheduleChangeRequest(actionModal.request.id, payload);
        setToast("Запит відхилено");
      }
      closeActionModal();
      await loadChangeRequests(statusFilter);
    } catch (err: unknown) {
      const { message, status, conflicts } = parseApiError(
        err,
        "Не вдалося оновити запит"
      );
      if (status === 409 && conflicts) {
        setActionConflicts(conflicts);
      } else {
        setActionConflicts(null);
      }
      setActionError(message);
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    if (sessionToken) {
      try {
        await logoutSession(sessionToken);
      } catch (err) {
        // ignore, local logout still proceeds
      }
    }
    clearAuth();
    navigate("/", { replace: true });
  };

  return (
    <div className="editor-page">
      <header className="editor-header">
        <div>
          <h1>Запити на зміни</h1>
          {user && <p>Вітаємо, {user.username} ({user.role})</p>}
          {toast && <p className="status-message">{toast}</p>}
          {error && <p className="error-message">{error}</p>}
        </div>
        <div className="editor-header__actions">
          <button onClick={() => navigate("/editor")}>Редактор розкладу</button>
          <button className="secondary" onClick={() => void handleSignOut()}>
            Вийти
          </button>
        </div>
      </header>

      <section className="admin-section">
        <div className="admin-card admin-card--requests">
          <div className="admin-card__header admin-card__header--stacked">
            <div>
              <h3>Керування запитами</h3>
              <p className="admin-muted">
                Схвалюйте або відхиляйте пропозиції викладачів змінити розклад
              </p>
            </div>
            <div className="admin-request-controls">
              <div className="admin-request-filters" role="group" aria-label="Фільтр статусу">
                {STATUS_FILTERS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={option.value === statusFilter ? "active" : ""}
                    onClick={() => setStatusFilter(option.value)}
                    disabled={loading && option.value === statusFilter}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => void loadChangeRequests(statusFilter)} disabled={loading}>
                Оновити
              </button>
            </div>
          </div>

          <div className="admin-search" role="search">
            <input
              type="search"
              placeholder="Пошук за дисципліною, викладачем чи аудиторією"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>

          {loading && <p>Завантаження запитів...</p>}
          {!loading && filteredRequests.length === 0 && (
            <p className="admin-empty">
              {search.trim() ? "Не знайдено запитів за критеріями" : "Немає запитів для відображення"}
            </p>
          )}

          {!loading && filteredRequests.length > 0 && (
            <div className="admin-request-list">
              {filteredRequests.map((request) => {
                const changeItems = buildChangeItems(request);
                const dayLabel =
                  DAY_LABELS[request.originalEntry.dayOfWeek] ??
                  `День ${request.originalEntry.dayOfWeek + 1}`;
                const weekLabel =
                  WEEK_VARIANT_LABEL[request.originalEntry.weekType] ??
                  request.originalEntry.weekType;
                const originalClassroom = request.originalEntry.classroom;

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
                          Аудиторія: {originalClassroom}
                        </p>
                        {request.subgroupName ? (
                          <p className="admin-request-card__context">Підгрупа: {request.subgroupName}</p>
                        ) : (
                          <p className="admin-request-card__context">Повна група</p>
                        )}
                      </div>
                      <div className="admin-request-card__status" aria-label="Статус запиту">
                        <span className={`status-badge status-${request.status}`}>
                          {STATUS_LABEL[request.status]}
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
                        <p className="admin-muted">Запит не містить запропонованих змін</p>
                      )}
                      {request.note && (
                        <p className="admin-request-note">
                          <strong>Коментар викладача:</strong> {request.note}
                        </p>
                      )}
                      {request.status !== "pending" && request.resolutionNote && (
                        <p className="admin-request-note">
                          <strong>Рішення:</strong> {request.resolutionNote}
                        </p>
                      )}
                    </div>
                    {request.status === "pending" && (
                      <footer className="admin-request-card__actions">
                        <button type="button" className="btn btn--primary" onClick={() => openActionModal(request, "approve")}>
                          Схвалити
                        </button>
                        <button
                          type="button"
                          className="btn btn--danger"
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
      </section>

      {actionModal && (
        <div className="modal-overlay" role="dialog" aria-modal="true">
          <div className="modal">
            <h2>{actionModal.mode === "approve" ? "Схвалити запит" : "Відхилити запит"}</h2>
            <p className="modal-subtitle">
              {actionModal.request.originalEntry.subject} — {actionModal.request.originalEntry.groupId}
              {actionModal.request.subgroupName ? ` (${actionModal.request.subgroupName})` : ""}
            </p>
            <form className="modal-form" onSubmit={handleSubmitAction}>
              <label>
                Коментар деканату
                <textarea
                  value={actionNote}
                  onChange={(event) => setActionNote(event.target.value)}
                  placeholder="Необов'язково"
                  rows={4}
                />
              </label>
              {actionError && <p className="error-message">{actionError}</p>}
              {actionConflicts && actionConflicts.length > 0 && (
                <div className="modal-conflicts" role="alert">
                  <p className="admin-muted">Виявлено конфлікти:</p>
                  <ul className="form-conflict-list">
                    {actionConflicts.map((conflict, index) => (
                      <li
                        key={`${conflict.entryId}-${conflict.type}-${conflict.subgroupName ?? "main"}-${index}`}
                      >
                        {describeScheduleConflict(conflict)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="modal-actions">
                <button
                  type="button"
                  className="secondary"
                  onClick={closeActionModal}
                  disabled={busy}
                >
                  Скасувати
                </button>
                <button type="submit" disabled={busy}>
                  {busy ? "Збереження..." : actionModal.mode === "approve" ? "Підтвердити" : "Відхилити"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

function buildChangeItems(request: ScheduleChangeRequest) {
  const items: Array<{ label: string; from: string; to: string }> = [];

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

function formatDateTime(value: string | null) {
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
