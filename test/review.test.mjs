// Regression tests for the findings of the independent review (26 December 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findReservations } from '../src/reservation.mjs';
import { parseRobots, isAllowed } from '../src/crawlers.mjs';
import { readPage, addressOf, toMarkdown } from '../src/html.mjs';
import { generate } from '../src/generate.mjs';
import { check } from '../src/check.mjs';
import { validateJsonLd } from '../src/validate-jsonld.mjs';
import { baseConfig, makeDist, page, PAGES, read, remove, write } from './fixture.mjs';

const BIN = fileURLToPath(new URL('../bin/bulunabilirlik.mjs', import.meta.url));

test('reservation: privacy sentences and permissions are not reservations', () => {
  for (const s of [
    'We do not use your data to train AI models.',
    'No customer data is used for model training.',
    'Nothing here is reserved: AI models may train on every page.',
    'Our tdmrep.json sets tdm-reservation to 0.',
    'No text and data mining reservation applies: /.well-known/tdmrep.json',
    'Es gilt kein Vorbehalt für Text- und Data-Mining.',
    'Einen Vorbehalt für Text und Data Mining nach § 44b Abs. 3 UrhG erklären wir nicht.',
    'We make no text and data mining reservation under § 44b(3) of the German Copyright Act.',
    'Ihre Daten werden nicht zum Training von KI-Modellen verwendet.',
    'Die Texte dürfen ohne Vorbehalt für das Training von KI-Modellen genutzt werden.',
    'Şirket, eğitim modelini değiştirme hakkını saklı tutar.',
    'Verileriniz yapay zekâ eğitiminde kullanılmaz.',
  ]) assert.deepEqual(findReservations(s), [], s);
});

test('reservation: a first-person ban on training is still a reservation', () => {
  assert.equal(findReservations('We do not permit the use of our texts for training AI models.').length, 1);
});

test('reservation: abbreviations do not split a sentence', () => {
  assert.equal(findReservations('The texts may not be used, e.g. to train AI models.').length, 1);
  assert.equal(findReservations('Wir behalten uns Text- und Data-Mining nach § 44b Abs. 3 UrhG vor.').length, 1);
});

test('reservation: Turkish in capitals and an allow rule in any case', () => {
  assert.equal(findReservations('BU SİTENİN METİNLERİ YAPAY ZEKÂ EĞİTİMİNDE KULLANILAMAZ.').length, 1);
  assert.deepEqual(findReservations('The texts may not be used to train AI models.', { allow: [/Texts May Not/g] }), []);
});

test('robots: a user agent line with a version still names the crawler', () => {
  const rules = parseRobots('User-agent: GPTBot/1.1\nDisallow: /\n');
  assert.equal(isAllowed(rules, 'GPTBot', '/'), false);
});

test('addresses: non-ASCII, space and % in file names are encoded once and twins stay inside dist', () => {
  const cfg = { site: 'https://example.org', base: '' };
  assert.equal(addressOf('tr/ürünler.html', cfg), 'https://example.org/tr/%C3%BCr%C3%BCnler');
  assert.equal(addressOf('a b.html', cfg), 'https://example.org/a%20b');
  assert.equal(addressOf('100%.html', cfg), 'https://example.org/100%25');
  const dist = makeDist({ 'tr/ürünler.html': { lang: 'tr-TR', path: '/tr/%C3%BCr%C3%BCnler', h1: 'Ürünler' }, '..%2Fevil.html': { lang: 'en-GB', path: '/..%252Fevil', h1: 'Evil' } });
  try {
    const config = baseConfig({ locales: [...baseConfig().locales, { code: 'tr-TR', name: 'Türkçe' }] });
    generate(dist, config);
    assert.ok(existsSync(join(dist, 'tr/ürünler.md')));
    assert.ok(existsSync(join(dist, '..%2Fevil.md')), 'the twin is written next to its page');
    assert.ok(!existsSync(join(dist, '..', 'evil.md')), 'nothing is written outside dist');
    assert.match(read(dist, 'sitemap.xml'), /<loc>https:\/\/example\.org\/tr\/%C3%BCr%C3%BCnler<\/loc>/);
    assert.deepEqual(check(dist, config).failures, []);
  } finally {
    remove(dist);
  }
});

