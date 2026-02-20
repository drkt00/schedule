import type { StudyCalendarSettings, WeekVariant } from "../types";

const MS_IN_DAY = 24 * 60 * 60 * 1000;
const SETTINGS_STORAGE_KEY = "study-calendar-settings";
const DEFAULT_STUDY_CALENDAR_SETTINGS: StudyCalendarSettings = {
  studyStartDate: "2025-09-01",
  startWeekVariant: "variant1"
};

const DAY_INDEX_MAP: Record<number, number | null> = {
  0: null, // Sunday
  1: 0, // Monday
  2: 1,
  3: 2,
  4: 3,
  5: 4,
  6: null // Saturday
};

const startOfDay = (date: Date): Date => {
  const normalized = new Date(date);
  normalized.setHours(0, 0, 0, 0);
  return normalized;
};

const isWeekVariant = (value: unknown): value is WeekVariant => {
  return value === "variant1" || value === "variant2";
};

const readSettingsFromStorage = (): StudyCalendarSettings | null => {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<StudyCalendarSettings>;
    if (
      typeof parsed.studyStartDate !== "string" ||
      parsed.studyStartDate.trim().length === 0 ||
      !isWeekVariant(parsed.startWeekVariant)
    ) {
      return null;
    }
    return {
      studyStartDate: parsed.studyStartDate,
      startWeekVariant: parsed.startWeekVariant
    };
  } catch (error) {
    return null;
  }
};

let studyCalendarSettings: StudyCalendarSettings =
  readSettingsFromStorage() ?? DEFAULT_STUDY_CALENDAR_SETTINGS;

const addDays = (date: Date, days: number): Date => {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
};

export const toDateInputValue = (date: Date): string => {
  const normalized = new Date(date.getTime() - date.getTimezoneOffset() * 60 * 1000);
  return normalized.toISOString().slice(0, 10);
};

export const parseDateInputValue = (value: string): Date | null => {
  if (!value) {
    return null;
  }
  const [year, month, day] = value.split("-").map(Number);
  if (
    typeof year !== "number" ||
    typeof month !== "number" ||
    typeof day !== "number" ||
    Number.isNaN(year) ||
    Number.isNaN(month) ||
    Number.isNaN(day)
  ) {
    return null;
  }
  const date = new Date(year, month - 1, day);
  return Number.isNaN(date.getTime()) ? null : date;
};

export const getScheduleDayIndex = (date: Date): number | null => {
  const day = date.getDay();
  return DAY_INDEX_MAP[day] ?? null;
};

export const applyStudyCalendarSettings = (settings: StudyCalendarSettings) => {
  studyCalendarSettings = {
    studyStartDate: settings.studyStartDate,
    startWeekVariant: settings.startWeekVariant
  };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(studyCalendarSettings));
    } catch (error) {
      // ignore storage failures
    }
  }
};

export const getStudyCalendarSettings = (): StudyCalendarSettings => ({
  ...studyCalendarSettings
});

export const getWeekVariantForDate = (date: Date): WeekVariant => {
  const startDate = parseDateInputValue(studyCalendarSettings.studyStartDate);
  if (!startDate) {
    return studyCalendarSettings.startWeekVariant;
  }

  const target = startOfDay(date).getTime();
  const anchor = startOfDay(startDate).getTime();
  const weeksDiff = Math.floor((target - anchor) / (7 * MS_IN_DAY));
  const normalizedParity = ((weeksDiff % 2) + 2) % 2;

  if (normalizedParity === 0) {
    return studyCalendarSettings.startWeekVariant;
  }
  return studyCalendarSettings.startWeekVariant === "variant1" ? "variant2" : "variant1";
};

export const findNextMatchingDate = (
  dayOfWeek: number,
  weekType: WeekVariant,
  reference: Date = new Date()
): Date | null => {
  const base = startOfDay(reference);
  const targetIndex = Math.max(0, Math.min(4, dayOfWeek));

  for (let offset = 0; offset < 28; offset += 1) {
    const candidate = addDays(base, offset);
    if (getScheduleDayIndex(candidate) !== targetIndex) {
      continue;
    }
    if (getWeekVariantForDate(candidate) !== weekType) {
      continue;
    }
    return candidate;
  }
  return null;
};
