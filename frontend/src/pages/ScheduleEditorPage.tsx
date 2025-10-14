import { useEffect, useMemo, useState } from "react";
import { DndProvider } from "react-dnd";
import { HTML5Backend } from "react-dnd-html5-backend";
import { useNavigate, useLocation } from "react-router-dom";
import {
  createScheduleEntry,
  deleteScheduleEntry,
  fetchSchedule,
  updateScheduleEntry
} from "../api/schedule";
import { useAuthStore, isAdmin, isDean } from "../store/authStore";
import type {
  ScheduleApplyMode,
  ScheduleConflict,
  ScheduleEntry,
  SchedulePayload,
  TimeSlot,
  WeekVariant,
  AcademicGroup
} from "../types";
import { TIME_SLOTS, WEEK_VARIANT_LABEL, WEEK_VARIANTS } from "../types";
import ScheduleBoard from "../components/ScheduleBoard";
import ScheduleForm from "../components/ScheduleForm";
import { parseApiError } from "../utils/apiErrors";
import { describeScheduleConflict } from "../utils/conflicts";
import { fetchGroups } from "../api/meta";
import AppLogo from "../components/AppLogo";
import { logoutSession } from "../api/auth";

const ScheduleEditorPage = () => {
  const { user, clearAuth, sessionToken } = useAuthStore();
  const hasAdminAccess = isAdmin(user?.role);
  const hasDeanAccess = isDean(user?.role);
  const navigate = useNavigate();
  const [entries, setEntries] = useState<ScheduleEntry[]>([]);
  const [allGroups, setAllGroups] = useState<AcademicGroup[]>([]);
  const [selectedEntry, setSelectedEntry] = useState<ScheduleEntry | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [groupIdFilter, setGroupIdFilter] = useState(user?.groupId ?? "");
  const [selectedWeekType, setSelectedWeekType] = useState<"all" | WeekVariant>("all");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [conflicts, setConflicts] = useState<ScheduleConflict[] | null>(null);

  const loadData = async (groupId?: string) => {
    setLoading(true);
    setError(null);
    setConflicts(null);
    try {
      const data = await fetchSchedule(groupId);
      setEntries(data);
      setStatus(data.length === 0 ? "Розклад порожній. Додайте перший запис." : null);
    } catch (err: unknown) {
      const { message } = parseApiError(err, "Не вдалося завантажити розклад");
      setError(message);
    } finally {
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
      } catch (e) {
        // ignore
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // If opened with ?scheduleId=..., open the form for editing after data loads
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const scheduleIdParam = params.get("scheduleId");
    if (!scheduleIdParam) return;
    const id = Number(scheduleIdParam);
    if (Number.isNaN(id)) return;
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
    const unique = new Set<TimeSlot>(TIME_SLOTS);
    entries.forEach((entry) => unique.add(entry.timeSlot));
    return TIME_SLOTS.filter((slot) => unique.has(slot));
  }, [entries]);

  const entriesByVariant = useMemo(() => {
    return WEEK_VARIANTS.reduce<Record<WeekVariant, ScheduleEntry[]>>((acc, variant) => {
      acc[variant] = entries.filter((entry) => entry.weekType === variant);
      return acc;
    }, {} as Record<WeekVariant, ScheduleEntry[]>);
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

  const handleEdit = (entry: ScheduleEntry) => {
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

  const handleDelete = async (id: number) => {
    try {
      await deleteScheduleEntry(id);
      setEntries((prev) => prev.filter((item) => item.id !== id));
      setConflicts(null);
    } catch (err: unknown) {
      const { message } = parseApiError(err, "Не вдалося видалити запис");
      setError(message);
    }
  };

  const handleMove = async (
    id: number,
    dayOfWeek: number,
    timeSlot: TimeSlot,
    weekType: WeekVariant
  ) => {
    try {
      const entry = entries.find((item) => item.id === id);
      if (!entry) return;
      const { id: _id, ...rest } = entry;
      const payload: SchedulePayload = {
        ...rest,
        dayOfWeek,
        timeSlot,
        weekType
      };
      await updateScheduleEntry(id, payload);
      setEntries((prev) =>
        prev.map((item) => (item.id === id ? { ...item, dayOfWeek, timeSlot, weekType } : item))
      );
      setConflicts(null);
      setError(null);
    } catch (err: unknown) {
      const { message, status, conflicts: conflictList } = parseApiError(
        err,
        "Не вдалося перемістити запис"
      );
      if (status === 409 && conflictList) {
        setConflicts(conflictList);
      } else {
        setConflicts(null);
      }
      setError(message);
    }
  };

  const handleSubmit = async (
    payload: SchedulePayload,
    id: number | undefined,
    mode: ScheduleApplyMode
  ) => {
    try {
      if (id) {
        const updated = await updateScheduleEntry(id, payload, mode);
        if (mode === "following") {
          await loadData(groupIdFilter || undefined);
        } else {
          setEntries((prev) => prev.map((item) => (item.id === id ? updated : item)));
        }
      } else {
        const created = await createScheduleEntry(payload, mode);
        if (mode === "following") {
          await loadData(groupIdFilter || undefined);
        } else {
          setEntries((prev) => [...prev, created]);
        }
      }
      setError(null);
      setFormError(null);
      setConflicts(null);
  handleCloseForm();
    } catch (err: unknown) {
      const { message, status, conflicts: conflictList } = parseApiError(
        err,
        "Не вдалося зберегти запис"
      );
      if (status === 409 && conflictList) {
        setConflicts(conflictList);
      } else {
        setConflicts(null);
      }
      setFormError(message);
    }
  };

  const handleSignOut = async () => {
    if (sessionToken) {
      try {
        await logoutSession(sessionToken);
      } catch (err) {
        // ignore logout failures, local state will be cleared below
      }
    }
    clearAuth();
    navigate("/");
  };

  return (
    <div className="editor-page">
      <header className="editor-header">
        <div className="editor-header__brand">
          <AppLogo size={56} withTitle={false} />
          <div className="editor-header__meta">
            <h1>Редактор розкладу</h1>
            {user && <p>Вітаємо, {user.username} ({user.role})</p>}
          </div>
        </div>
        <div className="editor-header__actions">
          {hasAdminAccess && (
            <button className="btn btn--secondary" onClick={() => navigate("/admin")}>Адмін панель</button>
          )}
          {hasDeanAccess && (
            <button className="btn btn--secondary" onClick={() => navigate("/dean")}>Запити викладачів</button>
          )}
          <button
            className="btn btn--ghost"
            onClick={() => void handleSignOut()}
          >
            Вийти
          </button>
        </div>
      </header>

      <section className="editor-controls">
        <div className="control-group">
          <label>
            Група
            <input
              type="text"
              value={groupIdFilter}
              onChange={(event) => setGroupIdFilter(event.target.value)}
              placeholder="Наприклад, КН-21"
            />
          </label>
          <button className="btn btn--secondary" onClick={() => void loadData(groupIdFilter || undefined)}>Завантажити</button>
        </div>
        <div className="control-group">
          <label>
            Тип тижня
            <select
              value={selectedWeekType}
              onChange={(event) => setSelectedWeekType(event.target.value as "all" | WeekVariant)}
            >
              <option value="all">Усе</option>
              {WEEK_VARIANTS.map((variant) => (
                <option key={variant} value={variant}>
                  {WEEK_VARIANT_LABEL[variant]}
                </option>
              ))}
            </select>
          </label>
          <button className="btn btn--primary" onClick={handleOpenCreate}>
            Додати пару
          </button>
        </div>
      </section>

      {loading && <p>Завантаження...</p>}
      {status && !loading && <p>{status}</p>}
      {error && <p className="error-message">{error}</p>}
      {conflicts && conflicts.length > 0 && (() => {
        const seen = new Set<string>();
        const unique = conflicts.filter((c) => {
          const msg = describeScheduleConflict(c);
          if (seen.has(msg)) return false;
          seen.add(msg);
          return true;
        });
        return (
          <div className="conflict-summary" role="alert">
            <h2>Конфлікти розкладу</h2>
            <ul>
              {unique.map((conflict, index) => (
                <li key={`${conflict.entryId}-${conflict.type}-${conflict.subgroupName ?? "main"}-${index}`}>
                  {describeScheduleConflict(conflict)}
                </li>
              ))}
            </ul>
          </div>
        );
      })()}

      <DndProvider backend={HTML5Backend}>
        <div className={`schedule-variant-layout variant-count-${variantsToRender.length}`}>
          {variantsToRender.map((variant) => (
            <section key={variant} className="variant-column">
              <ScheduleBoard
                entries={entriesByVariant[variant] ?? []}
                timeSlots={timeSlots}
                weekType={variant}
                onMove={handleMove}
                onEdit={handleEdit}
                onDelete={handleDelete}
              />
              {entriesByVariant[variant]?.length === 0 && (
                <p className="empty-variant">Немає занять для {WEEK_VARIANT_LABEL[variant]}</p>
              )}
            </section>
          ))}
        </div>
      </DndProvider>

      <ScheduleForm
        isOpen={isFormOpen}
        onClose={handleCloseForm}
        onSubmit={handleSubmit}
        initialData={selectedEntry ?? undefined}
        errorMessage={formError}
        conflicts={conflicts}
    // provide groups so the form can render group list immediately
    allGroups={allGroups}
    currentUserRole={user?.role ?? null}
  />
    </div>
  );
};

export default ScheduleEditorPage;
