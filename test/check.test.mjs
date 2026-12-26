import test from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { generate } from '../src/generate.mjs';
import { check } from '../src/check.mjs';
import { baseConfig, makeDist, read, remove, write, PAGES } from './fixture.mjs';

/** Builds the fixture site, runs generate, lets the test break one thing, then runs the check. */
function run({ overrides = {}, extra = {}, config = baseConfig(), after } = {}) {
  const dist = makeDist(overrides, extra);
  try {
    generate(dist, config);
    if (after) after(dist);
    return check(dist, config);
  } finally {
    remove(dist);
  }
}

const failed = (result, name) => result.failures.filter((f) => f.check === name);

test('a correct site passes every check', () => {
  const result = run();
  assert.deepEqual(result.failures, []);
  assert.deepEqual(result.checks, ['crawlers', 'training-reservation', 'ai-preferences', 'content', 'consent', 'jsonld', 'hreflang', 'canonical', 'sitemap', 'llms']);
  assert.equal(result.pages, 4);
});

test('crawlers: a Disallow for an AI crawler fails', () => {
  const result = run({ after: (d) => write(d, 'robots.txt', `${read(d, 'robots.txt')}\nUser-agent: GPTBot\nDisallow: /\n`) });
  const f = failed(result, 'crawlers');
  assert.equal(f.length, 1);
  assert.match(f[0].message, /GPTBot/);
});

test('crawlers: a Disallow for every crawler fails and names a page', () => {
  const result = run({ after: (d) => write(d, 'robots.txt', 'User-agent: *\nDisallow: /de\n') });
  assert.match(failed(result, 'crawlers').map((f) => f.message).join('\n'), /\/de/);
});

test('crawlers: a missing robots.txt, a Disallow in ai.txt and a noai robots tag fail', () => {
  assert.equal(failed(run({ after: (d) => rmSync(join(d, 'robots.txt')) }), 'crawlers').length, 1);
  assert.equal(failed(run({ after: (d) => write(d, 'ai.txt', 'User-Agent: *\nDisallow: /\n') }), 'crawlers').length, 1);
  const meta = run({ overrides: { 'en.html': { robots: 'index, follow, noai, noimageai' } } });
  assert.match(failed(meta, 'crawlers').map((f) => f.message).join('\n'), /noai/);
  const botMeta = run({ overrides: { 'en.html': { head: '<meta name="GPTBot" content="noindex">' } } });
  assert.match(failed(botMeta, 'crawlers').map((f) => f.message).join('\n'), /GPTBot/);
});

test('crawlers: a bot tag that repeats the noindex of a system page is fine', () => {
  const result = run({ overrides: { 'de/danke.html': { head: '<meta name="googlebot" content="noindex, follow">' } } });
  assert.deepEqual(failed(result, 'crawlers'), []);
});

test('training-reservation: TDMRep reservations fail wherever they appear', () => {
  const tdm = run({ after: (d) => write(d, '.well-known/tdmrep.json', '[{"location":"/*","tdm-reservation":1}]') });
  assert.equal(failed(tdm, 'training-reservation').length, 1);
  const meta = run({ overrides: { 'de.html': { head: '<meta name="tdm-reservation" content="1">' } } });
  assert.equal(failed(meta, 'training-reservation').length, 1);
});

test('training-reservation: reservation wording fails in English, German, Turkish and Russian', () => {
  const phrases = [
    'The texts of this website are not licensed for AI model training.',
    'The content may not be used to train AI models.',
    'We reserve the rights to text and data mining under Article 4 of the DSM Directive.',
    'Die Inhalte dürfen nicht für das Training von KI-Modellen verwendet werden.',
    'Wir behalten uns die Nutzung für Text- und Data-Mining nach § 44b UrhG vor.',
    'Bu sitenin metinleri yapay zekâ eğitiminde kullanılamaz.',
    'Sitenin metinleri yapay zeka modeli eğitimi için kullanılamaz.',
    'Использование материалов сайта для обучения моделей ИИ запрещено.',
  ];
  for (const phrase of phrases) {
    const result = run({ overrides: { 'en/products.html': { extra: `<p>${phrase}</p>` } } });
    assert.equal(failed(result, 'training-reservation').length, 1, phrase);
  }
  const txt = run({ after: (d) => write(d, 'humans.txt', 'The site text is not licensed for training AI models.\n') });
  assert.equal(failed(txt, 'training-reservation').length, 1, 'text files are read too');
});

