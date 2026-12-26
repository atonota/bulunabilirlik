import test from 'node:test';
import assert from 'node:assert/strict';
import { AI_CRAWLERS, SEARCH_CRAWLERS, ALL_CRAWLERS, robotsTxt, aiTxt, parseRobots, isAllowed } from '../src/crawlers.mjs';

test('the crawler lists name search, AI search and AI training crawlers', () => {
  for (const bot of ['Googlebot', 'Bingbot', 'YandexBot']) assert.ok(SEARCH_CRAWLERS.includes(bot), bot);
  for (const bot of ['GPTBot', 'ClaudeBot', 'Google-Extended', 'CCBot', 'OAI-SearchBot', 'PerplexityBot', 'Claude-SearchBot']) assert.ok(AI_CRAWLERS.includes(bot), bot);
  assert.equal(new Set(ALL_CRAWLERS).size, ALL_CRAWLERS.length, 'no crawler is listed twice');
});

test('robots.txt allows every known crawler and lists the sitemap', () => {
  const text = robotsTxt({ siteRoot: 'https://example.org/', cleanParams: ['intent', 'product_id'] });
  const rules = parseRobots(text);
  for (const bot of [...ALL_CRAWLERS, 'SomeNewBot/1.0']) {
    assert.equal(isAllowed(rules, bot, '/'), true, `${bot} may read /`);
    assert.equal(isAllowed(rules, bot, '/de/produkte'), true, `${bot} may read a page`);
  }
  assert.match(text, /^Sitemap: https:\/\/example\.org\/sitemap\.xml$/m);
  assert.match(text, /^Content-Signal: search=yes, ai-input=yes, ai-train=yes$/m);
  assert.match(text, /^Clean-param: intent&product_id \/$/m);
  assert.doesNotMatch(text, /^Disallow:\s*\S/m);
});

test('robots.txt for a site under a base path lists the sitemap under that path', () => {
  const text = robotsTxt({ siteRoot: 'https://example.github.io/site/' });
  assert.match(text, /^Sitemap: https:\/\/example\.github\.io\/site\/sitemap\.xml$/m);
});

test('ai.txt allows every use', () => {
  const text = aiTxt({ siteRoot: 'https://example.org/' });
  assert.match(text, /^User-Agent: \*$/m);
  assert.match(text, /^Allow: \/$/m);
  assert.doesNotMatch(text, /^Disallow/m);
});

test('the robots parser follows RFC 9309: most specific group, longest rule, allow wins a tie', () => {
  const rules = parseRobots(['User-agent: *', 'Disallow: /private', 'Allow: /private/open', '', 'User-agent: GPTBot', 'Disallow: /', '', 'User-agent: ClaudeBot', 'Allow: /', 'Disallow: /'].join('\n'));
  assert.equal(isAllowed(rules, 'Mozilla/5.0 (compatible; GPTBot/1.1)', '/'), false);
  assert.equal(isAllowed(rules, 'gptbot', '/x'), false, 'user agent names match without case');
  assert.equal(isAllowed(rules, 'Googlebot', '/private/x'), false);
  assert.equal(isAllowed(rules, 'Googlebot', '/private/open/x'), true);
  assert.equal(isAllowed(rules, 'Googlebot', '/public'), true);
  assert.equal(isAllowed(rules, 'ClaudeBot', '/'), true, 'allow wins when both rules are equally long');
});

test('the robots parser understands * and $ in paths and merges repeated groups', () => {
  const rules = parseRobots(['User-agent: Bingbot', 'Disallow: /*.pdf$', '', 'User-agent: Bingbot', 'Disallow: /tmp/'].join('\n'));
  assert.equal(isAllowed(rules, 'Bingbot', '/a/b.pdf'), false);
  assert.equal(isAllowed(rules, 'Bingbot', '/a/b.pdf.html'), true);
  assert.equal(isAllowed(rules, 'Bingbot', '/tmp/x'), false);
  assert.equal(isAllowed(rules, 'Bingbot', '/'), true);
});

test('an empty Disallow allows everything', () => {
  const rules = parseRobots('User-agent: *\nDisallow:\n');
  assert.equal(isAllowed(rules, 'GPTBot', '/'), true);
});
