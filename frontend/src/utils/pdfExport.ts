import api from "../api/client";
import type { ScheduleEntry, ScheduleSubgroup, WeekVariant } from "../types";
import {
  LESSON_TYPE_LABEL,
  TIME_SLOTS,
  WEEK_VARIANT_LABEL,
  WEEK_VARIANTS
} from "../types";

const DAY_LABELS = ["Понеділок", "Вівторок", "Середа", "Четвер", "П'ятниця"] as const;

let cachedPdfMake: PdfMakeModule | null = null;
let loadingPromise: Promise<PdfMakeModule> | null = null;

interface SchedulePdfGroupData {
  groupId: string;
  groupName?: string;
  entries: ScheduleEntry[];
}

interface SchedulePdfOptions {
  weekVariants: WeekVariant[];
  generatedAt?: Date;
  createdBy?: string;
}

type PdfDocGenerator = {
  getBase64: (callback: (data: string) => void) => void;
};

type PdfMakeModule = {
  createPdf: (definition: unknown) => PdfDocGenerator;
  vfs?: Record<string, string>;
  fonts?: Record<string, unknown>;
};

const formatTeacherLabel = (teacherId?: string | null, teacherName?: string | null): string => {
  if (!teacherId && !teacherName) {
    return "";
  }
  if (teacherName && teacherId) {
    return `${teacherName} (${teacherId})`;
  }
  return teacherName ?? teacherId ?? "";
};

const describeSubgroup = (entry: ScheduleEntry, subgroup: ScheduleSubgroup): string => {
  if (subgroup.isActive === false) {
    return "";
  }

  const labelPrefix = subgroup.name ? `${subgroup.name}: ` : "";
  const subject = subgroup.subject || entry.subject;
  const teacher = formatTeacherLabel(subgroup.teacherId, subgroup.teacherName);
  const classroom = subgroup.classroom || entry.classroom;
  const lessonType = subgroup.lessonType ? LESSON_TYPE_LABEL[subgroup.lessonType] : null;
  const parts = [
    lessonType ? `${subject} (${lessonType.toLowerCase()})` : subject,
    teacher,
    classroom ? `Ауд. ${classroom}` : ""
  ].filter((part) => part && part.trim().length > 0);

  if (parts.length === 0) {
    return "";
  }

  return `${labelPrefix}${parts.join(" — ")}`;
};

const describeLesson = (entry: ScheduleEntry): string => {
  const activeSubgroups = entry.subgroups?.filter((subgroup) => subgroup && subgroup.isActive !== false) ?? [];
  if (activeSubgroups.length > 0) {
    return activeSubgroups
      .map((subgroup) => describeSubgroup(entry, subgroup))
      .filter((line) => line.length > 0)
      .join("\n");
  }

  const teacher = formatTeacherLabel(entry.teacherId, entry.teacherName);
  const classroom = entry.classroom ? `Ауд. ${entry.classroom}` : "";
  const lessonType = entry.lessonType ? LESSON_TYPE_LABEL[entry.lessonType] : null;
  const baseSubject = lessonType ? `${entry.subject} (${lessonType.toLowerCase()})` : entry.subject;
  const streamLabel = entry.isStreamLecture ? "Потік" : "";
  const parts = [streamLabel, baseSubject, teacher, classroom]
    .filter((part) => part && part.trim().length > 0)
    .map((part) => part.trim());
  return parts.join("\n");
};

const buildCellValue = (entries: ScheduleEntry[]): string => {
  if (entries.length === 0) {
    return "";
  }
  return entries.map(describeLesson).filter((value) => value.length > 0).join("\n\n");
};

