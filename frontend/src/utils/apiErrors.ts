import { isAxiosError } from "axios";
import type { ScheduleConflict } from "../types";

export interface ParsedApiError {
  message: string;
  status?: number;
  conflicts?: ScheduleConflict[];
}

type ApiErrorResponse = {
  message?: string;
  conflicts?: unknown;
};

const isConflictArray = (value: unknown): value is ScheduleConflict[] => {
  return (
    Array.isArray(value) &&
    value.every(
      (item) =>
        item !== null &&
        typeof item === "object" &&
        "teacherId" in item &&
        "timeSlot" in item &&
        "weekType" in item
    )
  );
};

export const parseApiError = (error: unknown, fallbackMessage: string): ParsedApiError => {
  if (isAxiosError<ApiErrorResponse>(error)) {
    const status = error.response?.status;
    const data = error.response?.data;
    const conflicts = data?.conflicts;
    return {
      message: data?.message ?? fallbackMessage,
      status,
      conflicts: isConflictArray(conflicts) ? conflicts : undefined
    };
  }

  if (error instanceof Error) {
    return { message: error.message };
  }

  return { message: fallbackMessage };
};