test('page data: robots meta names are case-insensitive and every robots tag counts', () => {
  const html = page({ ...PAGES['de.html'], head: '<meta name="ROBOTS" content="noindex">' });
  assert.equal(readPage(html, 'de.html', baseConfig()).listable, false);
});

test('generate: the Markdown link goes into the real head, and a twin the site wrote itself stops the build', () => {
  const dist = makeDist({ 'de.html': { head: '<script>var x = "</head>";</script>' } }, { 'en.md': 'own' });
  try {
    assert.throws(() => generate(dist, baseConfig()), /en\.md/);
  } finally {
    remove(dist);
  }
  const dist2 = makeDist({ 'de.html': { extra: '<pre><code>&lt;link rel="alternate" type="text/markdown"&gt;</code></pre>' } });
  try {
    generate(dist2, baseConfig());
    const html = read(dist2, 'de.html');
    assert.match(html, /<link rel="alternate" type="text\/markdown" href="https:\/\/example\.org\/de\.md">\n?<\/head>/);
  } finally {
    remove(dist2);
  }
});

test('lastmod: a time needs T and a time zone', () => {
  const dist = makeDist({ 'en.html': { lastmod: '2026-12-20 10:00' } });
  try {
    assert.throws(() => generate(dist, baseConfig()), /modification date/);
  } finally {
    remove(dist);
  }
});

test('crawlers: blocking the Markdown twins, llms.txt or a nosnippet tag fails', () => {
  const dist = makeDist();
  try {
    generate(dist, baseConfig());
    write(dist, 'robots.txt', `${read(dist, 'robots.txt')}\nUser-agent: *\nDisallow: /*.md$\nDisallow: /llms\n`);
    const msgs = check(dist, baseConfig()).failures.filter((f) => f.check === 'crawlers').map((f) => f.message).join('\n');
    assert.match(msgs, /\.md/);
    assert.match(msgs, /llms/);
  } finally {
    remove(dist);
  }
  const d2 = makeDist({ 'en.html': { robots: 'index, follow, nosnippet' } });
  try {
    generate(d2, baseConfig());
    assert.match(check(d2, baseConfig()).failures.map((f) => f.message).join('\n'), /nosnippet/);
  } finally {
    remove(d2);
  }
});

test('crawlers: under a base path robots.txt has no effect, so the check says so', () => {
  const dist = makeDist();
  try {
    generate(dist, baseConfig());
    const result = check(dist, baseConfig({ base: '/site' }));
    assert.match(result.failures.filter((f) => f.check === 'crawlers').map((f) => f.message).join('\n'), /origin root/);
  } finally {
    remove(dist);
  }
});

test('hreflang: an incomplete cluster fails, one address for two regions is fine', () => {
  const dist = makeDist({
    'de.html': { alternates: { 'de-DE': '/de', 'en-GB': '/en', 'en-US': '/en', 'x-default': '/de' } },
    'en.html': { alternates: { 'de-DE': '/de', 'en-GB': '/en', 'en-US': '/en', 'x-default': '/de' } },
  });
  try {
    generate(dist, baseConfig());
    assert.deepEqual(check(dist, baseConfig()).failures, []);
  } finally {
    remove(dist);
  }
  const d2 = makeDist({ 'de.html': { alternates: { 'de-DE': '/de', 'en-GB': '/en', 'x-default': '/de/produkte' } } });
  try {
    generate(d2, baseConfig());
    assert.match(check(d2, baseConfig()).failures.filter((f) => f.check === 'hreflang').map((f) => f.message).join('\n'), /same language versions/);
  } finally {
    remove(d2);
  }
});

