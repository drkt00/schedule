import { FormEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type {
  AcademicGroup,
  GroupSubgroupDefinition,
  LessonType,
  TeacherSuggestion,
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
import {
  fetchEntrySuggestion,
  fetchGroupSubgroups,
  fetchTeacherSuggestion
} from "../api/schedule";
import { fetchGroups, fetchSubjects, searchTeachers } from "../api/meta";
import { describeScheduleConflict } from "../utils/conflicts";
import {
  findNextMatchingDate,
  getScheduleDayIndex,
  getWeekVariantForDate,
  parseDateInputValue,
  toDateInputValue
} from "../utils/dateHelpers";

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
  intent?: "create" | "edit" | "copy";
  submitAsNew?: boolean;
  suggestedDate?: string;
  showDateInput?: boolean;
  onRequestCopyMode?: () => void;
  onRequestEditMode?: () => void;
  lockDayVariant?: boolean;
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

const isBlank = (value: string | null | undefined): boolean => !value || value.trim().length === 0;

const normalizeTeacherKey = (value: string): string =>
  value
    .toString()
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[.\s_-]+/g, "")
    .trim();

const extractSurname = (value: string): string | null => {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  const parts = trimmed.split(/[\s,.]+/).filter(Boolean);
  return parts.length > 0 ? parts[0].toLowerCase() : null;
};

interface TeacherLookup {
  byUsername: Map<string, TeacherSummary>;
  byNormalizedName: Map<string, TeacherSummary[]>;
  bySurname: Map<string, TeacherSummary[]>;
}

const buildTeacherLookup = (directory: TeacherSummary[]): TeacherLookup => {
  const byUsername = new Map<string, TeacherSummary>();
  const byNormalizedName = new Map<string, TeacherSummary[]>();
  const bySurname = new Map<string, TeacherSummary[]>();

  directory.forEach((teacher) => {
    const usernameKey = teacher.username.trim().toLowerCase();
    if (usernameKey) {
      byUsername.set(usernameKey, teacher);
    }

    if (teacher.fullName) {
      const normalized = normalizeTeacherKey(teacher.fullName);
      if (normalized) {
        const list = byNormalizedName.get(normalized) ?? [];
        list.push(teacher);
        byNormalizedName.set(normalized, list);
      }

      const surname = extractSurname(teacher.fullName);
      if (surname) {
        const list = bySurname.get(surname) ?? [];
        list.push(teacher);
        bySurname.set(surname, list);
      }
    }
  });

  return { byUsername, byNormalizedName, bySurname } satisfies TeacherLookup;
};

const matchTeacherFromDirectory = (
  value: string,
  lookup: TeacherLookup
): TeacherSummary | null => {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  const usernameMatch = lookup.byUsername.get(trimmed.toLowerCase());
  if (usernameMatch) {
    return usernameMatch;
  }

  const normalized = normalizeTeacherKey(trimmed);
  if (normalized) {
    const normalizedMatches = lookup.byNormalizedName.get(normalized);
    if (normalizedMatches?.length === 1) {
      return normalizedMatches[0];
    }
  }

  if (!trimmed.includes(" ")) {
    return null;
  }

  const surname = extractSurname(trimmed);
  if (surname) {
    const surnameMatches = lookup.bySurname.get(surname);
    if (surnameMatches?.length === 1) {
      return surnameMatches[0];
    }
  }

  return null;
};

const mergeTeacherDirectory = (
  current: TeacherSummary[],
  additions: TeacherSummary[]
): TeacherSummary[] => {
  if (additions.length === 0) {
    return current;
  }
  const map = new Map(current.map((item) => [item.username, item] as const));
  let changed = false;
  additions.forEach((entry) => {
    const existing = map.get(entry.username);
    if (!existing) {
      map.set(entry.username, entry);
      changed = true;
      return;
    }
    if (!existing.fullName && entry.fullName) {
      map.set(entry.username, entry);
      changed = true;
    }
  });
  return changed ? Array.from(map.values()) : current;
};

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
  conflicts,
  allGroups,
  currentUserRole,
  intent,
  submitAsNew,
  suggestedDate,
  showDateInput,
  onRequestCopyMode,
  onRequestEditMode,
  lockDayVariant
}: ScheduleFormProps) => {
  const resolvedAllGroups = allGroups ?? [];
  const resolvedIntent = intent ?? (initialData ? "edit" : "create");
  const shouldSubmitAsNew = submitAsNew ?? resolvedIntent !== "edit";
  const modalTitle =
    resolvedIntent === "edit"
      ? "Редагувати пару"
      : resolvedIntent === "copy"
      ? "Копіювати пару"
      : "Нова пара";
  const actionVerb = resolvedIntent === "edit" ? "Зберегти" : "Створити";
  const submittingLabel = resolvedIntent === "edit" ? "Зберігаю..." : "Створюю...";
  const [formState, setFormState] = useState<SchedulePayload>({ ...defaultState });
  const [isSplit, setIsSplit] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [subgroupOptions, setSubgroupOptions] = useState<GroupSubgroupDefinition[]>([]);
  const [isLoadingSubgroups, setIsLoadingSubgroups] = useState(false);
  const [subgroupError, setSubgroupError] = useState<string | null>(null);
  const [groupOptions, setGroupOptions] = useState<AcademicGroup[]>(resolvedAllGroups);
  const [allowOverlap, setAllowOverlap] = useState<boolean>(false);
  const [isStreamLecture, setIsStreamLecture] = useState<boolean>(false);
  const [subjectOptions, setSubjectOptions] = useState<Subject[]>([]);
  const [teacherOptions, setTeacherOptions] = useState<TeacherSummary[]>([]);
  const [teacherDirectory, setTeacherDirectory] = useState<TeacherSummary[]>([]);
  const [selectedDate, setSelectedDate] = useState<string>("");
  const [dateError, setDateError] = useState<string | null>(null);
  const showDateField = showDateInput !== undefined ? showDateInput : resolvedIntent !== "create";
  const isDayVariantLocked = lockDayVariant ?? false;
  const shouldHideDayVariantControls = isDayVariantLocked && showDateField;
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
  const teacherSuggestionCacheRef = useRef<Map<string, TeacherSuggestion | null>>(new Map());
  const entrySuggestionAppliedRef = useRef<Set<string>>(new Set());
  const teacherLookup = useMemo(
    () => buildTeacherLookup(teacherDirectory),
    [teacherDirectory]
  );
  useEffect(() => {
    if (resolvedAllGroups.length === 0) {
      return;
    }

    setGroupOptions((prev) => {
      if (prev.length === 0) {
        return resolvedAllGroups;
      }

      const map = new Map<string, AcademicGroup>();
      [...prev, ...resolvedAllGroups].forEach((group) => {
        map.set(group.code, group);
      });
      return Array.from(map.values());
    });
  }, [resolvedAllGroups]);

  useEffect(() => {
    if (!isOpen) {
      teacherSuggestionCacheRef.current.clear();
      entrySuggestionAppliedRef.current.clear();
      setSelectedDate("");
      setDateError(null);
    }
  }, [isOpen]);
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
          setTeacherDirectory((prev) => mergeTeacherDirectory(prev, data));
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

  const requestTeacherSuggestion = useCallback(
    async (groupId: string, subject: string) => {
      const normalizedGroup = groupId.trim();
      const normalizedSubject = subject.trim();
      if (!normalizedGroup || !normalizedSubject) {
        return null;
      }

      const key = `${normalizedGroup.toLowerCase()}::${normalizedSubject.toLowerCase()}`;
      if (teacherSuggestionCacheRef.current.has(key)) {
        return teacherSuggestionCacheRef.current.get(key) ?? null;
      }

      try {
        const suggestion = await fetchTeacherSuggestion(normalizedGroup, normalizedSubject);
        teacherSuggestionCacheRef.current.set(key, suggestion ?? null);
        return suggestion ?? null;
      } catch (error) {
        console.warn("Teacher suggestion fetch failed", error);
        teacherSuggestionCacheRef.current.set(key, null);
        return null;
      }
    },
    []
  );

  const autoSuggestTeacher = useCallback(
    async (groupId: string, subject: string, options?: { subgroupIndex?: number }) => {
      const normalizedGroup = groupId.trim();
      const normalizedSubject = subject.trim();
      if (!normalizedGroup || !normalizedSubject) {
        return;
      }

      const suggestion = await requestTeacherSuggestion(normalizedGroup, normalizedSubject);
      if (!suggestion) {
        return;
      }

      queueTeacherFetch(suggestion.teacherId);

      if (options && typeof options.subgroupIndex === "number") {
        const targetIndex = options.subgroupIndex;
        setFormState((prev) => {
          if (!prev.subgroups || targetIndex < 0 || targetIndex >= prev.subgroups.length) {
            return prev;
          }

          const current = prev.subgroups[targetIndex];
          if (!current) {
            return prev;
          }

          if (current.teacherId && current.teacherId.trim().length > 0) {
            return prev;
          }

          const currentSubject = current.subject ?? "";
          if (currentSubject.trim().toLowerCase() !== normalizedSubject.toLowerCase()) {
            return prev;
          }

          const nextSubgroups = prev.subgroups.map((item, index) =>
            index === targetIndex ? { ...item, teacherId: suggestion.teacherId } : item
          );

          const shouldUpdatePrimaryTeacher =
            targetIndex === 0 && (!prev.teacherId || prev.teacherId.trim().length === 0);

          return {
            ...prev,
            ...(shouldUpdatePrimaryTeacher ? { teacherId: suggestion.teacherId } : {}),
            subgroups: nextSubgroups
          };
        });
        return;
      }

      setFormState((prev) => {
        if (prev.teacherId && prev.teacherId.trim().length > 0) {
          return prev;
        }

        const currentSubject = prev.subject ?? "";
        if (currentSubject.trim().toLowerCase() !== normalizedSubject.toLowerCase()) {
          return prev;
        }

        return {
          ...prev,
          teacherId: suggestion.teacherId
        };
      });
    },
    [queueTeacherFetch, requestTeacherSuggestion]
  );

  const applyEntrySuggestion = useCallback(
    (suggestion: ScheduleEntry) => {
      setSubjectOptions((prev) => {
        const map = new Map<string, Subject>();
        prev.forEach((subject) => {
          map.set(subject.name.toLowerCase(), subject);
        });

        const registerSubject = (name: string | undefined, lessonType: LessonType | undefined) => {
          if (!name) {
            return;
          }
          const normalized = name.toLowerCase();
          if (!map.has(normalized)) {
            map.set(normalized, {
              name,
              defaultLessonType: lessonType ?? defaultState.lessonType
            });
          }
        };

        registerSubject(suggestion.subject, suggestion.lessonType);
        suggestion.subgroups?.forEach((subgroup) => {
          registerSubject(subgroup.subject, subgroup.lessonType);
        });

        return Array.from(map.values());
      });

      const normalizedSubgroups =
        suggestion.subgroups && suggestion.subgroups.length > 0
          ? suggestion.subgroups.map((subgroup) => ({
              name: subgroup.name,
              subject: subgroup.subject,
              teacherId: subgroup.teacherId,
              classroom: subgroup.classroom,
              lessonType: subgroup.lessonType,
              isActive: subgroup.isActive === false ? false : true
            }))
          : null;

      setFormState((prev) => {
        const next: SchedulePayload = { ...prev };

        if (isBlank(prev.subject) && !isBlank(suggestion.subject)) {
          next.subject = suggestion.subject;
        }

        if (isBlank(prev.teacherId) && !isBlank(suggestion.teacherId)) {
          next.teacherId = suggestion.teacherId;
        }

        if (isBlank(prev.classroom) && !isBlank(suggestion.classroom)) {
          next.classroom = suggestion.classroom;
        }

        const hasCustomSubgroups = Array.isArray(prev.subgroups) && prev.subgroups.length > 0;
        if (
          !hasCustomSubgroups &&
          suggestion.lessonType &&
          (prev.lessonType === defaultState.lessonType || isBlank(prev.subject))
        ) {
          next.lessonType = suggestion.lessonType;
        }

        if (
          normalizedSubgroups &&
          (!Array.isArray(prev.subgroups) || prev.subgroups.length === 0)
        ) {
          next.subgroups = normalizedSubgroups;
        }

        return next;
      });

      if (normalizedSubgroups && normalizedSubgroups.length > 0) {
        setIsSplit(true);
        normalizedSubgroups.forEach((subgroup) => {
          if (!isBlank(subgroup.teacherId)) {
            queueTeacherFetch(subgroup.teacherId);
          }
        });
      }

      if (suggestion.isStreamLecture && !isStreamLecture) {
        setIsStreamLecture(true);
      }

      if (!isBlank(suggestion.teacherId)) {
        queueTeacherFetch(suggestion.teacherId);
      }
    },
    [isStreamLecture, queueTeacherFetch]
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

      void autoSuggestTeacher(formState.groupId, value);
    },
    [formState.groupId, formState.lessonType, autoSuggestTeacher, resolveSubjectLessonType]
  );

  const handleTeacherInput = useCallback(
    (value: string) => {
      const matchedTeacher = matchTeacherFromDirectory(value, teacherLookup);
      const resolvedValue = matchedTeacher ? matchedTeacher.username : value;
      setFormState((prev) => ({
        ...prev,
        teacherId: resolvedValue
      }));
      queueTeacherFetch(value);
    },
    [queueTeacherFetch, teacherLookup]
  );

  const handleDateChange = useCallback((value: string) => {
    setSelectedDate(value);

    if (!value) {
      setDateError(null);
      return;
    }

    const parsed = parseDateInputValue(value);
    if (!parsed) {
      setDateError("Невірна дата");
      return;
    }

    const dayIndex = getScheduleDayIndex(parsed);
    if (dayIndex === null) {
      setDateError("Дата припадає на вихідний день");
      return;
    }

    const variant = getWeekVariantForDate(parsed);
    setDateError(null);
    setFormState((prev) => ({
      ...prev,
      dayOfWeek: dayIndex,
      weekType: variant
    }));
    entrySuggestionAppliedRef.current.clear();
  }, []);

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
      const nextDate = findNextMatchingDate(
        typeof rest.dayOfWeek === "number" ? rest.dayOfWeek : defaultState.dayOfWeek,
        rest.weekType ?? defaultState.weekType
      );
      setSelectedDate(nextDate ? toDateInputValue(nextDate) : "");
      setDateError(null);
      queueTeacherFetch(rest.teacherId ?? "");
    } else {
      setFormState({ ...defaultState });
      setIsSplit(false);
      setAllowOverlap(false);
      setIsStreamLecture(false);
      setSelectedDate("");
      setDateError(null);
      queueTeacherFetch("");
    }
  }, [initialData, queueTeacherFetch]);

  useEffect(() => {
    if (!isOpen || initialData || resolvedIntent === "edit") {
      return;
    }

    if (!suggestedDate || selectedDate) {
      return;
    }

    const parsed = parseDateInputValue(suggestedDate);
    if (!parsed) {
      return;
    }

    setSelectedDate(toDateInputValue(parsed));
    setDateError(null);

    const dayIndex = getScheduleDayIndex(parsed);
    if (dayIndex === null) {
      return;
    }

    const variant = getWeekVariantForDate(parsed);
    setFormState((prev) => ({
      ...prev,
      dayOfWeek: dayIndex,
      weekType: variant
    }));
    entrySuggestionAppliedRef.current.clear();
  }, [initialData, isOpen, resolvedIntent, selectedDate, suggestedDate]);

  useEffect(() => {
    teacherValueRef.current = formState.teacherId;
  }, [formState.teacherId]);

  useEffect(() => {
    if (!isOpen || teacherDirectory.length === 0) {
      return;
    }

    setFormState((prev) => {
      let teacherUpdated = false;
      let subgroupUpdated = false;
      let nextTeacherId = prev.teacherId;

      if (typeof prev.teacherId === "string" && prev.teacherId.trim().length > 0) {
        const matchedTeacher = matchTeacherFromDirectory(prev.teacherId, teacherLookup);
        if (matchedTeacher && matchedTeacher.username !== prev.teacherId) {
          nextTeacherId = matchedTeacher.username;
          teacherUpdated = true;
        }
      }

      let nextSubgroups = prev.subgroups;
      if (Array.isArray(prev.subgroups) && prev.subgroups.length > 0) {
        const updatedSubgroups = prev.subgroups.map((item) => {
          if (!item.teacherId || item.teacherId.trim().length === 0) {
            return item;
          }

          const matchedSubgroupTeacher = matchTeacherFromDirectory(item.teacherId, teacherLookup);
          if (matchedSubgroupTeacher && matchedSubgroupTeacher.username !== item.teacherId) {
            subgroupUpdated = true;
            return { ...item, teacherId: matchedSubgroupTeacher.username };
          }

          return item;
        });

        if (subgroupUpdated) {
          nextSubgroups = updatedSubgroups;
        }
      }

      if (!teacherUpdated && !subgroupUpdated) {
        return prev;
      }

      return {
        ...prev,
        ...(teacherUpdated ? { teacherId: nextTeacherId } : {}),
        ...(subgroupUpdated ? { subgroups: nextSubgroups } : {})
      };
    });
  }, [isOpen, teacherDirectory, teacherLookup]);

  useEffect(() => {
    if (!isOpen || resolvedIntent === "edit" || initialData) {
      return;
    }

    const groupId = formState.groupId.trim();
    if (!groupId) {
      return;
    }

    const suggestionKey = `${groupId}|${formState.dayOfWeek}|${formState.timeSlot}|${formState.weekType}`;
    if (entrySuggestionAppliedRef.current.has(suggestionKey)) {
      return;
    }

    let cancelled = false;
    const loadSuggestion = async () => {
      try {
        const suggestion = await fetchEntrySuggestion({
          groupId,
          weekType: formState.weekType,
          dayOfWeek: formState.dayOfWeek,
          timeSlot: formState.timeSlot
        });
        if (cancelled) {
          return;
        }
        entrySuggestionAppliedRef.current.add(suggestionKey);
        if (suggestion) {
          applyEntrySuggestion(suggestion);
        }
      } catch (error) {
        console.warn("Entry suggestion fetch failed", error);
        entrySuggestionAppliedRef.current.add(suggestionKey);
      }
    };

    void loadSuggestion();

    return () => {
      cancelled = true;
    };
  }, [
    applyEntrySuggestion,
    formState.dayOfWeek,
    formState.groupId,
    formState.timeSlot,
    formState.weekType,
    initialData,
    isOpen,
    resolvedIntent
  ]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const groupId = formState.groupId.trim();
    if (!groupId) {
      return;
    }

    if (!isSplit) {
      const subject = formState.subject.trim();
      const teacherId = formState.teacherId?.trim() ?? "";
      if (subject && teacherId.length === 0) {
        void autoSuggestTeacher(groupId, subject);
      }
      return;
    }

    if (!formState.subgroups) {
      return;
    }

    formState.subgroups.forEach((subgroup, index) => {
      const subject = subgroup.subject?.trim() ?? "";
      const teacherId = subgroup.teacherId?.trim() ?? "";
      if (subject && teacherId.length === 0) {
        void autoSuggestTeacher(groupId, subject, { subgroupIndex: index });
      }
    });
  }, [autoSuggestTeacher, formState.groupId, formState.subject, formState.teacherId, formState.subgroups, isOpen, isSplit]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    let cancelled = false;

    const loadMetadata = async () => {
      try {
        const [groups, subjects] = await Promise.all([fetchGroups(), fetchSubjects()]);
        if (!cancelled) {
          setGroupOptions((prev) => {
            if (prev.length === 0) {
              return groups;
            }
            const map = new Map<string, AcademicGroup>();
            [...prev, ...groups].forEach((group) => {
              map.set(group.code, group);
            });
            return Array.from(map.values());
          });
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
    let nextValue = value;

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

      void autoSuggestTeacher(formState.groupId, value, { subgroupIndex: index });
    }

    if (key === "teacherId" && typeof value === "string") {
      const matchedTeacher = matchTeacherFromDirectory(value, teacherLookup);
      if (matchedTeacher) {
        nextValue = matchedTeacher.username as ScheduleSubgroup[K];
      }
      queueTeacherFetch(value);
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
        const updated: ScheduleSubgroupFormState = { ...item, [key]: nextValue };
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
        if (key === "teacherId") baseUpdates.teacherId = nextValue as string;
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
      await onSubmit(payload, shouldSubmitAsNew ? undefined : initialData?.id, mode);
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
          <h2>{modalTitle}</h2>
          <div className="modal-header__actions">
            {resolvedIntent === "edit" && onRequestCopyMode && (
              <button
                type="button"
                className="btn btn--secondary"
                onClick={onRequestCopyMode}
                disabled={isSubmitting}
              >
                Створити копію
              </button>
            )}
            {resolvedIntent === "copy" && onRequestEditMode && (
              <button
                type="button"
                className="btn btn--secondary"
                onClick={onRequestEditMode}
                disabled={isSubmitting}
              >
                Повернутися до редагування
              </button>
            )}
            <button
              type="button"
              className="btn btn--ghost modal-header__close"
              onClick={onClose}
              aria-label="Закрити"
            >
              ✕
            </button>
          </div>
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

          {showDateField && (
            <>
              <label>
                Дата
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(event) => handleDateChange(event.target.value)}
                />
              </label>
              {dateError && <p className="form-error">{dateError}</p>}
            </>
          )}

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

          {shouldHideDayVariantControls ? (
            <div className="form-chip-group" role="status" aria-live="polite">
              {selectedDate ? (
                <>
                  <span className="form-chip">
                    {dayOptions.find((option) => option.value === formState.dayOfWeek)?.label ?? "Невідомий день"}
                  </span>
                  <span className="form-chip">
                    {WEEK_VARIANT_LABEL[formState.weekType]}
                  </span>
                </>
              ) : (
                <span className="form-chip form-chip--muted">Оберіть дату, щоб визначити день</span>
              )}
            </div>
          ) : (
            <>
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
            </>
          )}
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

          <div className="modal-actions">
            {/** dean-only option to allow multiple groups in same classroom for this entry */}
            {currentUserRole === "dean" && (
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
                {isSubmitting
                  ? submittingLabel
                  : `${actionVerb}: тільки на цей варіант`}
              </button>
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => void submit("following")}
                disabled={isSubmitting}
              >
                {isSubmitting
                  ? submittingLabel
                  : `${actionVerb}: для всіх наступних`}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

export default ScheduleForm;
