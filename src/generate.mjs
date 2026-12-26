// Writes every machine file from the built pages after the build. The built pages are the one source
// of truth: what a crawler sees in dist is what the sitemap, llms.txt and the Markdown twins say.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { normalizeConfig } from './config.mjs';
import { AI_PAGE_TAGS, robotsTxt, aiTxt } from './crawlers.mjs';
import { readPage, toMarkdown, twinFile, twinMarkdown, twinUrl } from './html.mjs';

const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// W3C Datetime, as sitemaps use it: a date, or a date and time with T and a time zone.
export const LASTMOD = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?$/;

/** Files this package owns. A site that still writes one of them gets a clear build error. */
export function ownedFiles(config) {
  return ['robots.txt', 'ai.txt', 'llms.txt', 'llms-full.txt', 'sitemap.xml', 'sitemap.txt', '.well-known/tdmrep.json', ...(config.indexnow ? [`${config.indexnow.key}.txt`] : [])];
}

/** Every HTML file of the build, as sorted paths with "/" separators. */
export function htmlFiles(dist) {
  const out = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name.endsWith('.html')) out.push(relative(dist, full).split(sep).join('/'));
    }
  };
  walk(dist);
  return out.sort();
}

/** Reads every built page. */
export function readPages(dist, config) {
  const pages = htmlFiles(dist).map((file) => readPage(readFileSync(join(dist, file), 'utf8'), file, config));
  // While indexing is off (config.indexing false), every page says noindex. The real pages are still
  // listed, so the sitemap and llms.txt are ready the day the switch turns on: a page with its own
  // canonical counts, a redirect, a thank-you page or a 404 without one does not.
  if (!config.indexing) for (const p of pages) p.listable = p.complete && !p.redirect && p.canonicals.length === 1 && p.canonicals[0] === p.url;
  return pages;
}

function localeOf(page, config) {
  const lang = page.lang.toLowerCase();
  return config.locales.find((l) => l.code.toLowerCase() === lang) ?? config.locales.find((l) => lang.split('-')[0] === l.code.toLowerCase().split('-')[0]);
}

/** Listed pages in llms.txt order: by locale, then by the site's rank, then by file. */
export function orderPages(pages, config) {
  const rank = config.llms.rank ?? (() => 0);
  const localeIndex = (p) => {
    const l = localeOf(p, config);
    return l ? config.locales.indexOf(l) : config.locales.length;
  };
  return pages
    .map((p, i) => ({ p, i, l: localeIndex(p), r: rank(p) }))
    .sort((a, b) => a.l - b.l || a.r - b.r || a.i - b.i)
    .map((x) => x.p);
}

export function sitemapXml(pages, config) {
  const defaultImage = config.sitemap.defaultImage ? new URL(config.sitemap.defaultImage, config.siteRoot).href : null;
  const urls = pages.map((p) =>
    [
      '  <url>',
      `    <loc>${xml(p.url)}</loc>`,
      `    <lastmod>${xml(p.lastmod)}</lastmod>`,
      ...p.alternates.map((a) => `    <xhtml:link rel="alternate" hreflang="${xml(a.hreflang)}" href="${xml(a.href)}"/>`),
      ...(p.image && p.image !== defaultImage ? [`    <image:image><image:loc>${xml(p.image)}</image:loc></image:image>`] : []),
      '  </url>',
    ].join('\n'),
  );
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${urls.join('\n')}\n</urlset>\n`;
}

const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** llms.txt (https://llmstxt.org): name, summary, details, one link section per language, Optional. */
export function llmsTxt(pages, config) {
  const root = config.siteRoot;
  const ordered = orderPages(pages, config);
  const lines = [`# ${config.name}`, ''];
  if (config.llms.summary) lines.push(`> ${oneLine(config.llms.summary)}`, '');
  for (const d of config.llms.details) lines.push(oneLine(d), '');
  if (ordered.length) {
    const folder = ordered.some((p) => p.url.endsWith('/')) ? ' Addresses that end in / take index.html.md.' : '';
    lines.push(`Every page below also has a plain Markdown copy: add .md to its address (for example ${twinUrl(ordered[0].file, config)}).${folder}`, '');
  }
  const groups = [...config.locales.map((l) => ({ title: `${l.name} (${l.code})`, pages: ordered.filter((p) => localeOf(p, config) === l) })), { title: 'Other languages', pages: ordered.filter((p) => !localeOf(p, config)) }];
  for (const g of groups.filter((x) => x.pages.length)) {
    lines.push(`## ${g.title}`, '');
    for (const p of g.pages) lines.push(`- [${oneLine(p.title).replace(/[[\]]/g, '')}](${p.url})${p.description ? `: ${oneLine(p.description)}` : ''}`);
    lines.push('');
  }
  lines.push('## Optional', '');
  lines.push(`- [Full text of every page](${new URL('llms-full.txt', root).href}): the main text of every page above, in Markdown`);
  lines.push(`- [Sitemap](${new URL('sitemap.xml', root).href}): every address with its language versions and last change`);
  for (const o of config.llms.optional) lines.push(`- [${o.title}](${new URL(o.url, root).href})${o.description ? `: ${oneLine(o.description)}` : ''}`);
  lines.push('');
  return lines.join('\n');
}

