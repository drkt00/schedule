import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  createScheduleChangeRequest,
  fetchTeacherChangeRequests,
  fetchTeacherSchedule,
  updateTeacherLessonComment
} from "../api/schedule";
import { useAuthStore } from "../store/authStore";
import PushSubscriptionBanner from "../components/PushSubscriptionBanner";
import {
  LESSON_TYPE_LABEL,
  LESSON_TYPES,
  ROLE_LABEL,
  TIME_SLOTS,
  WEEK_VARIANTS,
  WEEK_VARIANT_LABEL,
  type CreateChangeRequestPayload,
  type LessonType,
  type ScheduleChangeRequest,
  type ScheduleEntry,
  type TimeSlot,
  type WeekVariant
} from "../types";
import { logoutSession } from "../api/auth";
import { getScheduleDayIndex, getWeekVariantForDate } from "../utils/dateHelpers";

interface TeacherLesson {
  id: string;
  scheduleId: number;
  groupId: string;
  subject: string;
  classroom: string;
  comment?: string | null;
  lessonType: LessonType;
  weekType: WeekVariant;
  dayOfWeek: number;
  timeSlot: TimeSlot;
  subgroupName?: string;
}

const DAY_OPTIONS: Array<{ value: number; label: string; short: string }> = [
  { value: 0, label: "Понеділок", short: "Пн" },
  { value: 1, label: "Вівторок", short: "Вт" },
  { value: 2, label: "Середа", short: "Ср" },
  { value: 3, label: "Четвер", short: "Чт" },
  { value: 4, label: "П’ятниця", short: "Пт" }
];

const STATUS_LABEL: Record<ScheduleChangeRequest["status"], string> = {
  pending: "Очікує",
  approved: "Схвалено",
  rejected: "Відхилено"
};

type RequestFormState = {
  classroom: string;
  dayOfWeek: number;
  timeSlot: TimeSlot;
  weekType: WeekVariant;
  lessonType: LessonType;
  note: string;
  stream?: string;
};

const DEFAULT_REQUEST_FORM: RequestFormState = {
  classroom: "",
  dayOfWeek: DAY_OPTIONS[0]?.value ?? 0,
  timeSlot: TIME_SLOTS[0],
  weekType: WEEK_VARIANTS[0],
  lessonType: LESSON_TYPES[0],
  note: ""
};

const getTimeSlotOrder = (slot: TimeSlot): number => {
  const index = TIME_SLOTS.indexOf(slot);
  return index >= 0 ? index : TIME_SLOTS.length;
};

