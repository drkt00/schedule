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

  try {
    const response = await api.get<Blob>(requestPath, {
      responseType: "blob"
    });

    const blob = response.data;
    const disposition = response.headers["content-disposition"];
    const fileName = disposition ? extractFileName(disposition) : buildFallbackFileName();

    const blobUrl = URL.createObjectURL(blob);
    triggerDownload(blobUrl, fileName);

    setTimeout(() => {
      URL.revokeObjectURL(blobUrl);
    }, 120_000);
  } catch (error) {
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

const triggerDownload = (blobUrl: string, fileName: string) => {
  const link = document.createElement("a");
  link.href = blobUrl;
  link.download = fileName;
  link.rel = "noopener";
  link.style.display = "none";

  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
};

const extractFileName = (disposition: string): string => {
  const match = /filename\*=UTF-8''(?<utfName>[^;]+)|filename="?(?<name>[^";]+)"?/i.exec(disposition);
  if (!match) {
    return buildFallbackFileName();
  }

  const utfName = match.groups?.utfName;
  if (utfName) {
    try {
      return decodeURIComponent(utfName);
    } catch (error) {
      console.warn("Failed to decode UTF filename", error);
    }
  }

  const asciiName = match.groups?.name;
  if (asciiName) {
    return asciiName.trim();
  }

  return buildFallbackFileName();
};

const buildFallbackFileName = () => {
  const now = new Date();
  const pad = (value: number) => value.toString().padStart(2, "0");
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(
    now.getHours()
  )}${pad(now.getMinutes())}`;
  return `rozklad-${stamp}.pdf`;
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
