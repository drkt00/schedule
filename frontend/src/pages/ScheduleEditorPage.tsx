import { useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, FocusEvent } from "react";
import { DndProvider } from "react-dnd";
import { HTML5Backend } from "react-dnd-html5-backend";
import { useNavigate, useLocation } from "react-router-dom";
import {
  createScheduleEntry,
  deleteScheduleEntry,
  copyScheduleWeek,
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
import { LESSON_TYPE_LABEL, TIME_SLOTS, WEEK_VARIANT_LABEL, WEEK_VARIANTS } from "../types";
import ScheduleBoard from "../components/ScheduleBoard";
import ScheduleForm from "../components/ScheduleForm";
import { parseApiError } from "../utils/apiErrors";
import { describeScheduleConflict } from "../utils/conflicts";
import { fetchGroups, searchGroups } from "../api/meta";
import AppLogo from "../components/AppLogo";
import { logoutSession } from "../api/auth";
import {
  getScheduleDayIndex,
  getWeekVariantForDate,
  parseDateInputValue,
  toDateInputValue
} from "../utils/dateHelpers";

const DAY_NAMES = ["Понеділок", "Вівторок", "Середа", "Четвер", "П'ятниця"];

const dayViewFormatter = new Intl.DateTimeFormat("uk-UA", {
  weekday: "long",
  day: "numeric",
  month: "long"
});

const ScheduleEditorPage = () => {
  const { user, clearAuth, sessionToken } = useAuthStore();
  const hasAdminAccess = isAdmin(user?.role);
  const hasDeanAccess = isDean(user?.role);
  const navigate = useNavigate();
  const location = useLocation();
  const [entries, setEntries] = useState<ScheduleEntry[]>([]);
  const [allGroups, setAllGroups] = useState<AcademicGroup[]>([]);
  const [selectedEntry, setSelectedEntry] = useState<ScheduleEntry | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [formIntent, setFormIntent] = useState<"create" | "edit" | "copy">("create");
  const [groupIdFilter, setGroupIdFilter] = useState(user?.groupId ?? "");
  const [selectedWeekType, setSelectedWeekType] = useState<"all" | WeekVariant>("all");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [conflicts, setConflicts] = useState<ScheduleConflict[] | null>(null);
  const [copySourceWeek, setCopySourceWeek] = useState<WeekVariant>(WEEK_VARIANTS[0]);
  const [copyTargetWeek, setCopyTargetWeek] = useState<WeekVariant>(WEEK_VARIANTS[1]);
  const [isCopyingWeek, setIsCopyingWeek] = useState(false);
  const [viewDate, setViewDate] = useState<string>(() => toDateInputValue(new Date()));
  const [showDateField, setShowDateField] = useState(false);
  const [isDayViewCollapsed, setIsDayViewCollapsed] = useState(false);
  const [groupSuggestions, setGroupSuggestions] = useState<AcademicGroup[]>([]);
  const [isGroupDropdownOpen, setIsGroupDropdownOpen] = useState(false);
  const [isGroupSearching, setIsGroupSearching] = useState(false);
  const [groupSearchError, setGroupSearchError] = useState<string | null>(null);
  const groupDropdownBlurTimeout = useRef<number | null>(null);

  const loadData = async (groupId?: string): Promise<boolean> => {
    setLoading(true);
    setError(null);
    setConflicts(null);
    try {
      const data = await fetchSchedule(groupId);
      setEntries(data);
      setStatus(data.length === 0 ? "Розклад порожній. Додайте перший запис." : null);
      return true;
    } catch (err: unknown) {
      const { message } = parseApiError(err, "Не вдалося завантажити розклад");
      setError(message);
      return false;
    } finally {
      setLoading(false);
    }
  };

  const timeSlotOrder = useMemo(() => {
    const order = new Map<string, number>();
    TIME_SLOTS.forEach((slot, index) => order.set(slot, index));
    return order;
  }, []);

  const viewDateInfo = useMemo(() => {
    if (!viewDate) {
      return null;
    }
    const parsed = parseDateInputValue(viewDate);
    if (!parsed) {
      return null;
    }
    const dayIndex = getScheduleDayIndex(parsed);
    const weekType = getWeekVariantForDate(parsed);
    return {
      date: parsed,
      dayIndex,
      weekType
    };
  }, [viewDate]);

  const entriesForSelectedDate = useMemo(() => {
    if (!viewDateInfo || viewDateInfo.dayIndex === null) {
      return [] as ScheduleEntry[];
    }
    return entries.filter(
      (entry) =>
        entry.dayOfWeek === viewDateInfo.dayIndex && entry.weekType === viewDateInfo.weekType
    );
  }, [entries, viewDateInfo]);

  const sortedEntriesForSelectedDate = useMemo(() => {
    if (entriesForSelectedDate.length === 0) {
      return [] as ScheduleEntry[];
    }
    return [...entriesForSelectedDate].sort((a, b) => {
      const first = timeSlotOrder.get(a.timeSlot) ?? 0;
      const second = timeSlotOrder.get(b.timeSlot) ?? 0;
      return first - second;
    });
  }, [entriesForSelectedDate, timeSlotOrder]);

  const viewDayLabel = useMemo(() => {
    if (!viewDateInfo || viewDateInfo.dayIndex === null) {
      return null;
    }
    return DAY_NAMES[viewDateInfo.dayIndex] ?? null;
  }, [viewDateInfo]);

  const viewVariantLabel = useMemo(() => {
    if (!viewDateInfo) {
      return null;
    }
    return WEEK_VARIANT_LABEL[viewDateInfo.weekType];
  }, [viewDateInfo]);

  const formattedViewDate = useMemo(() => {
    if (!viewDateInfo) {
      return null;
    }
    return dayViewFormatter.format(viewDateInfo.date);
  }, [viewDateInfo]);

  const isWeekendSelected = Boolean(viewDateInfo && viewDateInfo.dayIndex === null);

  useEffect(() => {
    let isCancelled = false;
    const debounceId = window.setTimeout(async () => {
      setIsGroupSearching(true);
      setGroupSearchError(null);
      try {
        const trimmed = groupIdFilter.trim();
        const results = await searchGroups(trimmed, trimmed.length > 0 ? 25 : 100);
        if (!isCancelled) {
          setGroupSuggestions(results);
        }
      } catch (err: unknown) {
        if (!isCancelled) {
          const { message } = parseApiError(err, "Не вдалося завантажити список груп");
          setGroupSearchError(message);
          setGroupSuggestions([]);
        }
      } finally {
        if (!isCancelled) {
          setIsGroupSearching(false);
        }
      }
    }, 200);

    return () => {
      isCancelled = true;
      window.clearTimeout(debounceId);
    };
  }, [groupIdFilter]);

  useEffect(() => {
    return () => {
      if (groupDropdownBlurTimeout.current !== null) {
        window.clearTimeout(groupDropdownBlurTimeout.current);
      }
    };
  }, []);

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
      setFormIntent("edit");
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

  const handleOpenCreate = (mode: "standard" | "date" = "standard") => {
    setSelectedEntry(null);
    setFormIntent("create");
    setFormError(null);
    setConflicts(null);
    setShowDateField(mode === "date");
    setIsFormOpen(true);
  };

  const handleEdit = (entry: ScheduleEntry) => {
    setSelectedEntry(entry);
    setFormIntent("edit");
    setFormError(null);
    setConflicts(null);
    setShowDateField(false);
    setIsFormOpen(true);
  };

  const handleCloseForm = () => {
    setIsFormOpen(false);
    setSelectedEntry(null);
    setFormIntent("create");
    setFormError(null);
    setConflicts(null);
    setShowDateField(false);
  };
  const handleConvertToCopyMode = () => {
    if (!selectedEntry) {
      return;
    }
    setFormIntent("copy");
    setFormError(null);
    setConflicts(null);
    setShowDateField(false);
  };

  const handleReturnToEditMode = () => {
    if (!selectedEntry) {
      return;
    }
    setFormIntent("edit");
    setFormError(null);
    setConflicts(null);
    setShowDateField(false);
  };

  const handleGroupInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    setGroupIdFilter(event.target.value);
    setIsGroupDropdownOpen(true);
  };

  const handleGroupInputFocus = (_event: FocusEvent<HTMLInputElement>) => {
    if (groupDropdownBlurTimeout.current !== null) {
      window.clearTimeout(groupDropdownBlurTimeout.current);
      groupDropdownBlurTimeout.current = null;
    }
    setIsGroupDropdownOpen(true);
  };

  const handleGroupInputBlur = (_event: FocusEvent<HTMLInputElement>) => {
    if (groupDropdownBlurTimeout.current !== null) {
      window.clearTimeout(groupDropdownBlurTimeout.current);
    }
    groupDropdownBlurTimeout.current = window.setTimeout(() => {
      setIsGroupDropdownOpen(false);
    }, 120);
  };

  const handleGroupOptionSelect = (group: AcademicGroup) => {
    if (groupDropdownBlurTimeout.current !== null) {
      window.clearTimeout(groupDropdownBlurTimeout.current);
      groupDropdownBlurTimeout.current = null;
    }
    setGroupIdFilter(group.code);
    setIsGroupDropdownOpen(false);
  };

  const handleGroupLoadClick = () => {
    if (groupDropdownBlurTimeout.current !== null) {
      window.clearTimeout(groupDropdownBlurTimeout.current);
      groupDropdownBlurTimeout.current = null;
    }
    setIsGroupDropdownOpen(false);
    void loadData(groupIdFilter || undefined);
  };


  const handleDelete = async (id: number) => {
    try {
      await deleteScheduleEntry(id);
      setEntries((prev) => prev.filter((item) => item.id !== id));
      setConflicts(null);
      setStatus(null);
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
      setStatus(null);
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

  const handleCopyWeek = async () => {
    const groupId = groupIdFilter.trim();
    if (!groupId) {
      setError("Вкажіть групу для копіювання розкладу.");
      return;
    }

    if (copySourceWeek === copyTargetWeek) {
      setError("Джерельний та цільовий тижні мають відрізнятися.");
      return;
    }

    setIsCopyingWeek(true);
    setError(null);
    setStatus(null);

    try {
      const result = await copyScheduleWeek({
        groupId,
        sourceWeekType: copySourceWeek,
        targetWeekType: copyTargetWeek
      });
      setEntries(result.entries);
      setConflicts(null);
      setStatus(
        `Скопійовано ${result.inserted} занять з ${WEEK_VARIANT_LABEL[copySourceWeek]} до ${WEEK_VARIANT_LABEL[copyTargetWeek]}.` +
          (result.removed > 0 ? ` Замінено ${result.removed} попередніх.` : "")
      );
    } catch (err: unknown) {
      const { message } = parseApiError(err, "Не вдалося скопіювати розклад");
      setError(message);
    } finally {
      setIsCopyingWeek(false);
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

  const trimmedGroupId = groupIdFilter.trim();
  const defaultWeekTypeForForm = useMemo<WeekVariant | undefined>(() => {
    if (!trimmedGroupId) {
      return undefined;
    }
    if (selectedWeekType !== "all") {
      return selectedWeekType;
    }
    return viewDateInfo?.weekType ?? WEEK_VARIANTS[0];
  }, [trimmedGroupId, selectedWeekType, viewDateInfo]);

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
        <div className="control-group control-group--inline">
          <div className="control-field">
            <label>
              Група
              <div className="group-select">
                <input
                  type="text"
                  className="group-select__input"
                  value={groupIdFilter}
                  onChange={handleGroupInputChange}
                  onFocus={handleGroupInputFocus}
                  onBlur={handleGroupInputBlur}
                  placeholder="Наприклад, МН-3"
                  autoComplete="off"
                />
                {isGroupSearching && <span className="group-select__spinner" aria-hidden="true" />}
                {isGroupDropdownOpen && (
                  <div className="group-select__dropdown" role="listbox">
                    {isGroupSearching ? (
                      <div className="group-select__message">Завантаження…</div>
                    ) : groupSearchError ? (
                      <div className="group-select__message group-select__message--error">
                        {groupSearchError}
                      </div>
                    ) : groupSuggestions.length === 0 ? (
                      <div className="group-select__message">Груп не знайдено</div>
                    ) : (
                      groupSuggestions.map((group) => (
                        <button
                          type="button"
                          key={group.code}
                          className="group-select__option"
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => handleGroupOptionSelect(group)}
                        >
                          <span className="group-select__option-code">{group.code}</span>
                          <span className="group-select__option-name">{group.displayName}</span>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
            </label>
            <button
              className="btn btn--secondary"
              onClick={handleGroupLoadClick}
            >
              Завантажити
            </button>
          </div>
          <div className="control-field">
            <label>
              Тип тижня
              <select
                value={selectedWeekType}
                onChange={(event) =>
                  setSelectedWeekType(event.target.value as "all" | WeekVariant)
                }
              >
                <option value="all">Усе</option>
                {WEEK_VARIANTS.map((variant) => (
                  <option key={variant} value={variant}>
                    {WEEK_VARIANT_LABEL[variant]}
                  </option>
                ))}
              </select>
            </label>
            <div className="control-field__actions">
              <button className="btn btn--primary" onClick={() => handleOpenCreate("standard")}>
                Додати пару
              </button>
              <button className="btn btn--secondary" onClick={() => handleOpenCreate("date")}>
                Додати по даті
              </button>
            </div>
          </div>
        </div>
        <div className="control-group">
          <label>
            Копіювати з
            <select
              value={copySourceWeek}
              onChange={(event) => setCopySourceWeek(event.target.value as WeekVariant)}
            >
              {WEEK_VARIANTS.map((variant) => (
                <option key={variant} value={variant}>
                  {WEEK_VARIANT_LABEL[variant]}
                </option>
              ))}
            </select>
          </label>
          <label>
            На тиждень
            <select
              value={copyTargetWeek}
              onChange={(event) => setCopyTargetWeek(event.target.value as WeekVariant)}
            >
              {WEEK_VARIANTS.map((variant) => (
                <option key={variant} value={variant}>
                  {WEEK_VARIANT_LABEL[variant]}
                </option>
              ))}
            </select>
          </label>
          <button
            className="btn btn--secondary"
            onClick={() => void handleCopyWeek()}
            disabled={isCopyingWeek}
          >
            {isCopyingWeek ? "Копіюємо..." : "Копіювати тиждень"}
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

      <section className="day-view">
        <div className="control-group day-view__control">
          <label>
            Дата перегляду
            <input
              type="date"
              value={viewDate}
              onChange={(event) => setViewDate(event.target.value)}
            />
          </label>
          <div className="day-view__meta">
            {viewDateInfo ? (
              viewDateInfo.dayIndex === null ? (
                <span className="day-view__meta-text">
                  Оберіть робочий день з понеділка по п'ятницю.
                </span>
              ) : (
                <>
                  {formattedViewDate && (
                    <span className="day-view__meta-text day-view__meta-text--bold">
                      {formattedViewDate}
                    </span>
                  )}
                  {viewDayLabel && <span className="day-view__tag">{viewDayLabel}</span>}
                  {viewVariantLabel && <span className="day-view__tag">{viewVariantLabel}</span>}
                </>
              )
            ) : (
              <span className="day-view__meta-text">Вкажіть коректну дату.</span>
            )}
          </div>
          <div className="day-view__actions">
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => setIsDayViewCollapsed((prev) => !prev)}
            >
              {isDayViewCollapsed ? "Показати розклад" : "Сховати розклад"}
            </button>
          </div>
        </div>

        {!isDayViewCollapsed && (
          <div className="day-view__body">
          {isWeekendSelected ? (
            <p className="day-view__message">Розклад доступний для дат з понеділка по п'ятницю.</p>
          ) : sortedEntriesForSelectedDate.length > 0 ? (
            <ul className="day-view__list">
              {sortedEntriesForSelectedDate.map((entry) => {
                const activeSubgroups = (entry.subgroups ?? []).filter(
                  (subgroup) => subgroup && subgroup.isActive !== false
                );
                const pairNumber = (timeSlotOrder.get(entry.timeSlot) ?? 0) + 1;
                const lessonLabel = entry.lessonType ? LESSON_TYPE_LABEL[entry.lessonType] : null;

                return (
                  <li key={entry.id} className="day-view__item">
                    <div className="day-view__time">
                      <span className="day-view__time-index">{pairNumber}</span>
                      <span className="day-view__time-slot">{entry.timeSlot}</span>
                    </div>
                    <div className="day-view__details">
                      <div className="day-view__subject">
                        <span>
                          {entry.subject ||
                            (activeSubgroups.length > 0 ? "Заняття в підгрупах" : "Без назви")}
                        </span>
                        {lessonLabel && <span className="day-view__badge">{lessonLabel}</span>}
                        {entry.isStreamLecture && <span className="stream-badge">Потік</span>}
                      </div>
                      <div className="day-view__meta-line">
                        {entry.teacherId && (
                          <span className="day-view__meta-chip">{entry.teacherId}</span>
                        )}
                        {entry.classroom && (
                          <span className="day-view__meta-chip">{entry.classroom}</span>
                        )}
                      </div>
                      {activeSubgroups.length > 0 && (
                        <div className="day-view__subgroups">
                          {activeSubgroups.map((subgroup, index) => {
                            const subgroupLessonLabel = subgroup.lessonType
                              ? LESSON_TYPE_LABEL[subgroup.lessonType]
                              : null;
                            return (
                              <div
                                key={`${subgroup.name ?? index}-${subgroup.teacherId ?? ""}-${subgroup.classroom ?? ""}`}
                                className="day-view__subgroup"
                              >
                                <span className="day-view__subgroup-name">
                                  {subgroup.name ?? `Підгрупа ${index + 1}`}
                                </span>
                                <span className="day-view__subgroup-body">
                                  {subgroup.subject || entry.subject || "—"}
                                  {subgroupLessonLabel && (
                                    <span className="day-view__badge">{subgroupLessonLabel}</span>
                                  )}
                                </span>
                                <span className="day-view__subgroup-meta">
                                  {subgroup.teacherId || "—"}
                                  {subgroup.classroom ? ` • ${subgroup.classroom}` : ""}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="day-view__message">На цю дату ще немає занять.</p>
          )}
          </div>
        )}
      </section>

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
        allGroups={allGroups}
        currentUserRole={user?.role ?? null}
        intent={formIntent}
        submitAsNew={formIntent !== "edit"}
        showDateInput={formIntent !== "create" ? true : showDateField}
        suggestedDate={formIntent === "create" && showDateField ? viewDate || undefined : undefined}
        onRequestCopyMode={handleConvertToCopyMode}
        onRequestEditMode={handleReturnToEditMode}
        lockDayVariant={formIntent === "create" && showDateField}
        defaultGroupId={trimmedGroupId || undefined}
        defaultWeekType={defaultWeekTypeForForm ?? null}
      />
    </div>
  );
};

export default ScheduleEditorPage;
