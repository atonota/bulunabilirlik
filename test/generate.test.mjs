import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { generate } from '../src/generate.mjs';
import { parseRobots, isAllowed } from '../src/crawlers.mjs';
import { baseConfig, makeDist, read, remove } from './fixture.mjs';

test('generate writes every machine file from the built pages', () => {
  const dist = makeDist();
  try {
    const result = generate(dist, baseConfig());
    assert.equal(result.pages.length, 4);
    for (const file of ['robots.txt', 'ai.txt', 'llms.txt', 'llms-full.txt', 'sitemap.xml', 'sitemap.txt', 'a1b2c3d4e5f6a7b8.txt', '.well-known/tdmrep.json', 'de.md', 'en.md', 'de/produkte.md', 'en/products.md']) {
      assert.ok(existsSync(join(dist, file)), `${file} exists`);
    }
    assert.equal(existsSync(join(dist, 'de/danke.md')), false, 'noindex pages get no Markdown twin');
    assert.equal(read(dist, 'a1b2c3d4e5f6a7b8.txt'), 'a1b2c3d4e5f6a7b8');
    assert.deepEqual(JSON.parse(read(dist, '.well-known/tdmrep.json')), [{ location: '/*', 'tdm-reservation': 0 }]);
    assert.equal(isAllowed(parseRobots(read(dist, 'robots.txt')), 'GPTBot', '/de'), true);
  } finally {
    remove(dist);
  }
});

test('the sitemap lists only listable pages, with lastmod, hreflang, x-default and the page photo', () => {
  const dist = makeDist();
  try {
    generate(dist, baseConfig());
    const xml = read(dist, 'sitemap.xml');
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    assert.deepEqual(locs, ['https://example.org/de', 'https://example.org/de/produkte', 'https://example.org/en', 'https://example.org/en/products']);
    assert.match(xml, /<url>\s*<loc>https:\/\/example\.org\/de\/produkte<\/loc>\s*<lastmod>2026-12-01<\/lastmod>\s*<xhtml:link rel="alternate" hreflang="de-DE" href="https:\/\/example\.org\/de\/produkte"\/>\s*<xhtml:link rel="alternate" hreflang="en-GB" href="https:\/\/example\.org\/en\/products"\/>\s*<xhtml:link rel="alternate" hreflang="x-default" href="https:\/\/example\.org\/de\/produkte"\/>\s*<image:image><image:loc>https:\/\/example\.org\/img\/produkte\.jpg<\/image:loc><\/image:image>\s*<\/url>/);
    assert.doesNotMatch(xml, /og\/default\.png/, 'the default share image is not a page photo');
    assert.equal(read(dist, 'sitemap.txt'), `${locs.join('\n')}\n`);
  } finally {
    remove(dist);
  }
});

test('a listable page without a modification date stops the build', () => {
  const dist = makeDist({ 'en.html': { lastmod: null } });
  try {
    assert.throws(() => generate(dist, baseConfig()), /no modification date.*https:\/\/example\.org\/en/s);
  } finally {
    remove(dist);
  }
});

test('an expected page missing from the build stops the build', () => {
  const dist = makeDist();
  try {
    assert.throws(() => generate(dist, baseConfig({ expectedPages: () => ['/de', '/de/preise'] })), /missing.*\/de\/preise/s);
  } finally {
    remove(dist);
  }
});

test('a machine file the site still writes itself stops the build', () => {
  const dist = makeDist({}, { 'robots.txt': 'User-agent: *\nDisallow: /\n' });
  try {
    assert.throws(() => generate(dist, baseConfig()), /robots\.txt.*already/s);
  } finally {
    remove(dist);
  }
});

test('llms.txt has the llmstxt.org shape: name, summary, details, one section per language, Optional', () => {
  const dist = makeDist();
  try {
    generate(dist, baseConfig({ llms: { summary: 'Example builds things.', details: ['First fact.'], optional: [{ title: 'Team', url: 'https://example.org/humans.txt', description: 'who made the site' }] } }));
    const text = read(dist, 'llms.txt');
    const expected = [
      '# Example',
      '',
      '> Example builds things.',
      '',
      'First fact.',
      '',
      'Every page below also has a plain Markdown copy: add .md to its address (for example https://example.org/de.md).',
      '',
      '## Deutsch (de-DE)',
      '',
      '- [Startseite](https://example.org/de): About Startseite.',
      '- [Produkte](https://example.org/de/produkte): About Produkte.',
      '',
      '## English (en-GB)',
      '',
      '- [Home](https://example.org/en): About Home.',
      '- [Products](https://example.org/en/products): About Products.',
      '',
      '## Optional',
      '',
      '- [Full text of every page](https://example.org/llms-full.txt): the main text of every page above, in Markdown',
      '- [Sitemap](https://example.org/sitemap.xml): every address with its language versions and last change',
      '- [Team](https://example.org/humans.txt): who made the site',
      '',
    ].join('\n');
    assert.equal(text, expected);
  } finally {
    remove(dist);
  }
});

test('llms.txt can rank pages: a lower rank comes first', () => {
  const dist = makeDist();
  try {
    generate(dist, baseConfig({ llms: { summary: 'S.', rank: (p) => (p.url.includes('produkt') || p.url.includes('product') ? 0 : 1) } }));
    const text = read(dist, 'llms.txt');
    assert.ok(text.indexOf('/de/produkte') < text.indexOf('(https://example.org/de)'));
  } finally {
    remove(dist);
  }
});

test('llms-full.txt carries the Markdown twin of every listed page', () => {
  const dist = makeDist();
  try {
    generate(dist, baseConfig());
    const full = read(dist, 'llms-full.txt');
    assert.match(full, /^# Example: full text$/m);
    assert.match(full, /^URL: https:\/\/example\.org\/de\/produkte$/m);
    assert.match(full, /^Language: de-DE$/m);
    assert.match(full, /^# Produkte$/m);
    assert.match(full, /Jede Firma bekommt eine eigene Datenbank/);
    assert.doesNotMatch(full, /Danke/);
  } finally {
    remove(dist);
  }
});

test('a Markdown twin starts with front matter and every HTML copy links to it', () => {
  const dist = makeDist();
  try {
    generate(dist, baseConfig());
    const md = read(dist, 'de/produkte.md');
    assert.match(md, /^---\ntitle: "Produkte"\nurl: "https:\/\/example\.org\/de\/produkte"\nlanguage: "de-DE"\nlastmod: "2026-12-01"\n---\n\n# Produkte\n/);
    assert.match(read(dist, 'de/produkte.html'), /<link rel="alternate" type="text\/markdown" href="https:\/\/example\.org\/de\/produkte\.md">\n?<\/head>/);
    assert.match(read(dist, 'de/index.html'), /<link rel="alternate" type="text\/markdown" href="https:\/\/example\.org\/de\.md">/, 'the folder copy links to the same twin');
    assert.doesNotMatch(read(dist, 'de/danke.html'), /text\/markdown/);
  } finally {
    remove(dist);
  }
});

test('generate refuses a config without a site address or locales', () => {
  const dist = makeDist();
  try {
    assert.throws(() => generate(dist, { ...baseConfig(), site: '' }), /site/);
    assert.throws(() => generate(dist, { ...baseConfig(), locales: [] }), /locales/);
    assert.throws(() => generate(dist, { ...baseConfig(), base: '/x/' }), /base/);
    assert.throws(() => generate(dist, { ...baseConfig(), indexnow: { key: 'short' } }), /IndexNow key/);
  } finally {
    remove(dist);
  }
});
