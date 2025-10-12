import { FormEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import type {
  AcademicGroup,
  GroupSubgroupDefinition,
  LessonType,
  ScheduleApplyMode,
  ScheduleConflict,
  ScheduleEntry,
  SchedulePayload,
  ScheduleSubgroup,
  Subject,
  TeacherSummary,
  TimeSlot,
  WeekVariant
} from "../types";
import {
  LESSON_TYPE_LABEL,
  LESSON_TYPES,
  TIME_SLOTS,
  WEEK_VARIANT_LABEL,
  WEEK_VARIANTS
} from "../types";
import { fetchGroupSubgroups } from "../api/schedule";
import { fetchGroups, fetchSubjects, searchTeachers } from "../api/meta";
import { describeScheduleConflict } from "../utils/conflicts";

interface ScheduleFormProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (
    payload: SchedulePayload,
    id: number | undefined,
    mode: ScheduleApplyMode
  ) => Promise<void> | void;
  initialData?: ScheduleEntry;
  errorMessage?: string | null;
  conflicts?: ScheduleConflict[] | null;
  allGroups?: AcademicGroup[];
  currentUserRole?: string | null;
}

const dayOptions = [
  { value: 0, label: "Понеділок" },
  { value: 1, label: "Вівторок" },
  { value: 2, label: "Середа" },
  { value: 3, label: "Четвер" },
  { value: 4, label: "П'ятниця" }
];

const timeSlotOptions = TIME_SLOTS.map((value, index) => ({
  value,
  label: `${index + 1} пара — ${value}`
}));

const weekVariantOptions = WEEK_VARIANTS.map((value) => ({
  value,
  label: WEEK_VARIANT_LABEL[value]
}));

const lessonTypeOptions = LESSON_TYPES.map((value) => ({
  value,
  label: LESSON_TYPE_LABEL[value]
}));

const TEACHER_THROTTLE_MS = 400;

const defaultState: SchedulePayload = {
  groupId: "",
  subject: "",
  teacherId: "",
  classroom: "",
  dayOfWeek: 0,
  timeSlot: TIME_SLOTS[0],
  weekType: WEEK_VARIANTS[0],
  lessonType: LESSON_TYPES[0],
  subgroups: null
};

type ScheduleSubgroupFormState = Omit<ScheduleSubgroup, "isActive"> & {
  isActive?: boolean | null;
};

const createSubgroupTemplates = (
  payload: SchedulePayload,
  definitions: GroupSubgroupDefinition[],
  existing?: Array<ScheduleSubgroupFormState | ScheduleSubgroup> | null
): ScheduleSubgroupFormState[] => {
  const existingList = existing ?? undefined;
  const existingByName = new Map<string, ScheduleSubgroupFormState>();

  if (existingList) {
    existingList.forEach((item) => {
      if (item && typeof item === "object" && "name" in item && typeof item.name === "string") {
        existingByName.set(item.name, item as ScheduleSubgroupFormState);
      }
    });
  }

  const hasExistingData = existingByName.size > 0;

  return definitions.map((definition, index) => {
    const defaultLessonType = LESSON_TYPES[Math.min(index, LESSON_TYPES.length - 1)];
    const existingItem =
      existingByName.get(definition.name) ??
      (existingList && existingList[index] && existingList[index]!.name === definition.name
        ? (existingList[index] as ScheduleSubgroupFormState)
        : undefined);

    const lessonType =
      existingItem?.lessonType ?? (index === 0 ? payload.lessonType : defaultLessonType);

    return {
      name: definition.name,
      subject: existingItem?.subject ?? (index === 0 ? payload.subject : ""),
      teacherId: existingItem?.teacherId ?? (index === 0 ? payload.teacherId : ""),
      classroom: existingItem?.classroom ?? (index === 0 ? payload.classroom : ""),
      lessonType,
      isActive:
        existingItem !== undefined
          ? existingItem.isActive !== false
          : hasExistingData
          ? false
          : true
    } satisfies ScheduleSubgroupFormState;
  });
};

