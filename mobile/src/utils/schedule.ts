import type { DaySchedule, ScheduleEntry, TimeSlot, WeekVariant } from "@/types";

const DAY_NAMES = [
  "Понеділок",
  "Вівторок",
  "Середа",
  "Четвер",
  "П’ятниця",
  "Субота",
  "Неділя"
];

export interface DayScheduleWithLabel extends DaySchedule {
  label: string;
}

export const groupScheduleByDay = (entries: ScheduleEntry[]): DayScheduleWithLabel[] => {
  const buckets = new Map<number, ScheduleEntry[]>();
  entries.forEach((entry) => {
    const dayEntries = buckets.get(entry.dayOfWeek) ?? [];
    dayEntries.push(entry);
    buckets.set(entry.dayOfWeek, dayEntries);
  });

  return Array.from(buckets.entries())
    .sort(([a], [b]) => a - b)
    .map(([dayOfWeek, dayEntries]) => ({
      dayOfWeek,
      label: DAY_NAMES[dayOfWeek] ?? `День ${dayOfWeek + 1}`,
      entries: [...dayEntries].sort(compareEntries)
    }));
};

export const filterByWeekVariant = (entries: ScheduleEntry[], variant: WeekVariant) =>
  entries.filter((entry) => entry.weekType === variant);

const compareEntries = (a: ScheduleEntry, b: ScheduleEntry) => {
  if (a.dayOfWeek !== b.dayOfWeek) {
    return a.dayOfWeek - b.dayOfWeek;
  }
  const slotDiff = compareTimeSlots(a.timeSlot, b.timeSlot);
  if (slotDiff !== 0) {
    return slotDiff;
  }
  return a.subject.localeCompare(b.subject);
};

const SLOT_INDEX_CACHE = new Map<TimeSlot, number>();

const getTimeSlotIndex = (slot: TimeSlot) => {
  const existing = SLOT_INDEX_CACHE.get(slot);
  if (typeof existing === "number") {
    return existing;
  }
  const pattern = /^([0-9]{2}):([0-9]{2})/;
  const match = slot.match(pattern);
  if (!match) {
    return Number.MAX_SAFE_INTEGER;
  }
  const hours = Number.parseInt(match[1] ?? "0", 10);
  const minutes = Number.parseInt(match[2] ?? "0", 10);
  const total = hours * 60 + minutes;
  SLOT_INDEX_CACHE.set(slot, total);
  return total;
};

export const compareTimeSlots = (a: TimeSlot, b: TimeSlot) =>
  getTimeSlotIndex(a) - getTimeSlotIndex(b);
