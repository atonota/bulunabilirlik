// One config object drives the integration, the generator, the check and the IndexNow step.
// Sites keep it in one file (for example bulunabilirlik.config.mjs) and import it in astro.config.mjs.
import { isValidKey } from './indexnow-key.mjs';

const DEFAULT_LASTMOD_META = ['DCTERMS.modified', 'article:modified_time', 'og:updated_time', 'last-modified'];
// The visible main heading first: og:title and <title> often carry the site name as a suffix.
const DEFAULT_TITLE_FROM = ['h1', 'og:title', 'title'];

/** Checks a config and fills in the defaults. Throws with a plain message on a wrong value. */
export function normalizeConfig(input) {
  if (!input || typeof input !== 'object') throw new Error('bulunabilirlik: the config must be an object');
  const site = String(input.site ?? '').replace(/\/+$/, '');
  if (!/^https?:\/\/[^/]+$/.test(site)) throw new Error(`bulunabilirlik: "site" must be an origin like https://example.org, not ${JSON.stringify(input.site)}`);
  const base = input.base ?? '';
  if (base !== '' && !/^\/[^/].*[^/]$|^\/[^/]$/.test(base)) throw new Error(`bulunabilirlik: "base" must be "" or a path like "/site" without a trailing slash, not ${JSON.stringify(base)}`);
  if (!Array.isArray(input.locales) || !input.locales.length) throw new Error('bulunabilirlik: "locales" must list the site languages, for example [{ code: "en-GB", name: "English" }]');
  for (const l of input.locales) if (!l?.code || !l?.name) throw new Error('bulunabilirlik: every entry of "locales" needs a code and a name');
  const key = input.indexnow?.key;
  if (key !== undefined && !isValidKey(key)) throw new Error('bulunabilirlik: the IndexNow key must be 8 to 128 letters, digits or dashes');
  if (!input.name) throw new Error('bulunabilirlik: "name" (the site or product name) is missing');
  return {
    ...input,
    site,
    base,
    siteRoot: `${site}${base}/`,
    name: String(input.name),
    indexing: input.indexing !== false,
    locales: input.locales.map((l) => ({ code: l.code, name: l.name })),
    llms: { summary: '', details: [], optional: [], ...(input.llms ?? {}) },
    sitemap: { lastmodMeta: DEFAULT_LASTMOD_META, defaultImage: null, ...(input.sitemap ?? {}) },
    robots: { cleanParams: [], ...(input.robots ?? {}) },
    ai: { notes: [], ...(input.ai ?? {}) },
    titleFrom: input.titleFrom ?? DEFAULT_TITLE_FROM,
    // 80 words: a short legal page (an imprint) passes, an empty app shell or a bare heading does not.
    content: { minWords: 80, pages: {}, ...(input.content ?? {}) },
    consent: input.consent ?? null,
    reservation: { allow: [], ...(input.reservation ?? {}) },
    markdown: { skip: [], ...(input.markdown ?? {}) },
    indexnow: key ? { endpoint: 'https://api.indexnow.org/indexnow', ...input.indexnow } : null,
  };
}
