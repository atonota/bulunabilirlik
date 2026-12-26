import test from 'node:test';
import assert from 'node:assert/strict';
import { readPage, toMarkdown, addressOf, twinPath } from '../src/html.mjs';
import { page, PAGES, SITE, baseConfig } from './fixture.mjs';

const config = baseConfig();

test('addressOf maps built files to the addresses a static host serves', () => {
  assert.equal(addressOf('de/produkte.html', { site: SITE, base: '' }), 'https://example.org/de/produkte');
  assert.equal(addressOf('index.html', { site: SITE, base: '' }), 'https://example.org/');
  assert.equal(addressOf('de/index.html', { site: SITE, base: '' }), 'https://example.org/de/');
  assert.equal(addressOf('de.html', { site: 'https://example.github.io', base: '/site' }), 'https://example.github.io/site/de');
});

test('twinPath follows the llms.txt convention: the address plus .md, index.html.md for folders', () => {
  assert.equal(twinPath('https://example.org/de/produkte', { site: SITE, base: '' }), 'de/produkte.md');
  assert.equal(twinPath('https://example.org/', { site: SITE, base: '' }), 'index.html.md');
  assert.equal(twinPath('https://example.github.io/site/de', { site: 'https://example.github.io', base: '/site' }), 'de.md');
});

test('readPage reads the head and the main content of a built page', () => {
  const p = readPage(page(PAGES['de/produkte.html']), 'de/produkte.html', config);
  assert.equal(p.url, 'https://example.org/de/produkte');
  assert.equal(p.lang, 'de-DE');
  assert.equal(p.complete, true);
  assert.equal(p.listable, true);
  assert.deepEqual(p.canonicals, ['https://example.org/de/produkte']);
  assert.deepEqual(p.alternates, [
    { hreflang: 'de-DE', href: 'https://example.org/de/produkte' },
    { hreflang: 'en-GB', href: 'https://example.org/en/products' },
    { hreflang: 'x-default', href: 'https://example.org/de/produkte' },
  ]);
  assert.equal(p.lastmod, '2026-12-01');
  assert.equal(p.title, 'Produkte');
  assert.equal(p.description, 'About Produkte.');
  assert.equal(p.image, 'https://example.org/img/produkte.jpg');
  assert.equal(p.jsonld.length, 1);
  assert.equal(p.jsonld[0].data['@type'], 'WebPage');
  assert.ok(p.mainWords >= 20, `main has ${p.mainWords} words`);
  assert.equal(p.consentAfterMain, true);
});

test('readPage marks noindex, redirect and foreign-canonical pages as not listable', () => {
  assert.equal(readPage(page(PAGES['de/danke.html']), 'de/danke.html', config).listable, false);
  assert.equal(readPage(page(PAGES['de.html']), 'de/index.html', config).listable, false, 'a folder copy points elsewhere');
  const redirect = '<!doctype html><html><head><meta http-equiv="refresh" content="0; url=/de"></head><body></body></html>';
  const r = readPage(redirect, 'index.html', config);
  assert.equal(r.redirect, true);
  assert.equal(r.listable, false);
});

test('readPage sees a consent banner that comes before the main content', () => {
  const p = readPage(page({ ...PAGES['de.html'], consentFirst: true }), 'de.html', config);
  assert.equal(p.consentAfterMain, false);
});

test('readPage counts only text a visitor sees without JavaScript', () => {
  const main = '<main><h1>Leer</h1><div hidden><p>' + 'versteckt '.repeat(50) + '</p></div><template><p>' + 'vorlage '.repeat(50) + '</p></template><script>var a = "skript skript";</script><p style="display:none">' + 'unsichtbar '.repeat(40) + '</p></main>';
  const p = readPage(page({ ...PAGES['de.html'], main }), 'de.html', config);
  assert.equal(p.mainWords, 1);
});

test('readPage keeps a broken JSON-LD block with its error', () => {
  const p = readPage(page({ ...PAGES['de.html'], jsonld: ['{"@context": "https://schema.org", '] }), 'de.html', config);
  assert.equal(p.jsonld.length, 1);
  assert.ok(p.jsonld[0].error);
});

test('toMarkdown turns the main content into clean Markdown', () => {
  const main = `<main>
    <nav aria-label="Breadcrumb"><ol><li><a href="/de">Start</a></li></ol></nav>
    <h1>Produkte &amp; Preise</h1>
    <p>Die <strong>Plattform</strong> ist <em>offen</em>. Lesen Sie <a href="/de/sdk">das SDK</a> oder <a href="https://github.com/x">GitHub</a>.</p>
    <h2>Pläne</h2>
    <ul><li>Start<ul><li>Probe</li></ul></li><li>Wachstum</li></ul>
    <ol><li>Erst</li><li>Dann</li></ol>
    <table><thead><tr><th>Plan</th><th>Preis</th></tr></thead><tbody><tr><td>Start</td><td>400 | USD</td></tr></tbody></table>
    <dl><dt>Mandant</dt><dd>Eine Firma.</dd></dl>
    <pre><code>npm ci</code></pre>
    <blockquote><p>Zitat</p></blockquote>
    <figure><img src="/img/a.jpg" alt="Ein Bild"><figcaption>Bildtext</figcaption></figure>
    <img src="/img/deko.svg" alt="">
    <button type="button">Öffnen</button>
    <p data-nosnippet>Fußnote ohne Ausschnitt</p>
    <p>Zeile<br>zwei</p>
  </main>`;
  const md = toMarkdown(page({ ...PAGES['de.html'], main }), 'https://example.org/de');
  assert.match(md, /^# Produkte & Preise$/m);
  assert.match(md, /Die \*\*Plattform\*\* ist \*offen\*\. Lesen Sie \[das SDK\]\(https:\/\/example\.org\/de\/sdk\) oder \[GitHub\]\(https:\/\/github\.com\/x\)\./);
  assert.match(md, /^## Pläne$/m);
  assert.match(md, /^- Start\n {2}- Probe\n- Wachstum$/m);
  assert.match(md, /^1\. Erst\n2\. Dann$/m);
  assert.match(md, /^\| Plan \| Preis \|\n\| --- \| --- \|\n\| Start \| 400 \\\| USD \|$/m);
  assert.match(md, /^\*\*Mandant\*\*: Eine Firma\.$/m);
  assert.match(md, /^```\nnpm ci\n```$/m);
  assert.match(md, /^> Zitat$/m);
  assert.match(md, /!\[Ein Bild\]\(https:\/\/example\.org\/img\/a\.jpg\)/);
  assert.match(md, /^Bildtext$/m);
  assert.doesNotMatch(md, /deko\.svg/);
  assert.doesNotMatch(md, /Öffnen/);
  assert.doesNotMatch(md, /Fußnote/);
  assert.match(md, /Zeile\s+zwei/);
  assert.doesNotMatch(md, /\n{3,}/);
});
