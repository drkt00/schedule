export {};

declare global {
  // Expo injects process.env via babel plugin at runtime.
  const process: {
    env: Record<string, string | undefined>;
  };
}
