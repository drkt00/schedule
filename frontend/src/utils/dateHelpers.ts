import type { WeekVariant } from "../types";

const MS_IN_DAY = 24 * 60 * 60 * 1000;

const DAY_INDEX_MAP: Record<number, number | null> = {
  0: null, // Sunday
  1: 0, // Monday
  2: 1,
  3: 2,
  4: 3,
  5: 4,
  6: null // Saturday
};

const WEEK_VARIANT_BY_PARITY: Record<number, WeekVariant> = {
  0: "variant2",
  1: "variant1"
};

const isoWeekNumber = (date: Date): number => {
  const temp = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = temp.getUTCDay() || 7;
  temp.setUTCDate(temp.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(temp.getUTCFullYear(), 0, 1));
  return Math.ceil(((temp.getTime() - yearStart.getTime()) / MS_IN_DAY + 1) / 7);
};

const startOfDay = (date: Date): Date => {
  const normalized = new Date(date);
  normalized.setHours(0, 0, 0, 0);
  return normalized;
};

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

export const getWeekVariantForDate = (date: Date): WeekVariant => {
  const parity = isoWeekNumber(date) % 2;
  return WEEK_VARIANT_BY_PARITY[parity as 0 | 1];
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
