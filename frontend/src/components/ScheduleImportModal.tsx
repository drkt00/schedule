import { isAxiosError } from "axios";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { importSchedule, fetchTeacherSuggestion } from "../api/schedule";
import { searchTeachers } from "../api/meta";
import type {
  AcademicGroup,
  LessonType,
  ScheduleImportEntryPayload,
  ScheduleImportRequest,
  ScheduleImportResponse,
  WeekVariant,
  TeacherSummary
} from "../types";
import {
  LESSON_TYPE_LABEL,
  TIME_SLOTS,
  WEEK_VARIANT_LABEL,
  WEEK_VARIANTS
} from "../types";

const DAY_LABELS = [
  "Понеділок",
  "Вівторок",
  "Середа",
  "Четвер",
  "П'ятниця",
  "Субота",
  "Неділя"
];

const DAY_NAME_MAP = new Map(
  DAY_LABELS.map((label, index) => [label.toLowerCase(), index] as const)
);

const TIME_SLOT_SET = new Set<string>(TIME_SLOTS);

interface ParsedImportGroup {
  key: string;
  sourceId: string;
  title?: string;
  entries: ScheduleImportEntryPayload[];
}

interface GroupMappingState {
  targetGroupId: string;
  clearExisting: boolean;
}

const normalizeSubjectKey = (subject: string): string => subject.trim().toLowerCase();

const makeAssignmentKey = (groupKey: string, subject: string): string =>
  `${groupKey}::${normalizeSubjectKey(subject)}`;

const normalizeTeacherKey = (value: string | null | undefined): string | null => {
  if (!value) {
    return null;
  }
  return value
    .toString()
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[.\s_-]+/g, "")
    .trim();
};

const extractSurname = (value: string | null | undefined): string | null => {
  if (!value) {
    return null;
  }
  const trimmed = value.toString().trim();
  if (!trimmed) {
    return null;
  }
  const parts = trimmed.split(/[\s,.]+/).filter(Boolean);
  if (parts.length === 0) {
    return null;
  }
  return parts[0].toLowerCase();
};

interface TeacherLookup {
  byUsername: Map<string, TeacherSummary>;
  byNormalizedName: Map<string, TeacherSummary[]>;
  bySurname: Map<string, TeacherSummary[]>;
}

type ResolvedTeacherSource = "assignment" | "suggested" | "import" | null;

interface ResolvedTeacherInfo {
  teacherId: string;
  matched: boolean;
  source: ResolvedTeacherSource;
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
  value: string | null | undefined,
  lookup: TeacherLookup
): TeacherSummary | null => {
  if (!value) {
    return null;
  }
  const trimmed = value.toString().trim();
  if (!trimmed) {
    return null;
  }

  const usernameKey = trimmed.toLowerCase();
  const usernameMatch = lookup.byUsername.get(usernameKey);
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

  const surname = extractSurname(trimmed);
  if (surname) {
    const surnameMatches = lookup.bySurname.get(surname);
    if (surnameMatches?.length === 1) {
      return surnameMatches[0];
    }
  }

  return null;
};

const deriveInitialAssignments = (
  groups: ParsedImportGroup[],
  lookup: TeacherLookup
): Record<string, string> => {
  const assignments: Record<string, string> = {};

  groups.forEach((group) => {
    group.entries.forEach((entry) => {
      const key = makeAssignmentKey(group.key, entry.subject);
      if (assignments[key]) {
        return;
      }
      const matched = matchTeacherFromDirectory(entry.teacherId, lookup);
      if (matched) {
        assignments[key] = matched.username;
      }
    });
  });

  return assignments;
};

const formatTeacherLabel = (
  teacherId: string | null,
  directory: TeacherSummary[],
  fallback?: string | null
): string => {
  const trimmed = (teacherId ?? "").trim();
  if (!trimmed) {
    return fallback?.trim() ?? "—";
  }

  const teacher = directory.find((item) => item.username === trimmed);
  if (teacher) {
    if (teacher.fullName && teacher.fullName.trim().length > 0) {
      return `${teacher.fullName} (${teacher.username})`;
    }
    return teacher.username;
  }

  return trimmed;
};

interface ScheduleImportModalProps {
  isOpen: boolean;
  groups: AcademicGroup[];
  onClose: () => void;
  onComplete: (result: ScheduleImportResponse) => void;
}

const MAX_PREVIEW_ITEMS = 6;

