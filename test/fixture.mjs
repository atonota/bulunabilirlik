// Test helpers: a small built site (two languages, two pages each) written to a temporary folder.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export const SITE = 'https://example.org';

export function baseConfig(extra = {}) {
  return {
    site: SITE,
    base: '',
    name: 'Example',
    locales: [
      { code: 'de-DE', name: 'Deutsch' },
      { code: 'en-GB', name: 'English' },
    ],
    indexing: true,
    llms: {
      summary: 'Example is a sample product for the tests of this package.',
      details: ['The facts on this site are sample facts.'],
    },
    indexnow: { key: 'a1b2c3d4e5f6a7b8' },
    sitemap: { defaultImage: '/og/default.png' },
    consent: { selector: '[data-consent]' },
    content: { minWords: 20 },
    ...extra,
  };
}

const LONG_DE =
  'Die Plattform verwaltet Mandanten, Benutzer und Rechte an einem Ort. Jede Firma bekommt eine eigene Datenbank und eine eigene Adresse. Die Anmeldung nutzt einen offenen Standard.';
const LONG_EN =
  'The platform manages tenants, users and rights in one place. Every company gets its own database and its own address. Sign-in uses an open standard.';

/** One built HTML page. Every option can be overridden by a test to break exactly one rule. */
export function page(o) {
  const url = `${SITE}${o.path}`;
  const alt = o.alternates ?? {};
  const links = Object.entries(alt)
    .map(([lang, path]) => `<link rel="alternate" hreflang="${lang}" href="${SITE}${path}">`)
    .join('\n');
  const robots = o.robots ?? 'index, follow';
  const canonical = o.canonical === null ? '' : `<link rel="canonical" href="${o.canonical ?? url}">`;
  const jsonld = (o.jsonld ?? [
    { '@context': 'https://schema.org', '@type': 'WebPage', name: o.h1, url, inLanguage: o.lang },
  ])
    .map((d) => `<script type="application/ld+json">${typeof d === 'string' ? d : JSON.stringify(d)}</script>`)
    .join('\n');
  const consent = `<section data-consent aria-labelledby="c-title" hidden><h2 id="c-title">Cookies</h2><p>We store your choice on this device.</p></section>`;
  const main = o.main ?? `<main id="main"><h1>${o.h1}</h1><p>${o.lang.startsWith('de') ? LONG_DE : LONG_EN}</p>${o.extra ?? ''}</main>`;
  return `<!doctype html>
<html lang="${o.lang}">
<head>
<meta charset="utf-8">
<title>${o.title ?? o.h1} | Example</title>
<meta name="description" content="${o.description ?? `About ${o.h1}.`}">
<meta name="robots" content="${robots}">
${o.lastmod === null ? '' : `<meta name="DCTERMS.modified" content="${o.lastmod ?? '2026-12-20'}">`}
<meta property="og:title" content="${o.h1}">
<meta property="og:image" content="${SITE}${o.image ?? '/og/default.png'}">
${canonical}
${links}
${o.head ?? ''}
${jsonld}
</head>
<body>
<a href="#main">Skip</a>
${o.consentFirst ? consent : ''}
<header><nav><a href="/de">Start</a></nav></header>
${main}
<footer><p>Footer</p></footer>
${o.consentFirst ? '' : consent}
</body>
</html>
`;
}

export const PAGES = {
  'de.html': { lang: 'de-DE', path: '/de', h1: 'Startseite', alternates: { 'de-DE': '/de', 'en-GB': '/en', 'x-default': '/de' } },
  'en.html': { lang: 'en-GB', path: '/en', h1: 'Home', alternates: { 'de-DE': '/de', 'en-GB': '/en', 'x-default': '/de' } },
  'de/produkte.html': { lang: 'de-DE', path: '/de/produkte', h1: 'Produkte', lastmod: '2026-12-01', image: '/img/produkte.jpg', alternates: { 'de-DE': '/de/produkte', 'en-GB': '/en/products', 'x-default': '/de/produkte' } },
  'en/products.html': { lang: 'en-GB', path: '/en/products', h1: 'Products', lastmod: '2026-12-02', alternates: { 'de-DE': '/de/produkte', 'en-GB': '/en/products', 'x-default': '/de/produkte' } },
  'de/danke.html': { lang: 'de-DE', path: '/de/danke', h1: 'Danke', robots: 'noindex, follow', canonical: null },
};

/** Writes the pages (with per-file overrides) to a new temporary dist folder and returns its path. */
export function makeDist(overrides = {}, extraFiles = {}) {
  const dist = mkdtempSync(join(tmpdir(), 'bulunabilirlik-'));
  const pages = { ...PAGES };
  for (const [file, value] of Object.entries(overrides)) {
    if (value === null) delete pages[file];
    else pages[file] = { ...(pages[file] ?? {}), ...value };
  }
  for (const [file, options] of Object.entries(pages)) write(dist, file, page(options));
  // The root redirect, the 404 page and a folder copy: never listed.
  write(dist, 'index.html', '<!doctype html><html lang="de-DE"><head><meta http-equiv="refresh" content="0; url=/de"><meta name="robots" content="noindex"><link rel="canonical" href="https://example.org/de"></head><body><p>Weiter</p></body></html>');
  write(dist, '404.html', page({ lang: 'en-GB', path: '/404', h1: 'Not found', robots: 'noindex', canonical: null }));
  write(dist, 'de/index.html', page(PAGES['de.html']));
  for (const [file, text] of Object.entries(extraFiles)) write(dist, file, text);
  return dist;
}

export function write(dist, file, text) {
  mkdirSync(dirname(join(dist, file)), { recursive: true });
  writeFileSync(join(dist, file), text);
}

export const read = (dist, file) => readFileSync(join(dist, file), 'utf8');
export const remove = (dist) => rmSync(dist, { recursive: true, force: true });
