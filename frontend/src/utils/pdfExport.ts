import type { WeekVariant } from "../types";
import { WEEK_VARIANTS } from "../types";

const EXPORT_ROUTE = "/api/schedule/export/pdf";

const sanitize = (value: string) => value.trim();

export const openSchedulePdf = (groupIds: string[], weekVariants: WeekVariant[]): void => {
  const normalizedGroups = Array.from(
    new Set(groupIds.map(sanitize).filter((groupId) => groupId.length > 0))
  );

  if (normalizedGroups.length === 0) {
    throw new Error("Потрібно обрати щонайменше одну групу для експорту.");
  }

  const variants = weekVariants.length > 0 ? [...weekVariants] : [...WEEK_VARIANTS];
  const url = buildExportUrl(normalizedGroups, variants);

  const target = window.open(url, "_blank", "noopener");
  if (!target) {
    throw new Error(
      "Браузер заблокував відкриття PDF. Дозвольте спливаючі вікна та спробуйте ще раз."
    );
  }
  target.focus?.();
};

const buildExportUrl = (groups: string[], variants: WeekVariant[]): string => {
  const base = new URL(EXPORT_ROUTE, window.location.origin);
  groups.forEach((groupId) => base.searchParams.append("groupId", groupId));
  variants.forEach((variant) => base.searchParams.append("weekVariant", variant));
  base.searchParams.set("ts", Date.now().toString());
  return base.toString();
};