const ScheduleForm = ({
  isOpen,
  onClose,
  onSubmit,
  initialData,
  errorMessage,
  conflicts
}: ScheduleFormProps) => {
  const [formState, setFormState] = useState<SchedulePayload>({ ...defaultState });
  const [isSplit, setIsSplit] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [subgroupOptions, setSubgroupOptions] = useState<GroupSubgroupDefinition[]>([]);
  const [isLoadingSubgroups, setIsLoadingSubgroups] = useState(false);
  const [subgroupError, setSubgroupError] = useState<string | null>(null);
  const [groupOptions, setGroupOptions] = useState<AcademicGroup[]>([]);
  const [allowOverlap, setAllowOverlap] = useState<boolean>(false);
  const [isStreamLecture, setIsStreamLecture] = useState<boolean>(false);
  const [subjectOptions, setSubjectOptions] = useState<Subject[]>([]);
  const [teacherOptions, setTeacherOptions] = useState<TeacherSummary[]>([]);
  const groupListId = `${useId()}-groups`;
  const subjectListId = `${useId()}-subjects`;
  const teacherListId = `${useId()}-teachers`;
  const teacherThrottleRef = useRef<{
    timeoutId: ReturnType<typeof setTimeout> | null;
    lastCall: number;
    pending: string | null;
  }>({ timeoutId: null, lastCall: 0, pending: null });
  const lastTeacherQueryRef = useRef<string>("");
  const teacherValueRef = useRef(formState.teacherId);
  const resolveSubjectLessonType = useCallback(
    (subjectName: string): LessonType | undefined => {
      const normalized = subjectName.trim().toLowerCase();
      if (!normalized) {
        return undefined;
      }
      const match = subjectOptions.find(
        (subject) => subject.name.toLowerCase() === normalized
      );
      return match?.defaultLessonType;
    },
    [subjectOptions]
  );

  const fetchTeacherOptions = useCallback(
    async (query: string) => {
      const normalized = query.trim();
      lastTeacherQueryRef.current = normalized;
      try {
        const data = await searchTeachers(normalized);
        if (lastTeacherQueryRef.current === normalized) {
          setTeacherOptions(data);
        }
      } catch (error) {
        console.error("Teacher lookup failed", error);
      }
    },
    []
  );

  const queueTeacherFetch = useCallback(
    (query: string) => {
      const state = teacherThrottleRef.current;
      state.pending = query;
      const now = Date.now();
      const remaining = TEACHER_THROTTLE_MS - (now - state.lastCall);

      const invoke = () => {
        state.lastCall = Date.now();
        const pendingQuery = state.pending ?? "";
        state.pending = null;
        state.timeoutId = null;
        void fetchTeacherOptions(pendingQuery);
      };

      if (remaining <= 0) {
        if (state.timeoutId) {
          clearTimeout(state.timeoutId);
          state.timeoutId = null;
        }
        invoke();
      } else if (!state.timeoutId) {
        state.timeoutId = setTimeout(invoke, remaining);
      }
    },
    [fetchTeacherOptions]
  );

  const handleSubjectInput = useCallback(
    (value: string) => {
      const defaultType = resolveSubjectLessonType(value);
      const trimmed = value.trim();
      if (trimmed.length > 0) {
        const normalized = trimmed.toLowerCase();
        setSubjectOptions((prev) => {
          if (prev.some((subject) => subject.name.toLowerCase() === normalized)) {
            return prev;
          }
          const lessonType = defaultType ?? formState.lessonType;
          return [...prev, { name: trimmed, defaultLessonType: lessonType }];
        });
      }

      setFormState((prev) => ({
        ...prev,
        subject: value,
        ...(defaultType ? { lessonType: defaultType } : {})
      }));
    },
    [formState.lessonType, resolveSubjectLessonType]
  );

  const handleTeacherInput = useCallback(
    (value: string) => {
      setFormState((prev) => ({
        ...prev,
        teacherId: value
      }));
      queueTeacherFetch(value);
    },
    [queueTeacherFetch]
  );

  useEffect(() => {
    if (initialData) {
      const { id: _id, ...rest } = initialData;
      const hasInitialSubgroups = Boolean(initialData.subgroups && initialData.subgroups.length > 0);
      setFormState({
        ...defaultState,
        ...rest,
        lessonType: rest.lessonType ?? defaultState.lessonType,
        subgroups: hasInitialSubgroups
          ? initialData.subgroups?.map((subgroup, index) => ({
              ...subgroup,
              lessonType:
                subgroup.lessonType ?? LESSON_TYPES[Math.min(index, LESSON_TYPES.length - 1)],
              isActive: true
            })) ?? null
          : null
      });
      setIsSplit(hasInitialSubgroups);
  setAllowOverlap(Boolean((initialData as any).allowClassroomOverlap));
  setIsStreamLecture(Boolean((initialData as any).isStreamLecture));
      queueTeacherFetch(rest.teacherId ?? "");
    } else {
      setFormState({ ...defaultState });
      setIsSplit(false);
      queueTeacherFetch("");
    }
  }, [initialData, queueTeacherFetch]);

  useEffect(() => {
    teacherValueRef.current = formState.teacherId;
  }, [formState.teacherId]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    let cancelled = false;

    const loadMetadata = async () => {
      try {
        const [groups, subjects] = await Promise.all([fetchGroups(), fetchSubjects()]);
        if (!cancelled) {
          // if host provided pre-fetched groups via props, merge them
          const provided = (ScheduleForm as any).props?.allGroups ?? [];
          setGroupOptions(provided && provided.length > 0 ? provided : groups);
          setSubjectOptions(subjects);
        }
      } catch (error) {
        console.error("Metadata load failed", error);
      }
    };

    void loadMetadata();

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      queueTeacherFetch(teacherValueRef.current);
    } else {
      setTeacherOptions([]);
    }
  }, [isOpen, queueTeacherFetch]);

  useEffect(() => {
    return () => {
      const timeoutId = teacherThrottleRef.current.timeoutId;
      if (timeoutId) {
        clearTimeout(timeoutId);
      }
    };
  }, []);

  useEffect(() => {
    const groupId = formState.groupId.trim();

    if (!groupId) {
      setSubgroupOptions([]);
      setSubgroupError(null);
      setIsSplit(false);
      setFormState((prev) => ({ ...prev, subgroups: null }));
      return;
    }

    let cancelled = false;
    setIsLoadingSubgroups(true);
  setSubgroupError(null);

    fetchGroupSubgroups(groupId)
      .then((definitions) => {
        if (cancelled) {
          return;
        }

        setSubgroupOptions(definitions);

        if (definitions.length === 0) {
          setSubgroupError("Для цієї групи не налаштовано підгрупи.");
          setIsSplit(false);
          setFormState((prev) => ({ ...prev, subgroups: null }));
        } else {
          setSubgroupError(null);
          if (isSplit) {
            setFormState((prev) => {
              const nextSubgroups = createSubgroupTemplates(prev, definitions, prev.subgroups);
              const primary = nextSubgroups[0];
              return {
                ...prev,
                lessonType: primary?.lessonType ?? prev.lessonType,
                subgroups: nextSubgroups
              };
            });
          }
        }
      })
      .catch(() => {
        if (cancelled) {
          return;
        }
        setSubgroupOptions([]);
        setSubgroupError("Не вдалося завантажити підгрупи");
        setIsSplit(false);
        setFormState((prev) => ({ ...prev, subgroups: null }));
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingSubgroups(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [formState.groupId, isSplit]);

  if (!isOpen) {
    return null;
  }

  const handleSplitToggle = (checked: boolean) => {
    if (checked) {
      if (subgroupOptions.length === 0) {
        setSubgroupError("Для цієї групи не знайдено підгруп, неможливо розділити.");
        return;
      }

      setSubgroupError(null);
      setIsSplit(true);
      setFormState((prev) => {
        const nextSubgroups = createSubgroupTemplates(prev, subgroupOptions, prev.subgroups);
        const primary = nextSubgroups[0];

        return {
          ...prev,
          subject: primary.subject,
          teacherId: primary.teacherId,
          classroom: primary.classroom,
          lessonType: primary.lessonType,
          subgroups: nextSubgroups
        };
      });
    } else {
      setIsSplit(false);
      setFormState((prev) => ({ ...prev, subgroups: null }));
    }
  };

  const handleSubgroupChange = <K extends keyof ScheduleSubgroup>(
    index: number,
    key: K,
    value: ScheduleSubgroup[K]
  ) => {
    if (key === "subject" && typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed.length > 0) {
        const normalized = trimmed.toLowerCase();
        setSubjectOptions((prev) => {
          if (prev.some((subject) => subject.name.toLowerCase() === normalized)) {
            return prev;
          }
          return [...prev, { name: trimmed, defaultLessonType: formState.lessonType }];
        });
      }
    }

    setFormState((prev) => {
      if (!prev.subgroups) {
        return prev;
      }

      let appliedSubjectLessonType: LessonType | undefined;
      const nextSubgroups = prev.subgroups.map((item, itemIndex) => {
        if (itemIndex !== index) {
          return item;
        }
        const updated: ScheduleSubgroupFormState = { ...item, [key]: value };
        if (key === "subject") {
          const defaultType = resolveSubjectLessonType(value as string);
          if (defaultType) {
            updated.lessonType = defaultType;
            if (itemIndex === 0) {
              appliedSubjectLessonType = defaultType;
            }
          }
        }
        return updated;
      });

      const baseUpdates: Partial<SchedulePayload> = {};
      if (index === 0) {
        if (key === "subject") baseUpdates.subject = value as string;
        if (key === "teacherId") baseUpdates.teacherId = value as string;
        if (key === "classroom") baseUpdates.classroom = value as string;
        if (key === "lessonType") baseUpdates.lessonType = value as LessonType;
        if (appliedSubjectLessonType) baseUpdates.lessonType = appliedSubjectLessonType;
      }

      return {
        ...prev,
        ...baseUpdates,
        subgroups: nextSubgroups
      };
    });
  };

  const handleSubgroupActiveToggle = (index: number, active: boolean) => {
    setFormState((prev) => {
      if (!prev.subgroups) {
        return prev;
      }

      const nextSubgroups = prev.subgroups.map((item, itemIndex) =>
        itemIndex === index
          ? {
              ...item,
              isActive: active
            }
          : item
      );

      return {
        ...prev,
        subgroups: nextSubgroups
      };
    });

    if (active) {
      setSubgroupError(null);
    }
  };

  const buildPayload = (
    resolvedSubgroups?: ScheduleSubgroupFormState[] | null
  ): SchedulePayload => {
    const resolved =
      isSplit && subgroupOptions.length > 0
        ? resolvedSubgroups ?? formState.subgroups ?? createSubgroupTemplates(formState, subgroupOptions)
        : null;

    const activeSubgroups = resolved
      ? resolved
          .filter((item) => item.isActive !== false)
          .map(({ isActive, ...rest }) => rest)
      : null;

    const primary = activeSubgroups?.[0];

    return {
      ...formState,
      subject: primary ? primary.subject : formState.subject,
      teacherId: primary ? primary.teacherId : formState.teacherId,
      classroom: primary ? primary.classroom : formState.classroom,
      lessonType: primary ? primary.lessonType : formState.lessonType,
      subgroups: isSplit ? activeSubgroups : null,
      allowClassroomOverlap: allowOverlap ? true : undefined,
      isStreamLecture: isStreamLecture ? true : undefined
    };
  };

  const submit = async (mode: ScheduleApplyMode) => {
    if (isSubmitting) {
      return;
    }

    let resolvedSubgroups: ScheduleSubgroupFormState[] | null = null;

    if (isSplit && subgroupOptions.length > 0) {
      const nextSubgroups = createSubgroupTemplates(formState, subgroupOptions, formState.subgroups);

      if (!formState.subgroups || formState.subgroups.length !== nextSubgroups.length) {
        setFormState((prev) => ({
          ...prev,
          lessonType: nextSubgroups[0]?.lessonType ?? prev.lessonType,
          subgroups: nextSubgroups
        }));
        setSubgroupError(null);
        return;
      }

      const activeCount = nextSubgroups.filter((item) => item.isActive !== false).length;
      if (activeCount === 0) {
        setSubgroupError("Щонайменше одна підгрупа має мати заняття.");
        return;
      }

      resolvedSubgroups = nextSubgroups;
      setSubgroupError(null);
    }

    const payload = buildPayload(resolvedSubgroups);

    setIsSubmitting(true);
    try {
      await onSubmit(payload, initialData?.id, mode);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleFormSubmit = (event: FormEvent) => {
    event.preventDefault();
    void submit("current");
  };

  const subgroupValues: ScheduleSubgroupFormState[] =
    isSplit && subgroupOptions.length > 0
      ? createSubgroupTemplates(formState, subgroupOptions, formState.subgroups)
      : [];

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true">
      <div className="modal">
        <div className="modal-header">
          <h2>{initialData ? "Редагувати пару" : "Нова пара"}</h2>
          <button className="btn btn--ghost" onClick={onClose} aria-label="Закрити">
            ✕
          </button>
        </div>

        <datalist id={groupListId}>
          {groupOptions.map((group) => (
            <option value={group.code} label={group.displayName} key={group.code} />
          ))}
        </datalist>

        <datalist id={subjectListId}>
          {subjectOptions.map((subject) => (
            <option value={subject.name} key={subject.name} />
          ))}
        </datalist>

        <datalist id={teacherListId}>
          {teacherOptions.map((teacher) => (
            <option
              value={teacher.username}
              label={
                teacher.fullName
                  ? `${teacher.fullName} (${teacher.username})`
                  : teacher.username
              }
              key={teacher.username}
            />
          ))}
        </datalist>

        {errorMessage && (
          <div className="form-error-block" role="alert">
            <p className="form-error form-error--standalone">{errorMessage}</p>
            {conflicts && conflicts.length > 0 && (
              <ul className="form-conflict-list">
                {conflicts.map((conflict, index) => (
                  <li key={`${conflict.entryId}-${conflict.type}-${conflict.subgroupName ?? "main"}-${index}`}>
                    {describeScheduleConflict(conflict)}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <form className="modal-form" onSubmit={handleFormSubmit}>
          <label>
            Група
            <input
              type="text"
              list={groupListId}
              value={formState.groupId}
              onChange={(event) => setFormState({ ...formState, groupId: event.target.value })}
              required
            />
          </label>

          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={isSplit}
              disabled={isLoadingSubgroups}
              onChange={(event) => handleSplitToggle(event.target.checked)}
            />
            <span>Розділити на 2 підгрупи</span>
          </label>
          {isLoadingSubgroups && <p className="form-hint">Завантажуємо підгрупи…</p>}
          {subgroupError && <p className="form-error">{subgroupError}</p>}

          {!isSplit && (
            <>
              <label>
                Предмет
                <input
                  type="text"
                  list={subjectListId}
                  value={formState.subject}
                  onChange={(event) => handleSubjectInput(event.target.value)}
                  required
                />
              </label>
              <label>
                Викладач
                <input
                  type="text"
                  list={teacherListId}
                  value={formState.teacherId}
                  onChange={(event) => handleTeacherInput(event.target.value)}
                  required
                />
              </label>
              <label>
                Аудиторія
                <input
                  type="text"
                  value={formState.classroom}
                  onChange={(event) =>
                    setFormState({ ...formState, classroom: event.target.value })
                  }
                  required
                />
              </label>
            </>
          )}

          {isSplit && (
            <div className="subgroup-sections">
              {subgroupValues.map((subgroup, index) => {
                const isActive = subgroup.isActive !== false;
                return (
                  <fieldset
                    key={subgroup.name || index}
                    className={`subgroup-section${isActive ? "" : " subgroup-section--inactive"}`}
                  >
                  <legend>
                    Підгрупа {index + 1}: {subgroupOptions[index]?.name ?? subgroup.name ?? `№${index + 1}`}
                  </legend>
                  <label className="checkbox-field subgroup-toggle">
                    <input
                      type="checkbox"
                        checked={isActive}
                        onChange={(event) =>
                          handleSubgroupActiveToggle(index, event.target.checked)
                        }
                    />
                    <span>У підгрупи є заняття</span>
                  </label>
                  <label>
                    Предмет
                    <input
                      type="text"
                      list={subjectListId}
                      value={subgroup.subject}
                      onChange={(event) =>
                        handleSubgroupChange(index, "subject", event.target.value)
                      }
                      required={isActive}
                      disabled={!isActive}
                    />
                  </label>
                  <label>
                    Тип заняття
                    <select
                      value={subgroup.lessonType}
                      onChange={(event) =>
                        handleSubgroupChange(index, "lessonType", event.target.value as LessonType)
                      }
                      disabled={!isActive}
                    >
                      {lessonTypeOptions.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Викладач
                    <input
                      type="text"
                      list={teacherListId}
                      value={subgroup.teacherId}
                      onChange={(event) =>
                        {
                          const nextValue = event.target.value;
                          handleSubgroupChange(index, "teacherId", nextValue);
                          queueTeacherFetch(nextValue);
                        }
                      }
                      required={isActive}
                      disabled={!isActive}
                    />
                  </label>
                  <label>
                    Аудиторія
                    <input
                      type="text"
                      value={subgroup.classroom}
                      onChange={(event) =>
                        handleSubgroupChange(index, "classroom", event.target.value)
                      }
                      required={isActive}
                      disabled={!isActive}
                    />
                  </label>
                  </fieldset>
                );
              })}
            </div>
          )}

          {!isSplit && (
            <label>
              Тип заняття
              <select
                value={formState.lessonType}
                onChange={(event) =>
                  setFormState({ ...formState, lessonType: event.target.value as LessonType })
                }
              >
                {lessonTypeOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label>
            День тижня
            <select
              value={formState.dayOfWeek}
              onChange={(event) =>
                setFormState({ ...formState, dayOfWeek: Number(event.target.value) })
              }
            >
              {dayOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Часовий слот
            <select
              value={formState.timeSlot}
              onChange={(event) =>
                setFormState({ ...formState, timeSlot: event.target.value as TimeSlot })
              }
            >
              {timeSlotOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Тип тижня
            <select
              value={formState.weekType}
              onChange={(event) =>
                setFormState({ ...formState, weekType: event.target.value as WeekVariant })
              }
            >
              {weekVariantOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <div className="modal-actions">
            {/** dean-only option to allow multiple groups in same classroom for this entry */}
            {((ScheduleForm as any).props?.currentUserRole ?? null) === "dean" && (
              <label className="checkbox-field">
                <input
                  type="checkbox"
                  checked={allowOverlap}
                  onChange={(e) => setAllowOverlap(e.target.checked)}
                />
                <span>Дозволити кільком групам одну аудиторію (деканат)</span>
              </label>
            )}
            {/* Потокова лекція (редактор) */}
            <label className="checkbox-field">
              <input
                type="checkbox"
                checked={isStreamLecture}
                onChange={(e) => setIsStreamLecture(e.target.checked)}
              />
              <span>Потокова лекція</span>
            </label>
            <button type="button" className="btn btn--ghost" onClick={onClose} disabled={isSubmitting}>
              Скасувати
            </button>
            <div className="action-buttons">
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => void submit("current")}
                disabled={isSubmitting}
              >
                {isSubmitting ? "Зберігаю..." : "Зберегти: тільки на цей варіант"}
              </button>
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => void submit("following")}
                disabled={isSubmitting}
              >
                {isSubmitting ? "Зберігаю..." : "Зберегти: для всіх наступних"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

export default ScheduleForm;
