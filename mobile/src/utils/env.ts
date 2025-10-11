import Constants from "expo-constants";

const normalizeBaseUrl = (value: string): string => {
  const trimmed = value.trim();
  if (trimmed.endsWith("/")) {
    return trimmed.replace(/\/+$/, "");
  }
  return trimmed;
};

const readExtraApiUrl = (): string | undefined => {
  const expoConfig = (Constants as any)?.expoConfig ?? (Constants as any)?.manifest ?? null;
  const extra = expoConfig?.extra as
    | { apiUrl?: unknown; API_URL?: unknown; apiURL?: unknown }
    | undefined
    | null;

  if (!extra) {
    return undefined;
  }

  const candidate = extra.apiUrl ?? extra.API_URL ?? extra.apiURL;
  return typeof candidate === "string" && candidate.trim().length > 0 ? candidate : undefined;
};

const deriveDevServerUrl = (): string | undefined => {
  const debuggerHost: string | undefined =
    (Constants as any)?.expoGoConfig?.debuggerHost ??
    (Constants as any)?.expoGoConfig?.hostUri ??
    (Constants as any)?.expoConfig?.hostUri ??
    (Constants as any)?.manifest?.debuggerHost;

  if (!debuggerHost) {
    return undefined;
  }

  const host = debuggerHost.split(":")[0];
  if (!host) {
    return undefined;
  }

  // Backend за замовчуванням слухає на 4000 порту (див. README).
  return `http://${host}:4000/api`;
};

export const getApiBaseUrl = (): string => {
  const envUrl = process.env.EXPO_PUBLIC_API_URL;
  if (typeof envUrl === "string" && envUrl.length > 0) {
    return normalizeBaseUrl(envUrl);
  }

  const extraUrl = readExtraApiUrl();
  if (extraUrl) {
    return normalizeBaseUrl(extraUrl);
  }

  const devUrl = deriveDevServerUrl();
  if (devUrl) {
    console.warn(
      `[env] EXPO_PUBLIC_API_URL не задано. Використовуємо адресу, обчислену з Metro host: ${devUrl}`
    );
    return normalizeBaseUrl(devUrl);
  }

  console.warn(
    "[env] API URL не сконфігуровано. Вкажіть EXPO_PUBLIC_API_URL або extra.apiUrl. Використовуємо http://localhost:4000/api як запасний варіант."
  );
  return "http://localhost:4000/api";
};
