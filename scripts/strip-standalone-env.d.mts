export const stripStandaloneEnv: (directory: string) => string[];
export const standaloneDirectory: (
  env?: Record<string, string | undefined>,
) => string;