const ScheduleImportModal = ({
  isOpen,
  groups,
  onClose,
  onComplete
}: ScheduleImportModalProps) => {
  const [parsedGroups, setParsedGroups] = useState<ParsedImportGroup[]>([]);
  const [mappings, setMappings] = useState<Record<string, GroupMappingState>>({});
  const [fileName, setFileName] = useState<string>("");
  const [parseError, setParseError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [manualJson, setManualJson] = useState<string>("");
  const [subjectAssignments, setSubjectAssignments] = useState<Record<string, string>>({});
  const [teacherDirectory, setTeacherDirectory] = useState<TeacherSummary[]>([]);
  const [isLoadingTeachers, setIsLoadingTeachers] = useState(false);
  const [bindingBusy, setBindingBusy] = useState<Record<string, boolean>>({});
  const [assignmentError, setAssignmentError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const teacherLookup = useMemo(() => buildTeacherLookup(teacherDirectory), [teacherDirectory]);

  const applyParsedResult = useCallback(
    (groupsFromSource: ParsedImportGroup[], label: string) => {
      setSubjectAssignments({});
      setAssignmentError(null);
      setParsedGroups(groupsFromSource);
      setFileName(label);

      const defaultMappings: Record<string, GroupMappingState> = {};
      groupsFromSource.forEach((group) => {
        const match = groups.find((candidate) => candidate.code === group.sourceId);
        defaultMappings[group.key] = {
          targetGroupId: match?.code ?? "",
          clearExisting: false
        };
      });
      setMappings(defaultMappings);
    },
    [groups]
  );

  useEffect(() => {
    if (!isOpen) {
      setParsedGroups([]);
      setMappings({});
      setFileName("");
      setParseError(null);
      setSubmitError(null);
      setIsSubmitting(false);
      setIsParsing(false);
      setManualJson("");
      setSubjectAssignments({});
      setBindingBusy({});
      setAssignmentError(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    let cancelled = false;
    setIsLoadingTeachers(true);
    setAssignmentError(null);

    (async () => {
      try {
        const data = await searchTeachers("", 100);
        if (!cancelled) {
          setTeacherDirectory(data);
        }
      } catch (error) {
        console.error("Failed to fetch teacher directory", error);
        if (!cancelled) {
          setAssignmentError(
            "Не вдалося завантажити список викладачів. Ви все ще можете ввести логіни вручну."
          );
        }
      } finally {
        if (!cancelled) {
          setIsLoadingTeachers(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  useEffect(() => {
    if (parsedGroups.length === 0) {
      return;
    }

    setSubjectAssignments((prev) => {
      if (Object.keys(prev).length > 0) {
        return prev;
      }
      const initial = deriveInitialAssignments(parsedGroups, teacherLookup);
      return initial;
    });
  }, [parsedGroups, teacherLookup]);

  const handleFileChange = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (!file) {
        return;
      }

      setIsParsing(true);
      setParseError(null);
      setSubmitError(null);

      try {
        const text = await file.text();
        const groupsFromFile = parseImportJson(text);
        applyParsedResult(groupsFromFile, file.name);
      } catch (error) {
        console.error("Failed to parse import file", error);
        setParsedGroups([]);
        setMappings({});
        setFileName(file.name);
        setParseError(
          error instanceof Error ? error.message : "Не вдалося прочитати файл"
        );
      } finally {
        setIsParsing(false);
        if (fileInputRef.current) {
          fileInputRef.current.value = "";
        }
      }
    },
    [applyParsedResult]
  );

  const totalEntries = useMemo(() => {
    return parsedGroups.reduce((total, group) => total + group.entries.length, 0);
  }, [parsedGroups]);

  const subjectsByGroupMap = useMemo(() => {
    const map = new Map<string, Array<{ subject: string; count: number }>>();
    parsedGroups.forEach((group) => {
      const aggregate = new Map<string, { subject: string; count: number }>();
      group.entries.forEach((entry) => {
        const normalized = normalizeSubjectKey(entry.subject);
        if (!aggregate.has(normalized)) {
          aggregate.set(normalized, { subject: entry.subject, count: 0 });
        }
        const current = aggregate.get(normalized);
        if (current) {
          current.count += 1;
        }
      });
      map.set(group.key, Array.from(aggregate.values()));
    });
    return map;
  }, [parsedGroups]);

  const hasMissingTargets = useMemo(() => {
    return parsedGroups.some((group) => {
      const mapping = mappings[group.key];
      return !mapping || !mapping.targetGroupId;
    });
  }, [parsedGroups, mappings]);

  const handleClearToggle = useCallback((key: string, value: boolean) => {
    setMappings((prev) => ({
      ...prev,
      [key]: {
        targetGroupId: prev[key]?.targetGroupId ?? "",
        clearExisting: value
      }
    }));
  }, []);

  const handleAssignmentChange = useCallback(
    (groupKey: string, subject: string, teacherId: string) => {
      const key = makeAssignmentKey(groupKey, subject);
      const trimmed = teacherId.trim();
      setSubjectAssignments((prev) => {
        if (!trimmed) {
          if (prev[key] === undefined) {
            return prev;
          }
          const { [key]: _removed, ...rest } = prev;
          return rest;
        }
        if (prev[key] === trimmed) {
          return prev;
        }
        return {
          ...prev,
          [key]: trimmed
        };
      });
      setAssignmentError(null);
    },
    []
  );

  const resolveTeacherId = useCallback(
    (groupKey: string, entry: ScheduleImportEntryPayload): ResolvedTeacherInfo => {
      const key = makeAssignmentKey(groupKey, entry.subject);
      const assigned = subjectAssignments[key]?.trim();
      if (assigned) {
        const matched = Boolean(teacherLookup.byUsername.get(assigned.toLowerCase()));
        return { teacherId: assigned, matched, source: "assignment" } satisfies ResolvedTeacherInfo;
      }

      const raw = entry.teacherId ? entry.teacherId.toString().trim() : "";
      if (!raw) {
        return { teacherId: "", matched: false, source: null } satisfies ResolvedTeacherInfo;
      }

      const matchedTeacher = matchTeacherFromDirectory(raw, teacherLookup);
      if (matchedTeacher) {
        return {
          teacherId: matchedTeacher.username,
          matched: true,
          source: "suggested"
        } satisfies ResolvedTeacherInfo;
      }

      return { teacherId: raw, matched: false, source: "import" } satisfies ResolvedTeacherInfo;
    },
    [subjectAssignments, teacherLookup]
  );

  const hasMissingTeachers = useMemo(() => {
    if (parsedGroups.length === 0) {
      return false;
    }
    return parsedGroups.some((group) =>
      group.entries.some((entry) => resolveTeacherId(group.key, entry).teacherId.trim().length === 0)
    );
  }, [parsedGroups, resolveTeacherId]);

  const autoBindTeachersForGroup = useCallback(
    async (groupKey: string, targetGroupId: string) => {
      if (!targetGroupId) {
        setAssignmentError("Оберіть групу призначення, щоб автозаповнити викладачів");
        return;
      }

      const subjects = subjectsByGroupMap.get(groupKey);
      if (!subjects || subjects.length === 0) {
        return;
      }

      setAssignmentError(null);
      setBindingBusy((prev) => ({ ...prev, [groupKey]: true }));

      try {
        const updates: Record<string, string> = {};
        const teacherAdditions: TeacherSummary[] = [];

        for (const { subject } of subjects) {
          const key = makeAssignmentKey(groupKey, subject);
          if (subjectAssignments[key]) {
            continue;
          }

          try {
            const suggestion = await fetchTeacherSuggestion(targetGroupId, subject);
            if (suggestion?.teacherId) {
              updates[key] = suggestion.teacherId;
              if (suggestion.teacherName) {
                teacherAdditions.push({
                  username: suggestion.teacherId,
                  fullName: suggestion.teacherName
                });
              }
            }
          } catch (error) {
            console.warn("Failed to fetch teacher suggestion", error);
          }
        }

        if (Object.keys(updates).length > 0) {
          setSubjectAssignments((prev) => ({ ...prev, ...updates }));
        }

        if (teacherAdditions.length > 0) {
          setTeacherDirectory((prev) => {
            const existing = new Set(prev.map((item) => item.username));
            let changed = false;
            const merged = [...prev];
            teacherAdditions.forEach((item) => {
              if (!existing.has(item.username)) {
                merged.push(item);
                existing.add(item.username);
                changed = true;
              }
            });
            return changed ? merged : prev;
          });
        }

        if (Object.keys(updates).length === 0) {
          setAssignmentError("Не вдалося знайти автоматичні призначення для обраного набору предметів");
        }
      } finally {
        setBindingBusy((prev) => {
          const { [groupKey]: _removed, ...rest } = prev;
          return rest;
        });
      }
    },
    [subjectAssignments, subjectsByGroupMap]
  );

  const handleTargetChange = useCallback(
    (key: string, value: string) => {
      setMappings((prev) => ({
        ...prev,
        [key]: {
          targetGroupId: value,
          clearExisting: prev[key]?.clearExisting ?? false
        }
      }));

      const trimmed = value.trim();
      if (trimmed) {
        void autoBindTeachersForGroup(key, trimmed);
      }
    },
    [autoBindTeachersForGroup]
  );

  const handleParseManualJson = useCallback(() => {
    const trimmed = manualJson.trim();
    if (!trimmed) {
      setParseError("Вставте JSON у поле перед обробкою");
      return;
    }

    setIsParsing(true);
    setParseError(null);
    setSubmitError(null);
    setSubjectAssignments({});
    setAssignmentError(null);

    try {
      const groupsFromText = parseImportJson(trimmed);
      applyParsedResult(groupsFromText, "Вставлений JSON");
    } catch (error) {
      console.error("Failed to parse manual JSON", error);
      setParsedGroups([]);
      setMappings({});
      setFileName("");
      setParseError(error instanceof Error ? error.message : "Некоректний JSON");
    } finally {
      setIsParsing(false);
    }
  }, [manualJson, applyParsedResult]);

  const handleImport = useCallback(async () => {
    if (parsedGroups.length === 0) {
      return;
    }

    if (hasMissingTargets) {
      setSubmitError("Оберіть групи призначення для кожного блоку імпорту");
      return;
    }

    if (hasMissingTeachers) {
      setSubmitError("Заповніть викладачів для всіх предметів перед імпортом");
      return;
    }

    const missingTeacherAssignments: Array<{ group: string; subject: string }> = [];

    const payload: ScheduleImportRequest = {
      groups: parsedGroups.map((group) => {
        const mapping = mappings[group.key];
        const targetGroupId = mapping.targetGroupId;
        const entries = group.entries.map((entry) => {
          const resolvedTeacher = resolveTeacherId(group.key, entry);
          const teacherId = resolvedTeacher.teacherId.trim();
          if (!teacherId) {
            missingTeacherAssignments.push({
              group: targetGroupId || group.sourceId,
              subject: entry.subject
            });
          }

          return {
            ...entry,
            teacherId,
            lessonType: entry.lessonType ?? "lecture"
          } satisfies ScheduleImportEntryPayload;
        });

        return {
          sourceGroupId: group.sourceId,
          targetGroupId,
          clearExisting: mapping.clearExisting,
          entries
        };
      })
    };

    if (missingTeacherAssignments.length > 0) {
      const example = missingTeacherAssignments
        .slice(0, 3)
        .map((item) => `${item.subject} (${item.group})`)
        .join(", ");
      setSubmitError(
        `Не вказано викладачів для деяких предметів (${example}${
          missingTeacherAssignments.length > 3 ? " та ін." : ""
        }).`
      );
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const result = await importSchedule(payload);
      onComplete(result);
      onClose();
    } catch (error) {
      console.error("Schedule import failed", error);
      if (isAxiosError(error) && error.response) {
        const data = error.response.data as {
          message?: string;
          details?: Record<string, unknown>;
        };
        let message = data?.message ?? "Не вдалося імпортувати розклад";
        const groupName = data?.details?.group;
        const entryIndex = data?.details?.index;
        if (groupName) {
          message += ` (група ${groupName})`;
        }
        if (typeof entryIndex === "number") {
          message += `, запис №${entryIndex + 1}`;
        }
        setSubmitError(message);
      } else {
        setSubmitError("Не вдалося імпортувати розклад");
      }
    } finally {
      setIsSubmitting(false);
    }
  }, [
    parsedGroups,
    hasMissingTargets,
    hasMissingTeachers,
    mappings,
    resolveTeacherId,
    onClose,
    onComplete
  ]);

  if (!isOpen) {
    return null;
  }

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true">
      <div className="modal schedule-import-modal">
        <div className="modal-header">
          <h2>Імпорт розкладу з JSON</h2>
          <div className="modal-header__actions">
            {fileName && <span className="schedule-import-modal__filename">{fileName}</span>}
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
        <div className="schedule-import-modal__body">
          <div className="schedule-import-modal__file-picker">
            <label className="btn btn--secondary">
              Обрати JSON файл
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json"
                onChange={handleFileChange}
                disabled={isParsing || isSubmitting}
              />
            </label>
            {isParsing && <span className="schedule-import-modal__hint">Завантажуємо файл…</span>}
          </div>
          <div className="schedule-import-modal__manual">
            <label htmlFor="schedule-import-json-input" className="schedule-import-modal__manual-label">
              Або вставте JSON нижче
            </label>
            <textarea
              id="schedule-import-json-input"
              value={manualJson}
              onChange={(event) => setManualJson(event.target.value)}
              placeholder="Вставте масив з даними про розклад..."
              rows={8}
              disabled={isParsing || isSubmitting}
            />
            <div className="schedule-import-modal__manual-actions">
              <button
                type="button"
                className="btn btn--secondary"
                onClick={handleParseManualJson}
                disabled={isParsing || isSubmitting}
              >
                Обробити JSON
              </button>
            </div>
          </div>

          {parseError && <p className="form-error">{parseError}</p>}
          {submitError && <p className="form-error">{submitError}</p>}

          {parsedGroups.length === 0 && !parseError && !isParsing && (
            <p className="schedule-import-modal__placeholder">
              Оберіть JSON файл з розкладом, щоб переглянути дані перед імпортом.
            </p>
          )}

          {parsedGroups.length > 0 && (
            <div className="schedule-import-preview">
              <div className="schedule-import-summary">
                <span>Груп: {parsedGroups.length}</span>
                <span>Занять: {totalEntries}</span>
              </div>
              {parsedGroups.map((group) => {
                const mapping = mappings[group.key];
                return (
                  <div key={group.key} className="schedule-import-group">
                    <div className="schedule-import-group__header">
                      <div>
                        <h3>{group.title ?? group.sourceId}</h3>
                        <p className="schedule-import-group__meta">
                          Джерельний код: <span>{group.sourceId}</span>
                        </p>
                      </div>
                      <div className="schedule-import-group__controls">
                        <label>
                          Група призначення
                          <select
                            value={mapping?.targetGroupId ?? ""}
                            onChange={(event) => handleTargetChange(group.key, event.target.value)}
                            disabled={isSubmitting}
                            className={mapping?.targetGroupId ? "" : "schedule-import-group__select--invalid"}
                          >
                            <option value="">Оберіть групу…</option>
                            {groups.map((candidate) => (
                              <option key={candidate.code} value={candidate.code}>
                                {candidate.displayName}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="checkbox-field">
                          <input
                            type="checkbox"
                            checked={mapping?.clearExisting ?? false}
                            onChange={(event) => handleClearToggle(group.key, event.target.checked)}
                            disabled={isSubmitting}
                          />
                          <span>Очистити поточний розклад групи</span>
                        </label>
                      </div>
                    </div>
                    <div className="schedule-import-group__preview">
                      {group.entries.slice(0, MAX_PREVIEW_ITEMS).map((entry, index) => (
                        <div key={`${group.key}-${index}`} className="schedule-import-entry">
                          <div className="schedule-import-entry__time">
                            <span>{formatDay(entry.dayOfWeek)}</span>
                            <span>{entry.timeSlot}</span>
                            <span>{WEEK_VARIANT_LABEL[entry.weekType]}</span>
                          </div>
                          <div className="schedule-import-entry__main">
                            <strong>{entry.subject}</strong>
                            <span>{entry.classroom}</span>
                          </div>
                          <div className="schedule-import-entry__meta">
                            <span>{entry.teacherId}</span>
                            <span>{LESSON_TYPE_LABEL[entry.lessonType ?? "lecture"]}</span>
                            {entry.subgroups && entry.subgroups.length > 0 && (
                              <span>Підгруп: {entry.subgroups.length}</span>
                            )}
                          </div>
                        </div>
                      ))}
                      {group.entries.length > MAX_PREVIEW_ITEMS && (
                        <div className="schedule-import-entry schedule-import-entry--muted">
                          + {group.entries.length - MAX_PREVIEW_ITEMS} занять…
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        <div className="modal-actions schedule-import-modal__actions">
          <button
            type="button"
            className="btn btn--ghost"
            onClick={onClose}
            disabled={isSubmitting}
          >
            Скасувати
          </button>
          <button
            type="button"
            className="btn btn--primary"
            onClick={handleImport}
            disabled={
              isSubmitting || isParsing || parsedGroups.length === 0 || hasMissingTargets
            }
          >
            {isSubmitting ? "Імпортуємо…" : "Імпортувати"}
          </button>
        </div>
      </div>
    </div>
  );
};

function parseImportJson(text: string): ParsedImportGroup[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error("Некоректний JSON: не вдалося розпарсити файл");
  }

  const groups = extractGroupArray(parsed);
  if (groups.length > 0 && !isLegacyDayCollection(groups)) {
    return groups.map((groupData, index) => {
      if (!groupData || typeof groupData !== "object") {
        throw new Error(`Некоректна структура групи (позиція ${index + 1})`);
      }

      const record = groupData as Record<string, unknown>;
      const sourceId = pickGroupIdentifier(record, index);
      const title = pickGroupTitle(record);
      const entriesRaw = extractEntryArray(record);

      if (entriesRaw.length === 0) {
        throw new Error(`Група ${sourceId} не містить занять для імпорту`);
      }

      const entries = entriesRaw.map((entry, entryIndex) =>
        normalizeImportEntry(entry, sourceId, entryIndex)
      );

      return {
        key: `${sourceId}-${index}`,
        sourceId,
        title,
        entries
      } satisfies ParsedImportGroup;
    });
  }

  const legacyGroups = parseLegacyDaySchedule(parsed);
  if (legacyGroups.length > 0) {
    return legacyGroups;
  }

  throw new Error("Файл не містить даних про групи");
}

function extractGroupArray(payload: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(payload)) {
    return payload as Array<Record<string, unknown>>;
  }

  if (payload && typeof payload === "object") {
    const record = payload as Record<string, unknown>;
    const candidates = [record.groups, record.schedules, record.data];
    for (const candidate of candidates) {
      if (Array.isArray(candidate)) {
        return candidate as Array<Record<string, unknown>>;
      }
    }
  }

  return [];
}

function pickGroupIdentifier(record: Record<string, unknown>, index: number): string {
  const candidates = [
    record.code,
    record.groupId,
    record.group,
    record.id,
    record.name,
    (record as Record<string, unknown>)["група"],
    (record as Record<string, unknown>)["код"],
    (record as Record<string, unknown>)["код_групи"],
    (record as Record<string, unknown>)["group_code"],
    (record as Record<string, unknown>)["groupId"],
    (record as Record<string, unknown>)["group"],
    (record as Record<string, unknown>)["groupCode"]
  ];
  for (const candidate of candidates) {
    const value = toStringValue(candidate);
    if (value) {
      return value;
    }
  }
  return `group-${index + 1}`;
}

function pickGroupTitle(record: Record<string, unknown>): string | undefined {
  const candidates = [
    record.title,
    record.name,
    record.displayName,
    (record as Record<string, unknown>)["назва"],
    (record as Record<string, unknown>)["повнаНазва"],
    (record as Record<string, unknown>)["група"],
    (record as Record<string, unknown>)["group"],
    (record as Record<string, unknown>)["label"]
  ];
  for (const candidate of candidates) {
    const value = toStringValue(candidate);
    if (value) {
      return value;
    }
  }
  return undefined;
}

function extractEntryArray(record: Record<string, unknown>): unknown[] {
  const candidates = [
    record.entries,
    record.lessons,
    record.schedule,
    (record as Record<string, unknown>)["розклад"],
    (record as Record<string, unknown>)["заняття"],
    (record as Record<string, unknown>)["пари"]
  ];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate as unknown[];
    }
  }
  return [];
}

function isLegacyDayCollection(items: Array<Record<string, unknown>>): boolean {
  if (items.length === 0) {
    return false;
  }
  return items.every((item) => isLegacyDayItem(item));
}

function parseLegacyDaySchedule(payload: unknown): ParsedImportGroup[] {
  const detected = detectLegacyDayStructure(payload);
  if (!detected) {
    return [];
  }

  const { container, days } = detected;
  if (days.length === 0) {
    return [];
  }

  const groupId = resolveLegacyGroupId(container, days) ?? "json-import";
  const title = resolveLegacyGroupTitle(container, days);
  const defaultWeekType = resolveLegacyWeekType(container) ?? "variant1";

  const entries: ScheduleImportEntryPayload[] = [];

  days.forEach((dayRecord, dayIndex) => {
    const dayOfWeek = resolveLegacyDayOfWeek(dayRecord, dayIndex);
    if (dayOfWeek === null) {
      throw new Error(`Некоректний день тижня у секції №${dayIndex + 1}`);
    }

    const lessons = extractLegacyLessons(dayRecord);
    if (lessons.length === 0) {
      return;
    }

    const dayWeekType = resolveLegacyWeekType(dayRecord) ?? defaultWeekType;

    lessons.forEach((lesson, lessonIndex) => {
      const entry = normalizeLegacyLesson(
        lesson,
        dayOfWeek,
        dayWeekType,
        groupId,
        dayIndex,
        lessonIndex
      );
      entries.push(entry);
    });
  });

  if (entries.length === 0) {
    throw new Error("Файл не містить занять для імпорту");
  }

  return [
    {
      key: `${groupId}-legacy-${Date.now()}`,
      sourceId: groupId,
      title,
      entries
    }
  ];
}

function detectLegacyDayStructure(
  payload: unknown
): { container: Record<string, unknown> | null; days: Record<string, unknown>[] } | null {
  if (Array.isArray(payload)) {
    const dayItems = payload.filter((item) => isLegacyDayItem(item)) as Record<string, unknown>[];
    if (dayItems.length === payload.length && dayItems.length > 0) {
      return { container: null, days: dayItems };
    }
  }

  if (payload && typeof payload === "object") {
    const record = payload as Record<string, unknown>;
    const candidates = [
      record.days,
      record.schedule,
      record.entries,
      (record as Record<string, unknown>)["розклад"],
      (record as Record<string, unknown>)["дані"],
      (record as Record<string, unknown>)["data"]
    ];
    for (const candidate of candidates) {
      if (Array.isArray(candidate)) {
        const dayItems = candidate.filter((item) => isLegacyDayItem(item)) as Record<string, unknown>[];
        if (dayItems.length === candidate.length && dayItems.length > 0) {
          return { container: record, days: dayItems };
        }
      }
    }
  }

  return null;
}

function isLegacyDayItem(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object") {
    return false;
  }
  const record = value as Record<string, unknown>;
  const dayCandidate =
    record.dayOfWeek ??
    record.day ??
    (record as Record<string, unknown>)["день"] ??
    (record as Record<string, unknown>)["день_тижня"] ??
    record.weekday ??
    record.date;

  const lessons = extractLegacyLessons(record);
  return Boolean(dayCandidate) && lessons.length > 0;
}

function extractLegacyLessons(record: Record<string, unknown>): unknown[] {
  const candidates = [
    record.schedule,
    record.lessons,
    record.entries,
    (record as Record<string, unknown>)["розклад"],
    (record as Record<string, unknown>)["заняття"],
    (record as Record<string, unknown>)["пари"],
    (record as Record<string, unknown>)["lessons"],
    (record as Record<string, unknown>)["subjects"]
  ];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate as unknown[];
    }
  }
  return [];
}

function resolveLegacyGroupId(
  container: Record<string, unknown> | null,
  days: Record<string, unknown>[]
): string | null {
  const searchRecords: Array<Record<string, unknown>> = [];
  if (container) {
    searchRecords.push(container);
  }
  searchRecords.push(...days);
  days.forEach((day) => {
    const lessons = extractLegacyLessons(day);
    lessons.forEach((lesson) => {
      if (lesson && typeof lesson === "object") {
        searchRecords.push(lesson as Record<string, unknown>);
      }
    });
  });

  const groupKeys = [
    "groupId",
    "group",
    "code",
    "name",
    "group_code",
    "groupCode",
    "identifier",
    "label",
    "course",
    "клас",
    "клас_назва",
    "група",
    "код",
    "код_групи",
    "назва_групи"
  ];

  for (const record of searchRecords) {
    for (const key of groupKeys) {
      if (Object.prototype.hasOwnProperty.call(record, key)) {
        const value = toStringValue((record as Record<string, unknown>)[key]);
        if (value) {
          return value;
        }
      }
    }
  }

  return null;
}

function resolveLegacyGroupTitle(
  container: Record<string, unknown> | null,
  days: Record<string, unknown>[]
): string | undefined {
  const searchRecords = [container, ...days].filter(
    (item): item is Record<string, unknown> => Boolean(item)
  );

  const titleKeys = [
    "title",
    "displayName",
    "name",
    "label",
    "група",
    "назва",
    "повнаНазва"
  ];

  for (const record of searchRecords) {
    for (const key of titleKeys) {
      if (Object.prototype.hasOwnProperty.call(record, key)) {
        const value = toStringValue((record as Record<string, unknown>)[key]);
        if (value) {
          return value;
        }
      }
    }
  }

  return undefined;
}

function resolveLegacyDayOfWeek(
  record: Record<string, unknown>,
  fallbackIndex: number
): number | null {
  const candidates = [
    record.dayOfWeek,
    record.day,
    (record as Record<string, unknown>)["день"],
    (record as Record<string, unknown>)["день_тижня"],
    record.weekday
  ];

  for (const candidate of candidates) {
    const normalized = normalizeDay(candidate);
    if (normalized !== null) {
      return normalized;
    }
  }

  if (fallbackIndex >= 0 && fallbackIndex < 7) {
    return fallbackIndex;
  }

  return null;
}

function resolveLegacyWeekType(record: Record<string, unknown> | null): WeekVariant | null {
  if (!record) {
    return null;
  }
  const candidates = [
    record.weekType,
    record.week,
    record.variant,
    (record as Record<string, unknown>)["тиждень"],
    (record as Record<string, unknown>)["варіант"],
    (record as Record<string, unknown>)["парність"],
    (record as Record<string, unknown>)["week"],
    (record as Record<string, unknown>)["week_type"]
  ];

  for (const candidate of candidates) {
    const normalized = normalizeWeekType(candidate);
    if (normalized) {
      return normalized;
    }
    if (typeof candidate === "string") {
      const trimmed = candidate.trim().toLowerCase();
      if (trimmed.includes("обид")) {
        return "variant1";
      }
    }
  }

  return null;
}

function normalizeLegacyLesson(
  rawLesson: unknown,
  dayOfWeek: number,
  weekType: WeekVariant,
  groupId: string,
  dayIndex: number,
  lessonIndex: number
): ScheduleImportEntryPayload {
  if (!rawLesson || typeof rawLesson !== "object") {
    throw new Error(
      `Некоректний запис у секції дня №${dayIndex + 1}, пара №${lessonIndex + 1}`
    );
  }

  const lesson = rawLesson as Record<string, unknown>;

  const subject =
    toStringValue(lesson.subject) ??
    toStringValue((lesson as Record<string, unknown>)["предмет"]) ??
    toStringValue((lesson as Record<string, unknown>)["назва"]) ??
    toStringValue((lesson as Record<string, unknown>)["discipline"]);
  if (!subject) {
    throw new Error(
      `Відсутня назва предмету (день ${formatDay(dayOfWeek)}, пара №${lessonIndex + 1})`
    );
  }

  const teacher =
    toStringValue(lesson.teacher) ??
    toStringValue((lesson as Record<string, unknown>)["викладач"]) ??
    toStringValue((lesson as Record<string, unknown>)["лектор"]) ??
    toStringValue((lesson as Record<string, unknown>)["teacherId"]);
  if (!teacher) {
    throw new Error(
      `Відсутній викладач (день ${formatDay(dayOfWeek)}, пара №${lessonIndex + 1})`
    );
  }

  const classroom =
    toStringValue(lesson.classroom) ??
    toStringValue((lesson as Record<string, unknown>)["аудиторія"]) ??
    toStringValue((lesson as Record<string, unknown>)["ауд."]) ??
    toStringValue((lesson as Record<string, unknown>)["aud"]);
  if (!classroom) {
    throw new Error(
      `Відсутня аудиторія (день ${formatDay(dayOfWeek)}, пара №${lessonIndex + 1})`
    );
  }

  const timeCandidate =
    lesson.timeSlot ??
    lesson.slot ??
    (lesson as Record<string, unknown>)["№_пари"] ??
    (lesson as Record<string, unknown>)["пара"] ??
    (lesson as Record<string, unknown>)["номер"] ??
    (lesson as Record<string, unknown>)["time"] ??
    (lesson as Record<string, unknown>)["час"];

  const timeSlot = normalizeTimeSlot(timeCandidate);
  if (!timeSlot) {
    throw new Error(
      `Некоректний часовий слот (день ${formatDay(dayOfWeek)}, пара №${lessonIndex + 1})`
    );
  }

  const lessonType =
    normalizeLessonType(lesson.lessonType ?? lesson.type ?? (lesson as Record<string, unknown>)["тип_заняття"]) ??
    normalizeLessonType((lesson as Record<string, unknown>)["тип"]);

  const isStreamLecture = coerceBoolean(
    lesson.isStreamLecture ??
      lesson.stream ??
      (lesson as Record<string, unknown>)["потік"] ??
      (lesson as Record<string, unknown>)["поток"]
  );

  return {
    subject,
    teacherId: teacher,
    classroom,
    dayOfWeek,
    timeSlot: timeSlot as ScheduleImportEntryPayload["timeSlot"],
    weekType,
    lessonType,
    isStreamLecture
  } satisfies ScheduleImportEntryPayload;
}

function coerceBoolean(raw: unknown): boolean | undefined {
  if (raw === null || raw === undefined) {
    return undefined;
  }
  if (typeof raw === "boolean") {
    return raw;
  }
  if (typeof raw === "number") {
    if (raw === 1) {
      return true;
    }
    if (raw === 0) {
      return false;
    }
  }
  if (typeof raw === "string") {
    const normalized = raw.trim().toLowerCase();
    if (["true", "yes", "1", "так", "y"].includes(normalized)) {
      return true;
    }
    if (["false", "no", "0", "ні", "n"].includes(normalized)) {
      return false;
    }
  }
  return undefined;
}

function normalizeImportEntry(
  rawEntry: unknown,
  groupId: string,
  entryIndex: number
): ScheduleImportEntryPayload {
  if (!rawEntry || typeof rawEntry !== "object") {
    throw new Error(
      `Некоректний формат заняття №${entryIndex + 1} для групи ${groupId}`
    );
  }

  const record = rawEntry as Record<string, unknown>;

  const subject = toStringValue(record.subject) ?? toStringValue(record.name);
  if (!subject) {
    throw new Error(
      `Відсутня назва предмету (група ${groupId}, заняття №${entryIndex + 1})`
    );
  }

  const teacherId = toStringValue(record.teacherId) ?? toStringValue(record.teacher);
  if (!teacherId) {
    throw new Error(
      `Відсутній викладач (група ${groupId}, заняття №${entryIndex + 1})`
    );
  }

  const classroom = toStringValue(record.classroom) ?? toStringValue(record.room);
  if (!classroom) {
    throw new Error(
      `Відсутня аудиторія (група ${groupId}, заняття №${entryIndex + 1})`
    );
  }

  const dayOfWeek = normalizeDay(record.dayOfWeek ?? record.day ?? record.weekday);
  if (dayOfWeek === null) {
    throw new Error(
      `Некоректний день тижня (група ${groupId}, заняття №${entryIndex + 1})`
    );
  }

  const timeSlot = normalizeTimeSlot(record.timeSlot ?? record.time ?? record.slot);
  if (!timeSlot) {
    throw new Error(
      `Некоректний часовий слот (група ${groupId}, заняття №${entryIndex + 1})`
    );
  }

  const weekType = normalizeWeekType(record.weekType ?? record.variant ?? record.week);
  if (!weekType) {
    throw new Error(
      `Некоректний тип тижня (група ${groupId}, заняття №${entryIndex + 1})`
    );
  }

  const lessonType = normalizeLessonType(record.lessonType ?? record.type);
  const isStreamLecture = typeof record.isStreamLecture === "boolean" ? record.isStreamLecture : undefined;

  let subgroups: ScheduleImportEntryPayload["subgroups"];
  if (Array.isArray(record.subgroups)) {
    subgroups = record.subgroups.map((item, subgroupIndex) => {
      if (!item || typeof item !== "object") {
        throw new Error(
          `Некоректна підгрупа (група ${groupId}, заняття №${entryIndex + 1})`
        );
      }
      const subgroupRecord = item as Record<string, unknown>;
      const subgroupSubject = toStringValue(subgroupRecord.subject) ?? subject;
      const subgroupTeacher =
        toStringValue(subgroupRecord.teacherId) ?? toStringValue(subgroupRecord.teacher) ?? teacherId;
      const subgroupClassroom =
        toStringValue(subgroupRecord.classroom) ?? toStringValue(subgroupRecord.room) ?? classroom;
      const subgroupName =
        toStringValue(subgroupRecord.name) ?? `subgroup-${subgroupIndex + 1}`;
      if (!subgroupSubject || !subgroupTeacher || !subgroupClassroom) {
        throw new Error(
          `Некоректні дані підгрупи (група ${groupId}, заняття №${entryIndex + 1})`
        );
      }
      return {
        name: subgroupName,
        subject: subgroupSubject,
        teacherId: subgroupTeacher,
        classroom: subgroupClassroom,
        lessonType: normalizeLessonType(subgroupRecord.lessonType ?? subgroupRecord.type) ?? lessonType,
        isActive:
          typeof subgroupRecord.isActive === "boolean" ? subgroupRecord.isActive : undefined
      };
    });
  }

  return {
    subject,
    teacherId,
    classroom,
    dayOfWeek,
    timeSlot: timeSlot as ScheduleImportEntryPayload["timeSlot"],
    weekType,
    lessonType,
    isStreamLecture,
    subgroups
  } satisfies ScheduleImportEntryPayload;
}

function toStringValue(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  const normalized = String(value).trim();
  return normalized.length > 0 ? normalized : null;
}

function normalizeDay(raw: unknown): number | null {
  if (typeof raw === "number") {
    if (Number.isInteger(raw)) {
      if (raw >= 0 && raw <= 6) {
        return raw;
      }
      if (raw >= 1 && raw <= 7) {
        return raw - 1;
      }
    }
    return null;
  }

  if (typeof raw === "string") {
    const trimmed = raw.trim().toLowerCase();
    if (DAY_NAME_MAP.has(trimmed)) {
      return DAY_NAME_MAP.get(trimmed) ?? null;
    }
    const numeric = Number(trimmed);
    if (!Number.isNaN(numeric)) {
      return normalizeDay(numeric);
    }
  }

  return null;
}

function normalizeTimeSlot(raw: unknown): string | null {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (TIME_SLOT_SET.has(trimmed)) {
      return trimmed;
    }
    const numeric = Number(trimmed);
    if (!Number.isNaN(numeric)) {
      return normalizeTimeSlot(numeric);
    }
    return null;
  }

  if (typeof raw === "number") {
    if (!Number.isInteger(raw)) {
      return null;
    }
    const index = raw >= 1 ? raw - 1 : raw;
    if (index >= 0 && index < TIME_SLOTS.length) {
      return TIME_SLOTS[index];
    }
  }

  return null;
}

function normalizeWeekType(raw: unknown): WeekVariant | null {
  if (typeof raw === "string") {
    const trimmed = raw.trim().toLowerCase();
    if (WEEK_VARIANTS.includes(trimmed as WeekVariant)) {
      return trimmed as WeekVariant;
    }
    if (["1", "перша", "перший", "odd", "week1", "п"].includes(trimmed)) {
      return "variant1";
    }
    if (["2", "друга", "другий", "even", "week2", "ч"].includes(trimmed)) {
      return "variant2";
    }
  }

  if (typeof raw === "number") {
    if (raw === 1) {
      return "variant1";
    }
    if (raw === 2) {
      return "variant2";
    }
  }

  return null;
}

function normalizeLessonType(raw: unknown): LessonType | undefined {
  if (raw === null || raw === undefined) {
    return undefined;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim().toLowerCase();
    const cleaned = trimmed.replace(/\./g, "");
    if (
      cleaned === "lecture" ||
      cleaned === "лекція" ||
      cleaned === "лекция" ||
      cleaned === "лек" ||
      cleaned === "лк" ||
      cleaned === "л"
    ) {
      return "lecture";
    }
    if (
      cleaned === "seminar" ||
      cleaned === "семінар" ||
      cleaned === "сем" ||
      cleaned === "семинар" ||
      cleaned === "практика" ||
      cleaned === "практичне" ||
      cleaned === "практична" ||
      cleaned === "практ" ||
      cleaned === "пз" ||
      cleaned === "lab" ||
      cleaned === "лаб" ||
      cleaned === "лабораторна" ||
      cleaned === "лабораторне" ||
      cleaned === "англ" ||
      cleaned.includes("інозем")
    ) {
      return "seminar";
    }
  }
  return undefined;
}

function formatDay(dayIndex: number): string {
  return DAY_LABELS[dayIndex] ?? `День ${dayIndex}`;
}

export default ScheduleImportModal;