/** llms-full.txt: the Markdown twin of every listed page, in llms.txt order. */
export function llmsFullTxt(pages, config) {
  const parts = [`# ${config.name}: full text`, '', `Every published page of ${config.siteRoot}, one section per page and language. Each section is the Markdown copy of the page.`, ''];
  for (const p of orderPages(pages, config)) {
    parts.push('---', '', `URL: ${p.url}`, `Language: ${p.lang}`, `Markdown: ${twinUrl(p.file, config)}`, ...(p.lastmod ? [`Last change: ${p.lastmod}`] : []), '', toMarkdown(p.doc, p.url, { skip: config.markdown.skip }), '');
  }
  return `${parts.join('\n')}\n`;
}

export const tdmrepJson = () => `${JSON.stringify([{ location: '/*', 'tdm-reservation': 0 }], null, 2)}\n`;

/** Every machine file as { path: content }, computed from the listed pages. */
export function machineFiles(pages, config) {
  const files = {
    'robots.txt': robotsTxt({ siteRoot: config.siteRoot, cleanParams: config.robots.cleanParams }),
    'ai.txt': aiTxt({ siteRoot: config.siteRoot, notes: config.ai.notes }),
    'sitemap.xml': sitemapXml(pages, config),
    'sitemap.txt': `${pages.map((p) => p.url).join('\n')}\n`,
    'llms.txt': llmsTxt(pages, config),
    'llms-full.txt': llmsFullTxt(pages, config),
    '.well-known/tdmrep.json': tdmrepJson(),
  };
  if (config.indexnow) files[`${config.indexnow.key}.txt`] = config.indexnow.key;
  for (const p of pages) files[twinFile(p.file)] = twinMarkdown(p, config);
  return files;
}

function expectedUrls(config, dist) {
  if (typeof config.expectedPages !== 'function') return [];
  return config.expectedPages({ dist, config }).map((p) => new URL(p, `${config.site}/`).href);
}

/** A path inside dist, or an error: page data never writes outside the build. */
function inside(dist, path) {
  const full = resolve(dist, path);
  if (!full.startsWith(resolve(dist) + sep)) throw new Error(`bulunabilirlik: ${path} would be written outside the build folder`);
  return full;
}

/** Runs after the build: checks the pages, then writes every machine file into dist. */
export function generate(dist, input) {
  const config = normalizeConfig(input);
  const all = readPages(dist, config);
  const pages = all.filter((p) => p.listable);
  const present = [...ownedFiles(config), ...pages.map((p) => twinFile(p.file))].filter((f) => existsSync(join(dist, f)));
  if (present.length) throw new Error(`bulunabilirlik: ${present.join(', ')} already in the build. The site still writes its own copy: remove it, this package writes the file.`);
  const byUrl = new Map(pages.map((p) => [p.url, p]));
  const expected = expectedUrls(config, dist);
  const missing = expected.filter((u) => !byUrl.has(u));
  if (config.strictPages && typeof config.expectedPages === 'function') {
    const known = new Set(expected);
    const extra = pages.filter((p) => !known.has(p.url)).map((p) => p.url);
    if (extra.length) throw new Error(`bulunabilirlik: these listed pages are not expected (strictPages): give them noindex or add them to expectedPages:\n- ${extra.join('\n- ')}`);
  }
  if (missing.length) throw new Error(`bulunabilirlik: these pages are missing from the build or have no self-referencing canonical:\n- ${missing.join('\n- ')}`);
  const noDate = pages.filter((p) => !LASTMOD.test(p.lastmod ?? '')).map((p) => `${p.url}${p.lastmod ? ` (${p.lastmod} is not a W3C date)` : ''}`);
  if (noDate.length) throw new Error(`bulunabilirlik: no modification date (for example <meta name="DCTERMS.modified" content="2026-12-20">) on:\n- ${noDate.join('\n- ')}`);
  const files = machineFiles(pages, config);
  for (const [path, content] of Object.entries(files)) {
    const full = inside(dist, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
  // Inside the real <head> of every page: the explicit Microsoft AI Training and AI Grounding allow
  // tags, and for every HTML copy of a listed page a link to its Markdown twin.
  for (const page of all) {
    if (!page.complete || page.redirect) continue;
    const target = page.canonicals.length === 1 ? byUrl.get(page.canonicals[0]) : null;
    const add = [
      ...(page.aiTraining ? [] : [AI_PAGE_TAGS[0]]),
      ...(page.aiGrounding ? [] : [AI_PAGE_TAGS[1]]),
      ...(target && !page.markdownLink ? [`<link rel="alternate" type="text/markdown" href="${twinUrl(target.file, config)}">`] : []),
    ];
    if (!add.length) continue;
    const file = join(dist, page.file);
    const html = readFileSync(file, 'utf8');
    const at = page.headEnd ?? html.search(/<\/head>/i);
    if (at < 0) continue;
    writeFileSync(file, html.slice(0, at) + add.map((t) => `${t}\n`).join('') + html.slice(at));
  }
  return { pages, files: Object.keys(files), config };
}