test('training-reservation: each line of a text file is read on its own, and naming the TDM protocol is fine', () => {
  const humans = ['/* SITE */', 'Standards: HTML, CSS, llms.txt, W3C TDM Reservation Protocol', 'Licence: code MIT', 'Last update: 2026-12-24'].join('\n');
  assert.deepEqual(failed(run({ after: (d) => write(d, 'humans.txt', `${humans}\n`) }), 'training-reservation'), []);
  const bad = `${humans}\nSite text is not licensed for AI training\n`;
  assert.match(failed(run({ after: (d) => write(d, 'humans.txt', bad) }), 'training-reservation')[0].message, /not licensed for ai training"/);
});

test('training-reservation: plain talk about training does not fail', () => {
  const result = run({ overrides: { 'en/products.html': { extra: '<p>You may use the texts to train AI models. Our staff training runs every month.</p>' } } });
  assert.deepEqual(failed(result, 'training-reservation'), []);
});

test('content: a page without real content before JavaScript fails', () => {
  const empty = run({ overrides: { 'en.html': { main: '<main id="main"><h1>Home</h1><div id="app"></div></main>' } } });
  assert.match(failed(empty, 'content')[0].message, /1 word/);
  const noMain = run({ overrides: { 'en.html': { main: '<div><h1>Home</h1></div>' } } });
  assert.match(failed(noMain, 'content')[0].message, /<main>/);
  const hidden = run({ overrides: { 'en.html': { main: `<main id="main" hidden><h1>Home</h1><p>${'word '.repeat(40)}</p></main>` } } });
  assert.equal(failed(hidden, 'content').length, 1);
});

test('content: a page may have a lower word limit of its own', () => {
  const config = baseConfig({ content: { minWords: 20, pages: { 'https://example.org/en': 1 } } });
  const result = run({ config, overrides: { 'en.html': { main: '<main id="main"><h1>Home</h1></main>' } } });
  assert.deepEqual(failed(result, 'content'), []);
});

test('consent: a consent banner before the main content fails', () => {
  const result = run({ overrides: { 'de.html': { consentFirst: true } } });
  assert.match(failed(result, 'consent')[0].message, /before/);
});

test('consent: a consent banner without a name for assistive technology fails', () => {
  const config = baseConfig({ consent: { selector: '#cookie' } });
  const result = run({ config, overrides: { 'de.html': { extra: '' } }, after: (d) => write(d, 'de.html', read(d, 'de.html').replace('</footer>', '</footer><div id="cookie"><p>Cookies?</p></div>')) });
  assert.match(failed(result, 'consent').map((f) => f.message).join('\n'), /name/);
});

test('jsonld: broken JSON, a missing type and an offer without a price fail', () => {
  const broken = run({ overrides: { 'de.html': { jsonld: ['{"@context": '] } } });
  assert.match(failed(broken, 'jsonld')[0].message, /JSON/);
  const noType = run({ overrides: { 'de.html': { jsonld: [{ '@context': 'https://schema.org', name: 'X' }] } } });
  assert.match(failed(noType, 'jsonld')[0].message, /@type/);
  const noPrice = run({ overrides: { 'de.html': { jsonld: [{ '@context': 'https://schema.org', '@type': 'Product', name: 'P', offers: { '@type': 'Offer', priceCurrency: 'USD' } }] } } });
  assert.match(failed(noPrice, 'jsonld')[0].message, /price/);
});

test('jsonld: a page without any JSON-LD fails', () => {
  const result = run({ overrides: { 'de.html': { jsonld: [] } } });
  assert.match(failed(result, 'jsonld')[0].message, /no JSON-LD/);
});

test('hreflang: links that are not reciprocal fail', () => {
  const result = run({ overrides: { 'en/products.html': { alternates: { 'en-GB': '/en/products', 'x-default': '/de/produkte' } } } });
  const messages = failed(result, 'hreflang').map((f) => f.message).join('\n');
  assert.match(messages, /https:\/\/example\.org\/de\/produkte.*en-GB.*https:\/\/example\.org\/en\/products/s);
});

test('hreflang: a missing self link, a missing x-default, a bad code and a wrong language fail', () => {
  const noSelf = run({ overrides: { 'en.html': { alternates: { 'de-DE': '/de', 'x-default': '/de' } } } });
  assert.match(failed(noSelf, 'hreflang').map((f) => f.message).join('\n'), /itself/);
  const noDefault = run({
    overrides: {
      'de.html': { alternates: { 'de-DE': '/de', 'en-GB': '/en' } },
      'en.html': { alternates: { 'de-DE': '/de', 'en-GB': '/en' } },
    },
  });
  assert.match(failed(noDefault, 'hreflang').map((f) => f.message).join('\n'), /x-default/);
  const badCode = run({ overrides: { 'de.html': { alternates: { 'de-DE': '/de', english: '/en', 'x-default': '/de' } } } });
  assert.match(failed(badCode, 'hreflang').map((f) => f.message).join('\n'), /english/);
  const wrongLang = run({ overrides: { 'en.html': { lang: 'fr-FR' } } });
  assert.match(failed(wrongLang, 'hreflang').map((f) => f.message).join('\n'), /fr-FR/);
});

test('canonical: an indexable page without a canonical fails', () => {
  const result = run({ after: (d) => write(d, 'de/neu.html', read(d, 'de.html').replace(/<link rel="canonical"[^>]*>/, '')) });
  assert.match(failed(result, 'canonical').map((f) => f.message).join('\n'), /de\/neu\.html.*canonical/s);
});

test('canonical: a relative canonical or one that points to a page outside the sitemap fails', () => {
  const relative = run({ after: (d) => write(d, 'de/neu.html', read(d, 'de.html').replace('href="https://example.org/de"', 'href="/de"')) });
  assert.match(failed(relative, 'canonical').map((f) => f.message).join('\n'), /absolute/);
  const elsewhere = run({ after: (d) => write(d, 'de/alt.html', read(d, 'de.html').replace(/rel="canonical" href="[^"]+"/, 'rel="canonical" href="https://example.org/de/weg"')) });
  assert.match(failed(elsewhere, 'canonical').map((f) => f.message).join('\n'), /de\/weg/);
});

test('sitemap: a page missing from the sitemap and an entry without a page fail', () => {
  const missing = run({ after: (d) => write(d, 'sitemap.xml', read(d, 'sitemap.xml').replace(/<url>\s*<loc>https:\/\/example\.org\/en<\/loc>[\s\S]*?<\/url>\s*/, '')) });
  assert.match(failed(missing, 'sitemap').map((f) => f.message).join('\n'), /https:\/\/example\.org\/en\b.*not in sitemap/s);
  const extra = run({ after: (d) => write(d, 'sitemap.xml', read(d, 'sitemap.xml').replace('</urlset>', '<url><loc>https://example.org/de/weg</loc><lastmod>2026-12-01</lastmod></url>\n</urlset>')) });
  assert.match(failed(extra, 'sitemap').map((f) => f.message).join('\n'), /de\/weg/);
  const noLastmod = run({ after: (d) => write(d, 'sitemap.xml', read(d, 'sitemap.xml').replace('<lastmod>2026-12-01</lastmod>', '')) });
  assert.match(failed(noLastmod, 'sitemap').map((f) => f.message).join('\n'), /lastmod/);
});

test('llms: a stale llms.txt, llms-full.txt or Markdown twin fails', () => {
  const stale = run({ after: (d) => write(d, 'de/produkte.html', read(d, 'de/produkte.html').replace('Jede Firma', 'Jede neue Firma')) });
  const names = failed(stale, 'llms').map((f) => f.file).sort();
  assert.deepEqual(names, ['de/produkte.md', 'llms-full.txt']);
  const title = run({ after: (d) => write(d, 'llms.txt', read(d, 'llms.txt').replace('[Produkte]', '[Alte Produkte]')) });
  assert.deepEqual(failed(title, 'llms').map((f) => f.file), ['llms.txt']);
  const gone = run({ after: (d) => rmSync(join(d, 'llms-full.txt')) });
  assert.deepEqual(failed(gone, 'llms').map((f) => f.file), ['llms-full.txt']);
});

test('the fixture pages all exist', () => {
  assert.ok(Object.keys(PAGES).length >= 4);
});