const flattenTeacherLessons = (entries: ScheduleEntry[], teacherId?: string): TeacherLesson[] => {
  const lessons: TeacherLesson[] = [];

  entries.forEach((entry) => {
    if (!entry.id) {
      return;
    }

    const relevantSubgroups =
      entry.subgroups?.filter((subgroup) => !teacherId || subgroup.teacherId === teacherId) ?? [];

    if (relevantSubgroups.length > 0) {
      relevantSubgroups.forEach((subgroup, index) => {
        lessons.push({
          id: `${entry.id}-sub-${index}`,
          scheduleId: entry.id!,
          groupId: entry.groupId,
          subject: subgroup.subject,
          classroom: subgroup.classroom,
          comment: entry.comment ?? null,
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
        scheduleId: entry.id!,
        groupId: entry.groupId,
        subject: entry.subject,
        classroom: entry.classroom,
        comment: entry.comment ?? null,
        lessonType: entry.lessonType,
        weekType: entry.weekType,
        dayOfWeek: entry.dayOfWeek,
        timeSlot: entry.timeSlot
      });
    }
  });

  return lessons;
};

const formatDateTime = (value: string | null): string => {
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

const getSubgroupClassroom = (request: ScheduleChangeRequest): string | undefined => {
  if (!request.subgroupName) {
    return request.originalEntry.classroom;
  }
  const subgroup = request.originalEntry.subgroups?.find(
    (item) => item.name === request.subgroupName
  );
  return subgroup?.classroom ?? request.originalEntry.classroom;
};

const getSubgroupLessonType = (request: ScheduleChangeRequest): LessonType => {
  if (!request.subgroupName) {
    return request.originalEntry.lessonType;
  }
  const subgroup = request.originalEntry.subgroups?.find(
    (item) => item.name === request.subgroupName
  );
  return subgroup?.lessonType ?? request.originalEntry.lessonType;
};

const TeacherSchedulePage = () => {
  const navigate = useNavigate();
  const { user, clearAuth, sessionToken } = useAuthStore();
  const [entries, setEntries] = useState<ScheduleEntry[]>([]);
  const [changeRequests, setChangeRequests] = useState<ScheduleChangeRequest[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [requestsLoading, setRequestsLoading] = useState(false);
  const [requestsError, setRequestsError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"schedule" | "requests">("schedule");
  const [viewMode, setViewMode] = useState<"day" | "week">("day");
  const [selectedWeekType, setSelectedWeekType] = useState<WeekVariant>(WEEK_VARIANTS[0]);
  const [selectedDay, setSelectedDay] = useState<number>(DAY_OPTIONS[0]?.value ?? 0);
  const [initialized, setInitialized] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [requestsOpen, setRequestsOpen] = useState<boolean>(false);

  const [requestModalOpen, setRequestModalOpen] = useState(false);
  const [requestLesson, setRequestLesson] = useState<TeacherLesson | null>(null);
  const [requestForm, setRequestForm] = useState<RequestFormState>({
    ...DEFAULT_REQUEST_FORM
  });
  const [requestStream, setRequestStream] = useState<string>("");
  const [requestError, setRequestError] = useState<string | null>(null);
  const [requestSubmitting, setRequestSubmitting] = useState(false);
  const [requestIsRemoval, setRequestIsRemoval] = useState<boolean>(false);
  const [commentDraftBySchedule, setCommentDraftBySchedule] = useState<Record<number, string>>({});
  const [commentSavingScheduleId, setCommentSavingScheduleId] = useState<number | null>(null);
  const [commentError, setCommentError] = useState<string | null>(null);
  // panel replaced by tab view

  const loadSchedule = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchTeacherSchedule();
      setInitialized(false);
      setEntries(data);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Не вдалося завантажити розклад";
      setError(message);
    } finally {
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
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Не вдалося завантажити запити";
      setRequestsError(message);
    } finally {
      setRequestsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSchedule();
    void loadChangeRequests();
  }, [loadSchedule, loadChangeRequests]);

  const teacherId = user?.username;

  const lessons = useMemo(() => {
    const flattened = flattenTeacherLessons(entries, teacherId);
    return flattened.sort((a, b) => {
      const weekDiff =
        WEEK_VARIANTS.indexOf(a.weekType) - WEEK_VARIANTS.indexOf(b.weekType);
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
    const record = {} as Record<WeekVariant, TeacherLesson[]>;
    WEEK_VARIANTS.forEach((variant) => {
      record[variant] = [];
    });
    lessons.forEach((lesson) => {
      record[lesson.weekType].push(lesson);
    });
    return record;
  }, [lessons]);

  useEffect(() => {
    setCommentDraftBySchedule((prev) => {
      const next: Record<number, string> = {};
      lessons.forEach((lesson) => {
        if (next[lesson.scheduleId] !== undefined) {
          return;
        }
        next[lesson.scheduleId] =
          prev[lesson.scheduleId] !== undefined
            ? prev[lesson.scheduleId]
            : lesson.comment ?? "";
      });
      return next;
    });
  }, [lessons]);

  useEffect(() => {
    if (initialized) {
      return;
    }
    if (lessons.length === 0) {
      return;
    }

    const today = new Date();
    const currentVariant = getWeekVariantForDate(today);
    const currentDayIndex = getScheduleDayIndex(today);

    let resolvedWeekType = currentVariant;
    if (!lessons.some((lesson) => lesson.weekType === currentVariant)) {
      const variantWithLessons = WEEK_VARIANTS.find((variant) =>
        lessons.some((lesson) => lesson.weekType === variant)
      );
      if (variantWithLessons) {
        resolvedWeekType = variantWithLessons;
      }
    }

    const lessonsForWeek = lessons.filter((lesson) => lesson.weekType === resolvedWeekType);
    let resolvedDay = lessons[0].dayOfWeek;

    if (lessonsForWeek.length > 0) {
      if (currentDayIndex !== null) {
        const hasToday = lessonsForWeek.some((lesson) => lesson.dayOfWeek === currentDayIndex);
        if (hasToday) {
          resolvedDay = currentDayIndex;
        } else {
          resolvedDay = lessonsForWeek.reduce(
            (min, lesson) => (lesson.dayOfWeek < min ? lesson.dayOfWeek : min),
            lessonsForWeek[0].dayOfWeek
          );
        }
      } else {
        resolvedDay = lessonsForWeek.reduce(
          (min, lesson) => (lesson.dayOfWeek < min ? lesson.dayOfWeek : min),
          lessonsForWeek[0].dayOfWeek
        );
      }
    }

    setSelectedWeekType(resolvedWeekType);
    setSelectedDay(resolvedDay);
    setInitialized(true);
  }, [initialized, lessons]);

  useEffect(() => {
    const weekLessons = lessonsByWeek[selectedWeekType] ?? [];
    if (weekLessons.length === 0) {
      return;
    }
    const exists = weekLessons.some((lesson) => lesson.dayOfWeek === selectedDay);
    if (!exists) {
      const minDay = weekLessons.reduce(
        (min, lesson) => (lesson.dayOfWeek < min ? lesson.dayOfWeek : min),
        weekLessons[0].dayOfWeek
      );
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
    const map = new Map<string, TeacherLesson[]>();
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

  const handleSignOut = async () => {
    if (sessionToken) {
      try {
        await logoutSession(sessionToken);
      } catch (err) {
        // ignore failures during logout
      }
    }
    clearAuth();
    navigate("/", { replace: true });
  };

  const handleRefresh = () => {
    void loadSchedule();
    void loadChangeRequests();
  };

  const openRequestModal = (lesson: TeacherLesson, removal = false) => {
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

  const handleRequestChange = <T extends keyof RequestFormState>(
    field: T,
    value: RequestFormState[T]
  ) => {
    setRequestForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleSubmitRequest = async (event: FormEvent) => {
    event.preventDefault();
    if (!requestLesson) {
      return;
    }

    setRequestError(null);

    const trimmedClassroom = requestForm.classroom.trim();
    const trimmedNote = requestForm.note.trim();

    if (requestIsRemoval && !trimmedNote) {
      setRequestError("Додайте коментар, щоб пояснити причину зняття пари.");
      return;
    }

    const changes: CreateChangeRequestPayload["changes"] = {};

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
      const payload: CreateChangeRequestPayload = {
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
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Не вдалося створити запит";
      setRequestError(message);
    } finally {
      setRequestSubmitting(false);
    }
  };

  const handleCommentChange = (scheduleId: number, value: string) => {
    setCommentDraftBySchedule((prev) => ({ ...prev, [scheduleId]: value }));
  };

  const handleSaveComment = async (lesson: TeacherLesson) => {
    const scheduleId = lesson.scheduleId;
    const nextCommentRaw = commentDraftBySchedule[scheduleId] ?? "";

    setCommentError(null);
    if (nextCommentRaw.trim().length > 1000) {
      setCommentError("Коментар не може перевищувати 1000 символів.");
      return;
    }

    setCommentSavingScheduleId(scheduleId);
    try {
      const updated = await updateTeacherLessonComment(scheduleId, {
        comment: nextCommentRaw.trim() ? nextCommentRaw : null
      });
      setEntries((prev) => prev.map((entry) => (entry.id === updated.id ? updated : entry)));
      setCommentDraftBySchedule((prev) => ({
        ...prev,
        [scheduleId]: updated.comment ?? ""
      }));
      setStatusMessage("Коментар до пари збережено.");
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Не вдалося зберегти коментар";
      setCommentError(message);
    } finally {
      setCommentSavingScheduleId(null);
    }
  };

  const renderLessonDetails = (lesson: TeacherLesson) => {
    const slotIndex = getTimeSlotOrder(lesson.timeSlot) + 1;
    return (
      <div className="teacher-lesson-card" key={lesson.id}>
        <header className="teacher-lesson-card__header">
          <span className="teacher-lesson-card__pair">{`${slotIndex} пара — ${lesson.timeSlot}`}</span>
          <span className="teacher-lesson-card__group">
            {lesson.groupId}
            {lesson.subgroupName ? ` (${lesson.subgroupName})` : ""}
          </span>
        </header>
        <div className="teacher-lesson-card__body">
          <h3>{lesson.subject}</h3>
          <p>{LESSON_TYPE_LABEL[lesson.lessonType]}</p>
          <p>Аудиторія: {lesson.classroom}</p>
          <label className="teacher-lesson-card__comment-label">
            Коментар для студентів
            <textarea
              value={commentDraftBySchedule[lesson.scheduleId] ?? ""}
              onChange={(event) => handleCommentChange(lesson.scheduleId, event.target.value)}
              rows={3}
              placeholder="Наприклад: принести лабораторний зошит"
            />
          </label>
        </div>
        <div className="teacher-lesson-card__actions">
          <button
            className="btn btn--primary"
            onClick={() => void handleSaveComment(lesson)}
            disabled={commentSavingScheduleId === lesson.scheduleId}
          >
            {commentSavingScheduleId === lesson.scheduleId ? "Збереження..." : "Зберегти коментар"}
          </button>
          <button className="btn btn--secondary" onClick={() => openRequestModal(lesson, false)}>Запропонувати зміну</button>
          <button className="btn btn--danger" onClick={() => openRequestModal(lesson, true)}>Зняти пару</button>
        </div>
      </div>
    );
  };

  const buildChangeList = (request: ScheduleChangeRequest) => {
    const changes: Array<{ label: string; from: string; to: string }> = [];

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

  return (
    <div className="teacher-page">
      <header className="teacher-header">
        <div>
          <h1>Мій розклад</h1>
          {user && (
            <p>
              {user.username} — {ROLE_LABEL[user.role]}
            </p>
          )}
        </div>
        <div className="teacher-header__actions">
          {/* Tabs temporarily removed; keep controls minimal for now */}
          <button className="btn btn--secondary" onClick={handleRefresh} disabled={loading || requestsLoading}>
            Оновити
          </button>
          <button className="btn btn--ghost" onClick={() => void handleSignOut()}>
            Вийти
          </button>
        </div>
      </header>

      {user && (
        <PushSubscriptionBanner mode="teacher" teacherId={user.username} />
      )}

  {statusMessage && <p className="status-message">{statusMessage}</p>}
  {commentError && <p className="error-message">{commentError}</p>}

      <section className="teacher-controls">
        <div className="teacher-controls__group">
          <span>Перегляд</span>
          <div className="teacher-view-toggle">
            <button
              className={viewMode === "day" ? "active" : ""}
              onClick={() => setViewMode("day")}
            >
              День
            </button>
            <button
              className={viewMode === "week" ? "active" : ""}
              onClick={() => setViewMode("week")}
            >
              Тиждень
            </button>
          </div>
        </div>
        <div className="teacher-controls__group">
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
        {viewMode === "day" && (
          <div className="teacher-controls__group">
            <span>День</span>
            <div className="teacher-day-toggle">
              {DAY_OPTIONS.map((day) => (
                <button
                  key={day.value}
                  className={day.value === selectedDay ? "active" : ""}
                  onClick={() => setSelectedDay(day.value)}
                >
                  {day.short}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      {loading && <p>Завантаження розкладу...</p>}
  {/* show schedule-related errors only in schedule tab */}
  {activeTab === "schedule" && error && <p className="error-message">{error}</p>}

      {!loading && !error && (
        <section className="teacher-schedule">
          {lessons.length === 0 ? (
            <p className="teacher-empty">Для вас немає запланованих занять.</p>
          ) : viewMode === "day" ? (
            <div className="teacher-day-view">
              <header className="teacher-day-view__header">
                <h2>
                  {selectedDayLabel} — {WEEK_VARIANT_LABEL[selectedWeekType]}
                </h2>
                <span>{selectedDayShort}</span>
              </header>
              {dailyLessons.length === 0 ? (
                <p className="teacher-empty">У цей день немає занять.</p>
              ) : (
                <div className="teacher-lesson-list">
                  {dailyLessons.map((lesson) => renderLessonDetails(lesson))}
                </div>
              )}
            </div>
          ) : (
            <div className="teacher-week-view">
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
                      <td className="teacher-week-view__time">
                        <span>{index + 1} пара</span>
                        <span>{slot}</span>
                      </td>
                      {DAY_OPTIONS.map((day) => {
                        const key = `${day.value}-${slot}`;
                        const cellLessons = weeklyMatrix.get(key) ?? [];
                        return (
                          <td key={key}>
                            {cellLessons.length === 0 ? (
                              <span className="teacher-week-view__empty">—</span>
                            ) : (
                              cellLessons.map((lesson) => (
                                <div key={lesson.id} className="teacher-week-view__lesson">
                                  <strong>{lesson.subject}</strong>
                                  <span>{lesson.groupId}</span>
                                  {lesson.subgroupName && <span>({lesson.subgroupName})</span>}
                                  <span>{LESSON_TYPE_LABEL[lesson.lessonType]}</span>
                                  <span>Ауд. {lesson.classroom}</span>
                                  {lesson.comment && <span>Коментар: {lesson.comment}</span>}
                                </div>
                              ))
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Collapsible history of teacher's change requests placed under the schedule */}
      <section className="teacher-request-panel">
        <button
          className={`btn btn--ghost teacher-request-toggle ${requestsOpen ? "open" : ""}`}
          onClick={() => setRequestsOpen((v) => !v)}
          aria-expanded={requestsOpen}
        >
          <span className="toggle-label">Історія змін</span>
          <span className="toggle-count">{changeRequests.length}</span>
          <span className="toggle-arrow" aria-hidden />
        </button>

        <div className={`teacher-request-panel__body ${requestsOpen ? "open" : ""}`}>
          {requestsLoading && <p>Завантаження запитів...</p>}
          {requestsError && <p className="error-message">{requestsError}</p>}

          {!requestsLoading && !requestsError && changeRequests.length === 0 && (
            <p className="teacher-empty">Запитів поки немає.</p>
          )}

          {!requestsLoading && !requestsError && changeRequests.length > 0 && (
            <div className="teacher-request-list">
              {changeRequests.map((request) => {
                const changes = buildChangeList(request);
                const originalSubgroup = request.subgroupName
                  ? request.originalEntry.subgroups?.find((item) => item.name === request.subgroupName)
                  : undefined;
                return (
                  <article key={request.id} className="teacher-request-card">
                    <header className="teacher-request-card__header">
                      <div>
                        <h3>
                          {request.originalEntry.subject} — {request.originalEntry.groupId}
                          {request.subgroupName ? ` (${request.subgroupName})` : ""}
                        </h3>
                        <span className="teacher-request-card__meta">Створено: {formatDateTime(request.createdAt)}</span>
                      </div>
                      <span className={`teacher-request-status status-${request.status}`}>{STATUS_LABEL[request.status]}</span>
                    </header>
                    <div className="teacher-request-card__body">
                      {changes.length > 0 && (
                        <ul className="teacher-request-changes">
                          {changes.map((change) => (
                            <li key={change.label}>
                              <strong>{change.label}</strong>
                              <span>
                                {change.from} → {change.to}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                      {request.note && (
                        <p className="teacher-request-note">
                          <strong>Коментар викладача:</strong> {request.note}
                        </p>
                      )}
                      {request.status !== "pending" && (
                        <div className="teacher-request-resolution">
                          <p>Оновлено: {formatDateTime(request.resolvedAt)}{request.resolvedBy ? ` — ${request.resolvedBy}` : ""}</p>
                          {request.resolutionNote && (
                            <p><strong>Коментар деканату:</strong> {request.resolutionNote}</p>
                          )}
                        </div>
                      )}
                      {request.status === "pending" && originalSubgroup && (
                        <p className="teacher-request-hint">Поточна аудиторія: {originalSubgroup.classroom}</p>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {requestModalOpen && requestLesson && (
        <div className="modal-overlay" role="dialog" aria-modal="true">
          <div className="modal">
            <h2>{requestIsRemoval ? "Запит на зняття пари" : "Запропонувати зміну"}</h2>
            <p className="modal-subtitle">
              {requestLesson.subject} — {requestLesson.groupId}
              {requestLesson.subgroupName ? ` (${requestLesson.subgroupName})` : ""}
            </p>
            <form className="modal-form" onSubmit={handleSubmitRequest}>
              {!requestIsRemoval && (
                <>
                  <label>
                    Аудиторія
                    <input
                      type="text"
                      value={requestForm.classroom}
                      onChange={(event) => handleRequestChange("classroom", event.target.value)}
                    />
                  </label>
                  <label>
                    День
                    <select
                      value={requestForm.dayOfWeek}
                      onChange={(event) => handleRequestChange("dayOfWeek", Number(event.target.value))}
                    >
                      {DAY_OPTIONS.map((day) => (
                        <option key={day.value} value={day.value}>
                          {day.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Пара
                    <select
                      value={requestForm.timeSlot}
                      onChange={(event) => handleRequestChange("timeSlot", event.target.value as TimeSlot)}
                    >
                      {TIME_SLOTS.map((slot) => (
                        <option key={slot} value={slot}>
                          {slot}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Тиждень
                    <select
                      value={requestForm.weekType}
                      onChange={(event) => handleRequestChange("weekType", event.target.value as WeekVariant)}
                    >
                      {WEEK_VARIANTS.map((variant) => (
                        <option key={variant} value={variant}>
                          {WEEK_VARIANT_LABEL[variant]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Тип заняття
                    <select
                      value={requestForm.lessonType}
                      onChange={(event) => handleRequestChange("lessonType", event.target.value as LessonType)}
                    >
                      {LESSON_TYPES.map((type) => (
                        <option key={type} value={type}>
                          {LESSON_TYPE_LABEL[type]}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}
              <label>
                {requestIsRemoval ? "Коментар щодо зняття" : "Коментар для деканату"}
                <textarea
                  value={requestForm.note}
                  onChange={(event) => handleRequestChange("note", event.target.value)}
                  rows={requestIsRemoval ? 5 : 3}
                  placeholder={requestIsRemoval ? "Опишіть, чому потрібно зняти пару" : "Опишіть причину змін"}
                />
              </label>
              {requestIsRemoval && (
                <p className="form-hint">Цей запит надійде до деканату без запропонованих змін, лише з вашим коментарем.</p>
              )}
              {requestError && <p className="error-message">{requestError}</p>}
              <div className="modal-actions">
                <button type="submit" className={requestIsRemoval ? "btn btn--danger" : "btn btn--primary"} disabled={requestSubmitting}>
                  {requestSubmitting ? "Надсилання..." : requestIsRemoval ? "Надіслати запит на зняття" : "Надіслати запит"}
                </button>
                <button type="button" className="btn btn--ghost" onClick={closeRequestModal}>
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

export default TeacherSchedulePage;
