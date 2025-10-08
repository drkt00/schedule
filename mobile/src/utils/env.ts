const normalizeBaseUrl = (value: string): string => {
  const trimmed = value.trim();
  if (trimmed.endsWith("/")) {
    return trimmed.replace(/\/+$/, "");
  }
  return trimmed;
};

export const getApiBaseUrl = (): string => {
  const envUrl = process.env.EXPO_PUBLIC_API_URL;
  if (typeof envUrl === "string" && envUrl.length > 0) {
    return normalizeBaseUrl(envUrl);
  }
  return "http://localhost:3000/api";
};
