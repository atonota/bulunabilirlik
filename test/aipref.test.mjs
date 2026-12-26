// AI usage preferences: the IETF AI Preferences draft (draft-ietf-aipref-attach-05, Content-Usage in
// robots.txt, vocabulary train-ai=y) and Microsoft's preferences (Bing Webmaster FAQ "New AI
// Preferences", 30 October 2026): the __usage_ai-training robots.txt group and the page-level
// Bingbot ai-training and ai-grounding meta tags. Every signal says allow.
import test from 'node:test';
import assert from 'node:assert/strict';
import { robotsTxt, parseRobots, isAllowed } from '../src/crawlers.mjs';
import { generate } from '../src/generate.mjs';
import { check, CHECKS } from '../src/check.mjs';
import { baseConfig, makeDist, read, remove, write } from './fixture.mjs';

function run({ overrides = {}, after } = {}) {
  const dist = makeDist(overrides);
  try {
    generate(dist, baseConfig());
    if (after) after(dist);
    return check(dist, baseConfig()).failures.filter((f) => f.check === 'ai-preferences');
  } finally {
    remove(dist);
  }
}

test('robots.txt carries the IETF Content-Usage allow and the shared __usage_ai-training Allow group', () => {
  const text = robotsTxt({ siteRoot: 'https://example.org/' });
  assert.match(text, /^User-agent: \*\nAllow: \/\nContent-Signal: search=yes, ai-input=yes, ai-train=yes\nContent-Usage: train-ai=y$/m);
  assert.match(text, /^User-Agent: __usage_ai-training\nAllow: \/$/m);
  const groups = parseRobots(text);
  assert.equal(isAllowed(groups, '__usage_ai-training', '/'), true);
  assert.deepEqual(groups.find((g) => g.agents.includes('*')).usage, ['train-ai=y']);
});

test('every HTML page gets the page-level Bingbot AI Training and AI Grounding allow tags, once', () => {
  const dist = makeDist();
  try {
    generate(dist, baseConfig());
    for (const file of ['de.html', 'de/produkte.html', 'de/index.html', 'de/danke.html']) {
      const html = read(dist, file);
      assert.equal(html.match(/<meta name="Bingbot" content="ai-training:allow">/g)?.length, 1, file);
      assert.equal(html.match(/<meta name="Bingbot" content="ai-grounding:allow">/g)?.length, 1, file);
    }
    assert.doesNotMatch(read(dist, 'index.html'), /ai-training/, 'a redirect page stays as it is');
  } finally {
    remove(dist);
  }
});

test('ai-preferences: a correct site passes, and the check is part of the list', () => {
  assert.ok(CHECKS.includes('ai-preferences'));
  assert.deepEqual(run(), []);
});

test('ai-preferences: noarchive, nocache, a training or grounding Disallow or DisallowExtended fail on any page', () => {
  for (const head of ['<meta name="robots" content="index, follow, noarchive">', '<meta name="bingbot" content="nocache">', '<meta name="Bingbot" content="ai-training:disallow">', '<meta name="Bingbot" content="ai-grounding:disallow">', '<meta name="Bingbot" content="ai-grounding:disallowextended">']) {
    assert.equal(run({ overrides: { 'en.html': { head } } }).length >= 1, true, head);
  }
  const system = run({ overrides: { 'de/danke.html': { head: '<meta name="robots" content="noindex, noarchive">' } } });
  assert.equal(system.length, 1, 'system pages count too');
});

test('ai-preferences: missing allow signals fail', () => {
  const noTags = run({ after: (d) => write(d, 'en.html', read(d, 'en.html').replace(/<meta name="Bingbot" content="ai-(training|grounding):allow">\n?/g, '')) });
  assert.match(noTags.map((f) => f.message).join('\n'), /ai-training:allow/);
  assert.match(noTags.map((f) => f.message).join('\n'), /ai-grounding:allow/);
  const noUsage = run({ after: (d) => write(d, 'robots.txt', read(d, 'robots.txt').replace('Content-Usage: train-ai=y\n', '')) });
  assert.match(noUsage.map((f) => f.message).join('\n'), /Content-Usage/);
  const noGroup = run({ after: (d) => write(d, 'robots.txt', read(d, 'robots.txt').replace('User-Agent: __usage_ai-training\nAllow: /\n', '')) });
  assert.match(noGroup.map((f) => f.message).join('\n'), /__usage_ai-training/);
});

test('ai-preferences: a training reservation in robots.txt or in a header file fails', () => {
  const usageNo = run({ after: (d) => write(d, 'robots.txt', read(d, 'robots.txt').replace('Content-Usage: train-ai=y', 'Content-Usage: train-ai=n')) });
  assert.ok(usageNo.length >= 1);
  const group = run({ after: (d) => write(d, 'robots.txt', `${read(d, 'robots.txt')}\nUser-Agent: __usage_ai-training\nDisallow: /\n`) });
  assert.ok(group.length >= 1);
  const headers = run({ after: (d) => write(d, '_headers', '/*\n  X-Robots-Tag: Bingbot: ai-grounding:disallowextended\n') });
  assert.ok(headers.length >= 1);
});
