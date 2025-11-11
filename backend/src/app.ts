import "dotenv/config";
import express, { NextFunction, Request, Response } from "express";
import cors from "cors";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import authRouter from "./routes/auth.js";
import scheduleRouter from "./routes/schedule.js";
import metaRouter from "./routes/meta.js";
import adminRouter from "./routes/admin.js";
import filesRouter from "./routes/files.js";
import { getDb } from "./db.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendDistPath = path.resolve(__dirname, "../../frontend/dist");
const frontendIndexPath = path.join(frontendDistPath, "index.html");
const exportedFilesPath = path.resolve(__dirname, "../../temp/exports");

export async function createApp() {
  await getDb();
  await fs.promises.mkdir(exportedFilesPath, { recursive: true });

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: "10mb" }));

  app.get("/health", (_req: Request, res: Response) => {
    res.json({ status: "ok" });
  });

  app.use("/auth", authRouter);
  app.use("/schedule", scheduleRouter);
  app.use("/meta", metaRouter);
  app.use("/admin", adminRouter);
  app.use("/files/download", express.static(exportedFilesPath));

  const apiRouter = express.Router();
  apiRouter.use("/auth", authRouter);
  apiRouter.use("/schedule", scheduleRouter);
  apiRouter.use("/meta", metaRouter);
  apiRouter.use("/admin", adminRouter);
  apiRouter.use("/files", filesRouter);

  app.use("/api", apiRouter);
  app.use("/api", (_req, res) => {
    res.status(404).json({ message: "Not found" });
  });

  if (fs.existsSync(frontendDistPath) && fs.existsSync(frontendIndexPath)) {
    app.use(express.static(frontendDistPath));
  app.get("*", (req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith("/api")) {
        return next();
      }
      res.sendFile(frontendIndexPath);
    });
  }

  return app;
}