const buildTableBody = (entries: ScheduleEntry[], variant: WeekVariant): Array<Array<string | { text: string; style: string }>> => {
  const filtered = entries.filter((entry) => entry.weekType === variant);
  const headerRow = [
    { text: "Час", style: "tableHeader" },
    ...DAY_LABELS.map((label) => ({ text: label, style: "tableHeader" }))
  ];

  const rows = TIME_SLOTS.map((slot) => {
    const row: string[] = [slot];
    for (let dayIndex = 0; dayIndex < DAY_LABELS.length; dayIndex += 1) {
      const cellEntries = filtered.filter(
        (entry) => entry.dayOfWeek === dayIndex && entry.timeSlot === slot
      );
      row.push(buildCellValue(cellEntries));
    }
    return row;
  });

  return [headerRow, ...rows];
};

const formatTimestamp = (value: Date): string => {
  return value.toLocaleString("uk-UA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
};

const resolveFileName = (groups: SchedulePdfGroupData[], generatedAt: Date): string => {
  const pad = (num: number) => num.toString().padStart(2, "0");
  const year = generatedAt.getFullYear();
  const month = pad(generatedAt.getMonth() + 1);
  const day = pad(generatedAt.getDate());
  const hour = pad(generatedAt.getHours());
  const minute = pad(generatedAt.getMinutes());
  const suffix = groups.length === 1 ? groups[0].groupId : `${groups.length}-groups`;
  return `rozklad-${suffix}-${year}${month}${day}-${hour}${minute}.pdf`;
};

const loadPdfMake = async (): Promise<PdfMakeModule> => {
  if (cachedPdfMake) {
    return cachedPdfMake;
  }

  if (!loadingPromise) {
    loadingPromise = (async () => {
      const [pdfMakeModule, fontsModule] = await Promise.all([
        import("pdfmake/build/pdfmake.js"),
        import("pdfmake/build/vfs_fonts.js")
      ]);

      const pdfMakeCandidates = [
        (pdfMakeModule as Record<string, unknown> | null | undefined)?.default,
        (pdfMakeModule as Record<string, unknown> | null | undefined)?.pdfMake,
        pdfMakeModule
      ].filter((candidate): candidate is PdfMakeModule =>
        typeof (candidate as PdfMakeModule | undefined)?.createPdf === "function"
      );

      const pdfMake = pdfMakeCandidates[0];
      if (!pdfMake) {
        throw new Error("Модуль pdfMake недоступний для експорту.");
      }

      const fontsSource = (fontsModule as Record<string, unknown> | null | undefined)?.default ?? fontsModule;
      const vfs =
        (fontsSource as { pdfMake?: { vfs?: Record<string, string> } })?.pdfMake?.vfs ??
        (fontsSource as { vfs?: Record<string, string> })?.vfs;

      if (vfs && (!pdfMake.vfs || Object.keys(pdfMake.vfs).length === 0)) {
        pdfMake.vfs = vfs;
      }

      pdfMake.fonts = {
        ...(pdfMake.fonts ?? {}),
        Roboto: {
          normal: "Roboto-Regular.ttf",
          bold: "Roboto-Medium.ttf",
          italics: "Roboto-Italic.ttf",
          bolditalics: "Roboto-MediumItalic.ttf"
        }
      };

      cachedPdfMake = pdfMake;
      return pdfMake;
    })();
  }

  try {
    const result = await loadingPromise;
    return result;
  } finally {
    loadingPromise = null;
  }
};

export const preloadPdfMake = async (): Promise<void> => {
  try {
    await loadPdfMake();
  } catch (error) {
    console.error("Не вдалося попередньо завантажити pdfmake", error);
  }
};

export const generateSchedulePdf = async (
  groups: SchedulePdfGroupData[],
  options: SchedulePdfOptions
): Promise<void> => {
  if (groups.length === 0) {
    return;
  }

  const pdfMake = await loadPdfMake();

  const resolvedVariants = options.weekVariants.length > 0 ? options.weekVariants : WEEK_VARIANTS;
  const generatedAt = options.generatedAt ?? new Date();

  const content: unknown[] = [
    { text: "Витяг з розкладу", style: "docTitle" },
    {
      text: `Створено: ${formatTimestamp(generatedAt)}${options.createdBy ? ` • ${options.createdBy}` : ""}`,
      style: "docMeta",
      margin: [0, 0, 0, 12]
    }
  ];

  groups.forEach((group, groupIndex) => {
    resolvedVariants.forEach((variant, variantIndex) => {
      const sectionMarginTop = groupIndex === 0 && variantIndex === 0 ? 0 : 16;
      const groupTitle = group.groupName ? `${group.groupName} (${group.groupId})` : group.groupId;

      content.push({ text: groupTitle, style: "sectionTitle", margin: [0, sectionMarginTop, 0, 4] });
      content.push({ text: `Тиждень: ${WEEK_VARIANT_LABEL[variant]}`, style: "sectionMeta", margin: [0, 0, 0, 6] });

      const body = buildTableBody(group.entries, variant);
      const hasData = body.slice(1).some((row) => row.slice(1).some((cell) => typeof cell === "string" && cell.trim().length > 0));

      if (!hasData) {
        content.push({ text: "Для обраного тижня відсутні заняття.", style: "emptyNotice", margin: [0, 0, 0, 6] });
        return;
      }

      content.push({
        table: {
          headerRows: 1,
          widths: [60, "*", "*", "*", "*", "*"],
          body
        },
        layout: {
          fillColor: (rowIndex: number) => (rowIndex === 0 ? "#e2e8f0" : null)
        },
        style: "scheduleTable",
        margin: [0, 0, 0, 6]
      });
    });
  });

  content.push({ text: "Документ сформовано автоматично за даними редактора розкладу.", style: "docFooter", margin: [0, 12, 0, 0] });

  const docDefinition = {
    pageOrientation: "landscape" as const,
    pageMargins: [32, 32, 32, 40] as const,
    defaultStyle: {
      font: "Roboto"
    },
    styles: {
      docTitle: { fontSize: 18, bold: true, color: "#1f2937" },
      docMeta: { fontSize: 10, color: "#475569" },
      sectionTitle: { fontSize: 14, bold: true, color: "#111827" },
      sectionMeta: { fontSize: 10, color: "#64748b" },
      tableHeader: { fontSize: 10, bold: true, color: "#1f2937" },
      scheduleTable: { fontSize: 9, color: "#1f2937" },
      emptyNotice: { fontSize: 10, color: "#9ca3af" },
      docFooter: { fontSize: 9, color: "#64748b", italics: true }
    },
    content
  };

  const fileName = resolveFileName(groups, generatedAt);
  const pdfDoc = pdfMake.createPdf(docDefinition);

  const base64 = await new Promise<string>((resolve, reject) => {
    const timeoutMs = 30_000;
    const timeoutId = window.setTimeout(() => {
      reject(new Error("Перевищено час очікування при формуванні PDF."));
    }, timeoutMs);

    try {
      pdfDoc.getBase64((data: string) => {
        window.clearTimeout(timeoutId);
        if (!data || data.trim().length === 0) {
          reject(new Error("Не вдалося сформувати файл PDF."));
          return;
        }
        resolve(data);
      });
    } catch (error) {
      window.clearTimeout(timeoutId);
      reject(error);
    }
  });

  try {
    const response = await api.post<{ url: string }>("/files/pdf-export", {
      fileName,
      content: base64
    });

    const { url } = response.data;
    if (!url) {
      throw new Error("Сервер повернув порожнє посилання на PDF.");
    }

    const openedWindow = window.open(url, "_blank", "noopener");
    if (!openedWindow) {
      throw new Error(
        "Браузер заблокував відкриття PDF. Дозвольте спливаючі вікна та спробуйте ще раз."
      );
    }
    openedWindow.focus?.();
  } catch (error: unknown) {
    const message =
      (typeof error === "object" && error && "response" in error &&
        typeof (error as { response?: { data?: { message?: string } } }).response?.data?.message === "string")
        ? (error as { response: { data: { message: string } } }).response.data.message
        : error instanceof Error
        ? error.message
        : "Не вдалося завантажити PDF на сервер.";
    throw new Error(message);
  }
};

export type { SchedulePdfGroupData, SchedulePdfOptions };
