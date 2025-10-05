import type { ScheduleConflict } from "../types";
import { WEEK_VARIANT_LABEL } from "../types";

const DAY_FULL_LABELS = [
  "Понеділок",
  "Вівторок",
  "Середа",
  "Четвер",
  "П’ятниця",
  "Субота",
  "Неділя"
];

export const describeScheduleConflict = (conflict: ScheduleConflict): string => {
  const dayLabel = DAY_FULL_LABELS[conflict.dayOfWeek] ?? `День ${conflict.dayOfWeek + 1}`;
  const weekLabel = WEEK_VARIANT_LABEL[conflict.weekType] ?? conflict.weekType;
  const teacherLabel = conflict.teacherName ?? conflict.teacherId;
  const subgroupLabel = conflict.subgroupName ? `, підгрупа ${conflict.subgroupName}` : "";

  if (conflict.type === "teacher") {
    return `${dayLabel}, ${conflict.timeSlot}, ${weekLabel}: викладач ${teacherLabel} вже веде ${conflict.entrySubject} для групи ${conflict.entryGroupId}${subgroupLabel}. Поточна аудиторія: ${conflict.existingClassroom}, запропонована: ${conflict.candidateClassroom}.`;
  }

  return `${dayLabel}, ${conflict.timeSlot}, ${weekLabel}: аудиторія ${conflict.existingClassroom} зайнята парою ${conflict.entrySubject} групи ${conflict.entryGroupId}${subgroupLabel}. Викладач: ${teacherLabel}, запропонована аудиторія: ${conflict.candidateClassroom}.`;
};
