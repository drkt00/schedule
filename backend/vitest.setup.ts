import { afterEach, vi } from "vitest";

const setVapidDetails = vi.fn();
const sendNotification = vi.fn().mockResolvedValue(undefined);

vi.mock("web-push", () => ({
  default: {
    setVapidDetails,
    sendNotification
  },
  setVapidDetails,
  sendNotification
}));

afterEach(() => {
  vi.clearAllMocks();
});
