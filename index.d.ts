// Types for the bulunabilirlik package. The code itself is plain JavaScript (ES modules).

export interface Locale {
  code: string;
  name: string;
}

export interface PageInfo {
  file: string;
  url: string;
  lang: string;
  title: string;
  description: string;
  lastmod?: string;
  image?: string;
  alternates: { hreflang: string; href: string }[];
  listable: boolean;
}

export interface Config {
  /** Origin without a trailing slash, for example https://corecore.dev */
  site: string;
  /** "" at a domain root, or a path like "/site" without a trailing slash. */
  base?: string;
  /** Site or product name: the llms.txt title. */
  name: string;
  /** Site languages in llms.txt order. */
  locales: Locale[];
  /** While false, IndexNow sends nothing. Default true. */
  indexing?: boolean;
  llms?: {
    summary?: string;
    details?: string[];
    optional?: { title: string; url: string; description?: string }[];
    /** Lower rank comes first inside a language. */
    rank?: (page: PageInfo) => number;
  };
  sitemap?: { lastmodMeta?: string[]; defaultImage?: string | null };
  robots?: { cleanParams?: string[] };
  /** ai.txt comment lines: what the site owns and grants, for example that stock photos keep their licence. */
  ai?: { notes?: string[] };
  titleFrom?: ('og:title' | 'h1' | 'title')[];
  content?: { minWords?: number; pages?: Record<string, number> };
  consent?: { selector: string } | null;
  reservation?: { allow?: (string | RegExp)[] };
  markdown?: { skip?: string[] };
  indexnow?: { key: string; endpoint?: string };
  /** Pages that must be in the build (paths with the base, or absolute addresses). */
  expectedPages?: (context: { dist: string; config: Config }) => string[];
  /** With expectedPages: a listed page that is not expected also stops the build. */
  strictPages?: boolean;
}

export interface Failure {
  check: string;
  file: string;
  message: string;
}

export default function bulunabilirlik(config: Config): {
  name: 'bulunabilirlik';
  hooks: Record<string, (options: any) => void>;
};

export const CHECKS: string[];
export function check(dist: string, config: Config, options?: { only?: string[] }): { checks: string[]; pages: number; failures: Failure[] };
export function generate(dist: string, config: Config): { pages: PageInfo[]; files: string[]; config: Config };
export function normalizeConfig(config: Config): Config & { siteRoot: string };
export function parseRobots(text: string): { agents: string[]; rules: { allow: boolean; path: string }[]; usage: string[] }[];
export function isAllowed(groups: ReturnType<typeof parseRobots>, userAgent: string, path: string): boolean;
export function submitIndexNow(config: Config, options?: { dryRun?: boolean; fetch?: typeof fetch; log?: (message: string) => void; retries?: number; wait?: number }): Promise<{ status?: number; count: number; skipped?: string }>;
export function validateJsonLd(data: unknown): string[];
export function findReservations(text: string, options?: { allow?: (string | RegExp)[] }): { rule: string; lang: string; sentence: string }[];

type Node = Record<string, unknown>;
type Ref = string | { '@id': string };
export interface OfferInput {
  price: number | string;
  priceCurrency: string;
  url?: string;
  availability?: string;
  name?: string;
  description?: string;
  [key: string]: unknown;
}
export function offer(input: OfferInput): Node;
export function organization(input: { id?: string; name: string; url?: string; github: string; logo?: string | { url: string; width?: number; height?: number }; sameAs?: string[]; [key: string]: unknown }): Node;
export function website(input: { id?: string; url: string; name?: string; inLanguage?: string | string[]; publisher?: Ref; [key: string]: unknown }): Node;
export function webPage(input: { type?: string; id?: string; url: string; name?: string; description?: string; inLanguage?: string; isPartOf?: Ref; dateModified?: string; datePublished?: string; breadcrumb?: Ref; [key: string]: unknown }): Node;
export function softwareApplication(input: { type?: string; id?: string; name: string; applicationCategory: string; operatingSystem?: string; description?: string; url?: string; offers?: OfferInput[]; publisher?: Ref; license?: string; [key: string]: unknown }): Node;
export function product(input: { id?: string; name: string; description?: string; url?: string; brand?: Ref; image?: string | string[]; offers?: OfferInput[]; [key: string]: unknown }): Node;
export function breadcrumbList(items: { name: string; url: string }[], options?: { id?: string }): Node;
export function faqPage(items: { question: string; answer: string }[], options?: { id?: string; url?: string }): Node;
export function techArticle(input: { id?: string; headline: string; description?: string; url?: string; inLanguage?: string; datePublished?: string; dateModified?: string; author?: Ref; publisher?: Ref; image?: string; [key: string]: unknown }): Node;
export function howTo(input: { id?: string; name: string; description?: string; url?: string; inLanguage?: string; totalTime?: string; steps: { name?: string; text: string; url?: string }[]; [key: string]: unknown }): Node;
export function graph(...nodes: (Node | Node[] | null | undefined | false)[]): { '@context': 'https://schema.org'; '@graph': Node[] };
export function jsonLdScript(data: unknown): string;
export function jsonLdJson(data: unknown): string;
export function isPrice(value: unknown): boolean;

export function canonicalLink(url: string): string;
export function alternateLinks(input: { alternates?: { hreflang: string; href: string }[]; xDefault?: string }): string;
export function headLinks(input: { url: string; alternates?: { hreflang: string; href: string }[]; xDefault?: string }): string;
export function isHreflang(code: string): boolean;

export const SEARCH_CRAWLERS: string[];
export const AI_SEARCH_CRAWLERS: string[];
export const AI_TRAINING_CRAWLERS: string[];
export const AI_CRAWLERS: string[];
export const ALL_CRAWLERS: string[];
export const AI_TRAINING_TOKEN: string;
export const AI_PAGE_TAGS: string[];
export function robotsTxt(input: { siteRoot: string; cleanParams?: string[]; sitemaps?: string[] }): string;
export function aiTxt(input: { siteRoot: string; notes?: string[] }): string;

export const STORAGE_KEY: string;
export const CLOSED: string;
export const WAIT_HASH: string;
export const WAIT_ATTRIBUTE: string;
export const SETTLED_EVENT: string;
export const FAMILY_HOSTS: string[];
export type LanguageEntry = 'root' | 'internal' | 'family' | 'direct';
export function matchLanguages(languages: readonly string[] | undefined, locales: string[]): string | null;
export function matchTimeZone(timeZone: string | undefined, locales: string[]): string | null;
export function guessLocale(input: { languages?: readonly string[]; timeZone?: string; locales: string[]; defaultLocale: string }): string;
export function readChoice(raw: string | null | undefined, locales: string[]): string | null;
export function entryOf(input: { referrer: string; origin: string; base?: string; hash?: string }): LanguageEntry;
export function decide(input: { stored: string | null; entry: LanguageEntry; pageLocale: string; languages?: readonly string[]; timeZone?: string; locales: string[]; defaultLocale: string }): { open: boolean; guess: string };
export function familyLink(href: string, locale: string, prefixes: Record<string, string>): string;
export function rootScript(input: { homes: Record<string, string>; defaultLocale: string }): string;
export function startLanguageChoice(): void;
