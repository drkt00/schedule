import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { fetchGroups } from "../api/meta";
import { fetchSchedule } from "../api/schedule";
import { updateProfile, logoutSession } from "../api/auth";
import PushSubscriptionBanner from "../components/PushSubscriptionBanner";
import { useAuthStore } from "../store/authStore";
import {
  LESSON_TYPE_LABEL,
  ROLE_LABEL,
  TIME_SLOTS,
  WEEK_VARIANT_LABEL,
  WEEK_VARIANTS,
  type AcademicGroup,
  type ScheduleEntry,
  type ScheduleSubgroup,
  type TimeSlot,
  type WeekVariant
} from "../types";
import {
  findNextMatchingDate,
  getScheduleDayIndex,
  getWeekVariantForDate,
  parseDateInputValue,
  toDateInputValue
} from "../utils/dateHelpers";

const DAY_OPTIONS: Array<{ value: number; label: string; short: string }> = [
  { value: 0, label: "Понеділок", short: "Пн" },
  { value: 1, label: "Вівторок", short: "Вт" },
  { value: 2, label: "Середа", short: "Ср" },
  { value: 3, label: "Четвер", short: "Чт" },
  { value: 4, label: "П’ятниця", short: "Пт" }
];

const DEFAULT_DAY = DAY_OPTIONS[0]?.value ?? 0;

const getWeekVariantFromDate = (date: Date): WeekVariant => getWeekVariantForDate(date);

const getDayValueFromDate = (date: Date): number => {
  const dayIndex = getScheduleDayIndex(date);
  if (dayIndex === null) {
    return DAY_OPTIONS[0]?.value ?? DEFAULT_DAY;
  }
  return dayIndex;
};

const dayLabelFormatter = new Intl.DateTimeFormat("uk-UA", {
  weekday: "long",
  day: "numeric",
  month: "long"
});
const dayBadgeFormatter = new Intl.DateTimeFormat("uk-UA", {
  weekday: "short"
});

const sortByTimeSlot = (slot: TimeSlot) => {
  const index = TIME_SLOTS.indexOf(slot);
  return index === -1 ? TIME_SLOTS.length : index;
};