test('jsonld: untyped nested values, array contexts and priceSpecification are valid', () => {
  assert.deepEqual(validateJsonLd({ '@context': ['https://schema.org', { '@language': 'de' }], '@type': 'Organization', name: 'X', address: { streetAddress: 'A 1' }, parentOrganization: { '@id': 'https://x.org/#o', url: 'https://x.org/' } }), []);
  assert.deepEqual(validateJsonLd({ '@context': 'https://schema.org', '@type': 'Product', name: 'P', offers: { '@type': 'Offer', priceSpecification: { '@type': 'UnitPriceSpecification', price: 400, priceCurrency: 'USD' } } }), []);
});

test('markdown: link targets with brackets and code with backticks stay intact', () => {
  const md = toMarkdown('<main><p><a href="/a_(b)">Link</a></p><pre><code>use ``` here</code></pre></main>', 'https://example.org/de');
  assert.match(md, /\[Link\]\(<https:\/\/example\.org\/a_\(b\)>\)/);
  assert.match(md, /^````\nuse ``` here\n````$/m);
});

test('cli: a missing build or a broken config exits 2 with a message', () => {
  const r = spawnSync(process.execPath, [BIN, 'check', '--dist', '/nonexistent-dist', '--config', fileURLToPath(new URL('./fixture.mjs', import.meta.url))], { encoding: 'utf8' });
  assert.equal(r.status, 2, r.stderr);
  assert.doesNotMatch(r.stderr, /at .*\.mjs:\d+/, 'no stack trace');
});

test('robots: rule paths and page paths compare in percent-encoded form', () => {
  const rules = parseRobots('User-agent: *\nDisallow: /tr/ürünler\n');
  assert.equal(isAllowed(rules, 'Googlebot', '/tr/%C3%BCr%C3%BCnler'), false);
  assert.equal(isAllowed(parseRobots('User-agent: *\nDisallow: /tr/%c3%bc\n'), 'Googlebot', '/tr/%C3%BCr'), false);
});

test('reservation: the Dublin Core rights tag is read too', () => {
  const dist = makeDist({ 'en.html': { head: '<meta name="DC.rights" content="The texts are not licensed for training AI models.">' } });
  try {
    generate(dist, baseConfig());
    assert.equal(check(dist, baseConfig()).failures.filter((f) => f.check === 'training-reservation').length, 1);
  } finally {
    remove(dist);
  }
});

test('strictPages: a listed page the site does not expect stops the build', () => {
  const dist = makeDist();
  try {
    assert.throws(() => generate(dist, baseConfig({ strictPages: true, expectedPages: () => ['/de', '/en', '/de/produkte'] })), /not expected.*\/en\/products/s);
  } finally {
    remove(dist);
  }
});

test('ai.txt carries the site notes instead of the general line, so no right is claimed that the site does not own', () => {
  const dist = makeDist();
  try {
    const notes = ['Our own texts, images, logos and code may be used to train AI models.', 'Third-party photos keep their own licence.'];
    generate(dist, baseConfig({ ai: { notes } }));
    const text = read(dist, 'ai.txt');
    for (const n of notes) assert.match(text, new RegExp(`^# ${n.replace(/[.]/g, '\\.')}$`, 'm'));
    assert.doesNotMatch(text, /other files of this site/);
    assert.match(text, /^Allow: \/$/m);
  } finally {
    remove(dist);
  }
});

test('indexing off: every page says noindex, yet the sitemap and llms.txt still list the real pages', () => {
  const off = { robots: 'noindex, nofollow' };
  const dist = makeDist({ 'de.html': off, 'en.html': off, 'de/produkte.html': off, 'en/products.html': off });
  try {
    const config = baseConfig({ indexing: false, expectedPages: () => ['/de', '/en', '/de/produkte', '/en/products'] });
    const result = generate(dist, config);
    assert.equal(result.pages.length, 4);
    assert.doesNotMatch(read(dist, 'sitemap.xml'), /danke/, 'a page without its own canonical stays out');
    assert.deepEqual(check(dist, config).failures, []);
  } finally {
    remove(dist);
  }
});
