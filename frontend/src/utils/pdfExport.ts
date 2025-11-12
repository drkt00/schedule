import { isAxiosError } from "axios";
import type { WeekVariant } from "../types";
import { WEEK_VARIANTS } from "../types";
import api from "../api/client";
import { useAuthStore } from "../store/authStore";

const EXPORT_ROUTE = "/schedule/export/pdf";
const ERROR_PREFIX = "Не вдалося сформувати PDF.";

const sanitize = (value: string) => value.trim();

export const openSchedulePdf = async (
  groupIds: string[],
  weekVariants: WeekVariant[]
): Promise<void> => {
  const normalizedGroups = Array.from(
    new Set(groupIds.map(sanitize).filter((groupId) => groupId.length > 0))
  );

  if (normalizedGroups.length === 0) {
    throw new Error("Потрібно обрати щонайменше одну групу для експорту.");
  }

  const variants = weekVariants.length > 0 ? [...weekVariants] : [...WEEK_VARIANTS];
  const requestPath = buildExportPath(normalizedGroups, variants);

  ensureTokenAvailable();

  const popup = window.open("", "_blank", "noopener");
  if (!popup) {
    throw new Error(
      "Браузер заблокував відкриття PDF. Дозвольте спливаючі вікна та спробуйте ще раз."
    );
  }

  try {
    const response = await api.get<Blob>(requestPath, {
      responseType: "blob"
    });

    const blob = response.data;
    const blobUrl = URL.createObjectURL(blob);
    popup.location.href = blobUrl;
    popup.focus?.();

    // Clean up the temporary object URL after the PDF loads.
    setTimeout(() => {
      URL.revokeObjectURL(blobUrl);
    }, 120_000);
  } catch (error) {
    popup.close();
    throw new Error(resolveErrorMessage(error));
  }
};

const buildExportPath = (groups: string[], variants: WeekVariant[]): string => {
  const params = new URLSearchParams();
  groups.forEach((groupId) => params.append("groupId", groupId));
  variants.forEach((variant) => params.append("weekVariant", variant));
  params.set("ts", Date.now().toString());
  return `${EXPORT_ROUTE}?${params.toString()}`;
};

const ensureTokenAvailable = () => {
  const { token } = useAuthStore.getState();
  if (!token) {
    throw new Error("Сесію завершено. Увійдіть знову, щоб експортувати PDF.");
  }
};

const resolveErrorMessage = (error: unknown): string => {
  if (isAxiosError<{ message?: string }>(error)) {
    return error.response?.data?.message ?? ERROR_PREFIX;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return ERROR_PREFIX;
};