const StudentSchedulePage = () => {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const setUser = useAuthStore((state) => state.setUser);
  const clearAuth = useAuthStore((state) => state.clearAuth);
  const sessionToken = useAuthStore((state) => state.sessionToken);

  const [groups, setGroups] = useState<AcademicGroup[]>([]);
  const [selectedGroup, setSelectedGroup] = useState<string>(user?.groupId ?? "");
  const [schedule, setSchedule] = useState<ScheduleEntry[]>([]);
  const [loadingSchedule, setLoadingSchedule] = useState(false);
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [savingGroup, setSavingGroup] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [pendingRequestsCount, setPendingRequestsCount] = useState<number>(0);
  const [autoRefreshRequests, setAutoRefreshRequests] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [isEditingGroup, setIsEditingGroup] = useState<boolean>(() => !user?.groupId);
  const [viewMode, setViewMode] = useState<"day" | "week">("day");
  const [selectedDate, setSelectedDate] = useState<string>(() => toDateInputValue(new Date()));
  const [selectedWeekType, setSelectedWeekType] = useState<WeekVariant>(
    () => getWeekVariantFromDate(new Date())
  );
  const [selectedDay, setSelectedDay] = useState<number>(() => getDayValueFromDate(new Date()));
  const [selectedDateIsWeekend, setSelectedDateIsWeekend] = useState(false);
  const [viewInitialized, setViewInitialized] = useState(false);
  const updatingFromDateRef = useRef(false);
  const updatingFromControlsRef = useRef(false);
  const dateInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!user?.groupId) {
      setIsEditingGroup(true);
    }
    // no student-level stream selection anymore; stream is managed by деканат/editor
  }, [user?.groupId]);

  useEffect(() => {
    let tid: number | undefined;
    const loadCount = async () => {
      try {
        // lazy require to avoid cyclic imports at module load
        const mod = await import("../api/schedule");
        const count = await mod.fetchPendingChangeRequestsCount();
        setPendingRequestsCount(count);
      } catch (e) {
        // ignore
      }
    };
    if (autoRefreshRequests) {
      void loadCount();
      tid = window.setInterval(loadCount, 30_000);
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
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "Не вдалося завантажити перелік груп";
        setError(message);
      } finally {
        setLoadingGroups(false);
      }
    };

    void loadGroups();
  }, []);

  useEffect(() => {
    setSelectedGroup(user?.groupId ?? "");
    setViewMode("day");
    const today = new Date();
    setSelectedDate(toDateInputValue(today));
    setSelectedWeekType(getWeekVariantFromDate(today));
    setSelectedDay(getDayValueFromDate(today));
    setSelectedDateIsWeekend(false);
    setViewInitialized(false);
  }, [user?.groupId]);

  const loadSchedule = async (groupId: string | null) => {
    if (!groupId) {
      setSchedule([]);
      return;
    }

    setLoadingSchedule(true);
    setError(null);
    try {
      const data = await fetchSchedule(groupId);
      setSchedule(data);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Не вдалося завантажити розклад";
      setError(message);
    } finally {
      setLoadingSchedule(false);
    }
  };

  useEffect(() => {
    if (user?.groupId) {
      void loadSchedule(user.groupId);
    } else {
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
    let resolvedWeekType = getWeekVariantFromDate(today);
    let resolvedDay = getDayValueFromDate(today);

    const entriesForCurrentVariant = schedule.filter((entry) => entry.weekType === resolvedWeekType);

    if (entriesForCurrentVariant.length > 0) {
      const hasToday = entriesForCurrentVariant.some((entry) => entry.dayOfWeek === resolvedDay);
      if (!hasToday) {
        resolvedDay = entriesForCurrentVariant.reduce(
          (min, entry) => (entry.dayOfWeek < min ? entry.dayOfWeek : min),
          entriesForCurrentVariant[0].dayOfWeek
        );
      }
    } else {
      const variantWithEntries = WEEK_VARIANTS.find((variant) =>
        schedule.some((entry) => entry.weekType === variant)
      );

      if (variantWithEntries) {
        resolvedWeekType = variantWithEntries;
        const days = schedule
          .filter((entry) => entry.weekType === variantWithEntries)
          .map((entry) => entry.dayOfWeek);
        if (days.length > 0) {
          resolvedDay = Math.min(...days);
        }
      }
    }

    updatingFromDateRef.current = true;
    setSelectedWeekType(resolvedWeekType);
    setSelectedDay(resolvedDay);
    setSelectedDateIsWeekend(false);
    const derivedDate = findNextMatchingDate(resolvedDay, resolvedWeekType);
    if (derivedDate) {
      updatingFromControlsRef.current = true;
      setSelectedDate(toDateInputValue(derivedDate));
    }
    setViewInitialized(true);
  }, [schedule, viewInitialized]);

  useEffect(() => {
    if (updatingFromControlsRef.current) {
      updatingFromControlsRef.current = false;
      return;
    }
    if (!selectedDate) {
      return;
    }
    const parsed = parseDateInputValue(selectedDate);
    if (!parsed) {
      return;
    }
    updatingFromDateRef.current = true;
    const derivedWeekType = getWeekVariantFromDate(parsed);
    const derivedDay = getScheduleDayIndex(parsed);
    setSelectedDateIsWeekend(derivedDay === null);
    setSelectedWeekType(derivedWeekType);
    if (derivedDay !== null) {
      setSelectedDay(derivedDay);
    }
  }, [selectedDate]);

  useEffect(() => {
    if (updatingFromDateRef.current) {
      updatingFromDateRef.current = false;
      return;
    }
    const nextDate = findNextMatchingDate(selectedDay, selectedWeekType);
    if (!nextDate) {
      return;
    }
    updatingFromControlsRef.current = true;
    setSelectedDate(toDateInputValue(nextDate));
    setSelectedDateIsWeekend(false);
  }, [selectedWeekType, selectedDay]);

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
      const minDay = entriesForWeek.reduce(
        (min, entry) => (entry.dayOfWeek < min ? entry.dayOfWeek : min),
        entriesForWeek[0].dayOfWeek
      );
      setSelectedDay(minDay);
    }
  }, [schedule, selectedWeekType, selectedDay]);

  const weekEntries = useMemo(() => {
    return schedule.filter((entry) => entry.weekType === selectedWeekType);
  }, [schedule, selectedWeekType]);

  const weeklyMatrix = useMemo(() => {
    const matrix = new Map<string, ScheduleEntry[]>();
    weekEntries.forEach((entry) => {
      const key = `${entry.dayOfWeek}-${entry.timeSlot}`;
      const existing = matrix.get(key);
      if (existing) {
        existing.push(entry);
      } else {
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
    if (selectedDateIsWeekend) {
      return [] as ScheduleEntry[];
    }
    return weekEntries
      .filter((entry) => entry.dayOfWeek === selectedDay)
      .sort((a, b) => {
        const timeDiff = sortByTimeSlot(a.timeSlot) - sortByTimeSlot(b.timeSlot);
        if (timeDiff !== 0) {
          return timeDiff;
        }
        return a.subject.localeCompare(b.subject);
      });
  }, [weekEntries, selectedDay, selectedDateIsWeekend]);

  const availableGroups = useMemo(() => {
    if (!groups || groups.length === 0) {
      return [];
    }
    return [...groups].sort((a, b) => a.displayName.localeCompare(b.displayName));
  }, [groups]);
  const handleDateChange = useCallback((value: string) => {
    setSelectedDate(value);
  }, []);
  const handleDateButtonClick = useCallback(() => {
    const input = dateInputRef.current as (HTMLInputElement & { showPicker?: () => void }) | null;
    if (!input) {
      return;
    }
    if (typeof input.showPicker === "function") {
      try {
        input.showPicker();
        return;
      } catch (error) {
        // fallback below
      }
    }
    input.focus();
    input.click();
  }, []);

  const handleSaveGroup = async (event: FormEvent) => {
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
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Не вдалося оновити профіль";
      setError(message);
    } finally {
      setSavingGroup(false);
    }
  };

  const handleRefresh = async () => {
    if (!user?.groupId) {
      return;
    }
    await loadSchedule(user.groupId);
  };

  const handleSignOut = async () => {
    if (sessionToken) {
      try {
        await logoutSession(sessionToken);
      } catch (err) {
        // ignore errors during logout, local state still resets
      }
    }
    clearAuth();
    navigate("/", { replace: true });
  };

  const renderSubgroups = (subgroups: ScheduleSubgroup[] | null | undefined) => {
    if (!subgroups || subgroups.length === 0) {
      return null;
    }
    return (
      <div className="student-lesson-subgroups">
        {subgroups.map((subgroup, index) => (
          <div
            key={subgroup.name ?? `${subgroup.subject}-${index}`}
            className="student-lesson-subgroup"
          >
            <div className="student-lesson-subgroup__name">
              {subgroup.name ?? `Підгр. ${index + 1}`}
            </div>
            <div className="student-lesson-subgroup__details">
              <span>{subgroup.subject}</span>
              <span>{LESSON_TYPE_LABEL[subgroup.lessonType]}</span>
              <span>{subgroup.teacherName ?? subgroup.teacherId}</span>
              <span>{subgroup.classroom}</span>
            </div>
          </div>
        ))}
      </div>
    );
  };

  const renderLessonComment = (comment: string | null | undefined) => {
    if (!comment || comment.trim().length === 0) {
      return null;
    }
    return <p className="student-lesson__comment">Коментар: {comment}</p>;
  };

  const hasGroup = Boolean(user?.groupId);
  const selectedDayOption = DAY_OPTIONS.find((day) => day.value === selectedDay);
  const selectedDayLabel = selectedDayOption?.label ?? `День ${selectedDay + 1}`;
  const selectedDayShort = selectedDayOption?.short ?? `${selectedDay + 1}`;
  const weekHasEntries = weekEntries.length > 0;
  const selectedDateLabel = useMemo(() => {
    const parsed = selectedDate ? parseDateInputValue(selectedDate) : null;
    if (!parsed) {
      return null;
    }
    return dayLabelFormatter.format(parsed);
  }, [selectedDate]);
  const selectedDateBadge = useMemo(() => {
    const parsed = selectedDate ? parseDateInputValue(selectedDate) : null;
    if (!parsed) {
      return selectedDayShort;
    }
    return dayBadgeFormatter.format(parsed);
  }, [selectedDate, selectedDayShort]);
  const effectiveDayLabel = selectedDateIsWeekend ? "Вихідний день" : selectedDayLabel;

  return (
    <div className="student-page">
      <header className="student-header">
        <div>
          <h1>Мій розклад</h1>
          {user && (
            <p className="student-header__subtitle">
              {user.fullName ? `${user.fullName} (${ROLE_LABEL[user.role]})` : `${user.username} (${ROLE_LABEL[user.role]})`}
              {user.role !== "student" && (
                <span className="request-badge" title="Кількість очікуваних запитів"> {pendingRequestsCount} </span>
              )}
            </p>
          )}
          {status && <p className="status-message">{status}</p>}
          {error && <p className="error-message">{error}</p>}
        </div>
        <div className="student-header__actions">
          {hasGroup && (
            <button type="button" className="btn btn--secondary" onClick={handleRefresh} disabled={loadingSchedule}>
              Оновити розклад
            </button>
          )}
          {user && user.role !== "student" && (
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <button type="button" onClick={async () => {
                try {
                  const mod = await import("../api/schedule");
                  const count = await mod.fetchPendingChangeRequestsCount();
                  setPendingRequestsCount(count);
                } catch (e) {
                  // ignore
                }
              }}>
                Оновити запити
              </button>
              <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <input type="checkbox" checked={autoRefreshRequests} onChange={(e) => setAutoRefreshRequests(e.target.checked)} />
                <span className="small">Авто</span>
              </label>
            </div>
          )}
        </div>
      </header>

      {user?.role === "student" && (
        <PushSubscriptionBanner mode="student" groupId={user.groupId ?? null} />
      )}

      <section className="student-section">
        <div className="student-card">
          <h2>Розклад занять</h2>
          <p className="student-muted">
            Оберіть або змініть свою академічну групу, щоб переглянути актуальний розклад. Ви можете змінити вибір у разі помилки.
          </p>
          <section className="student-controls">
            {hasGroup && !loadingSchedule && schedule.length > 0 && (
              <div className="student-controls__group">
                <span>Перегляд</span>
                <div className="student-view-actions">
                  <div className="student-view-toggle">
                    <button
                      type="button"
                      className={viewMode === "day" ? "active" : ""}
                      onClick={() => setViewMode("day")}
                    >
                      День
                    </button>
                    <button
                      type="button"
                      className={viewMode === "week" ? "active" : ""}
                      onClick={() => setViewMode("week")}
                    >
                      Тиждень
                    </button>
                  </div>
                  <div className="student-date-action">
                    <button
                      type="button"
                      className={`student-date-button${selectedDateIsWeekend ? " student-date-button--weekend" : ""}`}
                      onClick={handleDateButtonClick}
                      aria-label="Обрати дату перегляду"
                    >
                      {selectedDateLabel ? `Дата: ${selectedDateLabel}` : "Обрати дату"}
                    </button>
                    <input
                      ref={dateInputRef}
                      type="date"
                      value={selectedDate}
                      onChange={(event) => handleDateChange(event.target.value)}
                      className="student-date-input"
                      tabIndex={-1}
                      aria-hidden="true"
                    />
                  </div>
                </div>
                {selectedDateIsWeekend && (
                  <p className="student-controls__hint">
                    Обрана дата припадає на вихідний день. Показано найближчий навчальний день із розкладу.
                  </p>
                )}
              </div>
            )}
            {hasGroup && !loadingSchedule && schedule.length > 0 && (
              <div className="student-controls__group">
                <label>
                  Тиждень
                  <select
                    value={selectedWeekType}
                    onChange={(event) => setSelectedWeekType(event.target.value as WeekVariant)}
                  >
                    {WEEK_VARIANTS.map((variant) => (
                      <option key={variant} value={variant}>
                        {WEEK_VARIANT_LABEL[variant]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            {hasGroup && !loadingSchedule && schedule.length > 0 && viewMode === "day" && (
              <div className="student-controls__group">
                <span>День</span>
                <div className="student-day-toggle">
                  {DAY_OPTIONS.map((day) => (
                    <button
                      key={day.value}
                      type="button"
                      className={day.value === selectedDay ? "active" : ""}
                      onClick={() => setSelectedDay(day.value)}
                    >
                      {day.short}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="student-controls__group">
              <span className="student-controls__group-title">Вибір навчальної групи</span>
              {isEditingGroup ? (
                <form className="student-group-form" onSubmit={handleSaveGroup}>
                  <label>
                    Група
                    <select
                      value={selectedGroup}
                      onChange={(event) => setSelectedGroup(event.target.value)}
                      disabled={loadingGroups || savingGroup}
                      required
                    >
                      <option value="" disabled>
                        {loadingGroups ? "Завантаження..." : "Оберіть групу"}
                      </option>
                      {availableGroups.map((group) => (
                        <option key={group.code} value={group.code}>
                          {group.displayName}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="student-group-actions">
                    <button type="submit" className="btn btn--primary" disabled={savingGroup}>
                      {savingGroup ? "Зберігаємо…" : "Зберегти"}
                    </button>
                    {hasGroup && (
                      <button
                        type="button"
                        className="btn btn--ghost"
                        onClick={() => {
                          setSelectedGroup(user?.groupId ?? "");
                          setIsEditingGroup(false);
                        }}
                        disabled={savingGroup}
                      >
                        Скасувати
                      </button>
                    )}
                  </div>
                </form>
              ) : (
                <div className="student-group-summary">
                  <p>
                    Поточна група: <strong>{user?.groupId ?? "не обрано"}</strong>
                  </p>
                  <div className="student-group-actions">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedGroup(user?.groupId ?? "");
                        setIsEditingGroup(true);
                      }}
                    >
                      Змінити групу
                    </button>
                    <button type="button" className="secondary" onClick={() => void handleSignOut()}>
                      Вийти
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>

          {hasGroup && loadingSchedule && <p>Завантаження розкладу…</p>}
          {hasGroup && !loadingSchedule && schedule.length === 0 && (
            <p className="student-muted">Для цієї групи ще не додано занять.</p>
          )}

          {hasGroup && !loadingSchedule && schedule.length > 0 && (
            <section className="student-schedule">
              {viewMode === "day" ? (
                <div className="student-day-view">
                  <header className="student-day-view__header">
                    <div className="student-day-view__titles">
                      {selectedDateLabel && (
                        <span className="student-day-view__date">{selectedDateLabel}</span>
                      )}
                      <h3>
                        {effectiveDayLabel} — {WEEK_VARIANT_LABEL[selectedWeekType]}
                      </h3>
                    </div>
                    {selectedDateBadge && <span>{selectedDateBadge}</span>}
                  </header>
                  {selectedDateIsWeekend ? (
                    <p className="student-empty">Обрана дата припадає на вихідний день. Занять немає.</p>
                  ) : dailyEntries.length === 0 ? (
                    <p className="student-empty">У цей день немає занять.</p>
                  ) : (
                    <div className="student-day-view__list">
                      {dailyEntries.map((entry) => {
                        const key =
                          entry.id ??
                          `${entry.groupId}-${entry.subject}-${entry.timeSlot}-${entry.dayOfWeek}`;
                        const hasSubgroups = Boolean(entry.subgroups && entry.subgroups.length > 0);
                        return (
                          <article key={key} className="student-lesson">
                            <header className="student-lesson__header">
                              <div className="student-lesson__time">{entry.timeSlot}</div>
                              {!hasSubgroups && (
                                <div className="student-lesson__title">{entry.subject}</div>
                              )}
                            </header>
                            {hasSubgroups ? (
                              <>
                                {renderSubgroups(entry.subgroups)}
                                {renderLessonComment(entry.comment)}
                              </>
                            ) : (
                              <>
                                <div className="student-lesson__details">
                                  <span>{entry.teacherName ?? entry.teacherId}</span>
                                  <span>{entry.classroom}</span>
                                  <span>{LESSON_TYPE_LABEL[entry.lessonType]}</span>
                                </div>
                                {renderLessonComment(entry.comment)}
                              </>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <div className="student-week-view">
                  {!weekHasEntries ? (
                    <p className="student-empty">Для цього тижня немає занять.</p>
                  ) : (
                    <table>
                      <thead>
                        <tr>
                          <th>Пара</th>
                          {DAY_OPTIONS.map((day) => (
                            <th key={day.value}>{day.short}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {TIME_SLOTS.map((slot, index) => (
                          <tr key={slot}>
                            <td className="student-week-view__time">
                              <span>{index + 1} пара</span>
                              <span>{slot}</span>
                            </td>
                            {DAY_OPTIONS.map((day) => {
                              const key = `${day.value}-${slot}`;
                              const cellEntries = weeklyMatrix.get(key) ?? [];
                              return (
                                <td key={key}>
                                  {cellEntries.length === 0 ? (
                                    <span className="student-week-view__empty">—</span>
                                  ) : (
                                    cellEntries.map((entry, entryIndex) => {
                                      const cellKey =
                                        entry.id ??
                                        `${entry.groupId}-${entry.subject}-${entry.timeSlot}-${entryIndex}`;
                                      const hasSubgroups = Boolean(entry.subgroups && entry.subgroups.length > 0);
                                      return (
                                        <div key={cellKey} className="student-week-view__lesson">
                                          {hasSubgroups ? (
                                            <>
                                              {renderSubgroups(entry.subgroups)}
                                              {renderLessonComment(entry.comment)}
                                            </>
                                          ) : (
                                            <>
                                              <strong>{entry.subject}</strong>
                                              <span>{entry.teacherName ?? entry.teacherId}</span>
                                              <span>{LESSON_TYPE_LABEL[entry.lessonType]}</span>
                                              <span>Ауд. {entry.classroom}</span>
                                              {entry.comment && (
                                                <span className="student-week-view__comment">Коментар: {entry.comment}</span>
                                              )}
                                            </>
                                          )}
                                        </div>
                                      );
                                    })
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              )}
            </section>
          )}
        </div>
      </section>
    </div>
  );
};

export default StudentSchedulePage;
