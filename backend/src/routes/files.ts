import { Router } from "express";
import { randomUUID } from "crypto";
import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { authenticateToken, requireDeanOrAdmin } from "../middleware/auth.js";
import type { AuthenticatedRequest } from "../types.js";

interface PdfExportRequestBody {
  fileName?: unknown;
  content?: unknown;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const exportsDir = path.resolve(__dirname, "../../temp/exports");

const router = Router();

router.use(authenticateToken);

router.post(
  "/pdf-export",
  requireDeanOrAdmin,
  async (req: AuthenticatedRequest<PdfExportRequestBody>, res) => {
    const rawName = typeof req.body?.fileName === "string" ? req.body.fileName : undefined;
    const base64Content = typeof req.body?.content === "string" ? req.body.content : undefined;

    if (!base64Content || base64Content.trim().length === 0) {
      return res.status(400).json({ message: "Відсутній вміст PDF для завантаження." });
    }

    const safeName = (rawName ?? "rozklad.pdf")
      .replace(/[^\w.\-]+/g, "-")
      .replace(/-{2,}/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 120) || "rozklad.pdf";

    const uniqueName = `${Date.now()}-${randomUUID()}-${safeName}`;
    const filePath = path.join(exportsDir, uniqueName);

    try {
      await fs.mkdir(exportsDir, { recursive: true });
      const buffer = Buffer.from(base64Content, "base64");
      await fs.writeFile(filePath, buffer);
    } catch (error) {
      console.error("PDF export upload error", error);
      return res.status(500).json({ message: "Не вдалося зберегти файл на сервері." });
    }

    const publicUrl = `/files/download/${uniqueName}`;
    return res.status(201).json({ url: publicUrl });
  }
);

export default router;
