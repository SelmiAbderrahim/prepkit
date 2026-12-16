export const FORBIDDEN_TEXT: Array<{ id: string; pattern: RegExp }>;
export const PUBLIC_ROUTES: string[];
export const LOCALES: string[];
export const readableText: (html: string) => string;
export const findSsrProblems: (
  html: string,
) => Array<{ id: string; excerpt: string }>;
export const expandRoutes: (routes?: string[], locales?: string[]) => string[];
export const checkSite: (input: {
  base: string;
  cookie?: string;
  fetchImpl?: typeof fetch;
  routes?: string[];
  sitemapLimit?: number;
}) => Promise<{
  checked: number;
  failures: Array<{ path: string; id: string; excerpt: string }>;
}>;
