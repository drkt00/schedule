import { Router } from "express";
import { authenticateToken } from "../middleware/auth.js";
import type { AuthenticatedRequest } from "../types.js";
import type { PushSubscription } from "web-push";
import {
  getVapidPublicKey,
  isPushConfigured,
  removePushSubscription,
  savePushSubscription
} from "../notifications/push.js";

const router = Router();

router.get("/config", (_req, res) => {
  res.json({
    enabled: isPushConfigured(),
    publicKey: getVapidPublicKey()
  });
});

router.post("/subscribe", authenticateToken, async (req: AuthenticatedRequest, res) => {
  if (!req.user) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  if (!isPushConfigured()) {
    return res.status(503).json({ message: "Сервер не підтримує push-сповіщення" });
  }

  if (req.user.role !== "student" && req.user.role !== "teacher") {
    return res.status(403).json({ message: "Роль не підтримує push-сповіщення" });
  }

  const subscription = req.body?.subscription;
  const scope = req.body?.scope ?? {};

  if (!subscription || typeof subscription.endpoint !== "string") {
    return res.status(400).json({ message: "Некоректна підписка" });
  }

  const endpoint: string = subscription.endpoint;
  const scopeRole = req.user.role;

  let groupId: string | null | undefined = scope?.groupId ?? null;
  if (scopeRole === "student") {
    groupId = typeof groupId === "string" && groupId.trim().length > 0 ? groupId.trim() : req.user.groupId;
    if (!groupId) {
      return res.status(400).json({ message: "Спочатку оберіть групу в профілі" });
    }
  } else {
    groupId = null;
  }

  let teacherId: string | null | undefined = scope?.teacherId ?? null;
  if (scopeRole === "teacher") {
    teacherId = typeof teacherId === "string" && teacherId.trim().length > 0 ? teacherId.trim() : req.user.username;
  } else {
    teacherId = null;
  }

  try {
    const subscriptionPayload = subscription as PushSubscription;
    await savePushSubscription({
      userId: req.user.id,
      endpoint,
      subscription: subscriptionPayload,
      scopeRole,
      groupId,
      teacherId
    });
    return res.status(201).json({ message: "Підписка активна" });
  } catch (error) {
    console.error("Failed to save push subscription", error);
    return res.status(500).json({ message: "Не вдалося зберегти підписку" });
  }
});

router.post("/unsubscribe", authenticateToken, async (req: AuthenticatedRequest, res) => {
  if (!req.user) {
    return res.status(401).json({ message: "Unauthorized" });
  }

  const endpoint = req.body?.endpoint;
  if (!endpoint || typeof endpoint !== "string") {
    return res.status(400).json({ message: "Некоректний endpoint" });
  }

  try {
  await removePushSubscription(endpoint, req.user.id);
    return res.status(204).send();
  } catch (error) {
    console.error("Failed to remove push subscription", error);
    return res.status(500).json({ message: "Не вдалося видалити підписку" });
  }
});

export default router;
