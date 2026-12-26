import test from 'node:test';
import assert from 'node:assert/strict';
import { submitIndexNow, isValidKey } from '../src/indexnow.mjs';
import { baseConfig } from './fixture.mjs';

const SITEMAP = '<?xml version="1.0"?><urlset><url><loc>https://example.org/de</loc></url><url><loc>https://example.org/en</loc></url></urlset>';

/** A fake fetch that answers from a table and records every request. */
function fakeFetch(answers) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const answer = answers[String(url).split('?')[0]];
    const value = typeof answer === 'function' ? answer(calls.length) : answer;
    if (!value) return new Response('not found', { status: 404 });
    return new Response(value.body ?? '', { status: value.status ?? 200 });
  };
  fn.calls = calls;
  return fn;
}

const live = (extra = {}) => ({
  'https://example.org/a1b2c3d4e5f6a7b8.txt': { body: 'a1b2c3d4e5f6a7b8' },
  'https://example.org/sitemap.xml': { body: SITEMAP },
  'https://api.indexnow.org/indexnow': { status: 202 },
  ...extra,
});

test('isValidKey follows the IndexNow rule: 8 to 128 letters, digits or dashes', () => {
  assert.equal(isValidKey('a1b2c3d4'), true);
  assert.equal(isValidKey('short'), false);
  assert.equal(isValidKey('has space here'), false);
});

test('IndexNow sends the live sitemap addresses with the key and its location', async () => {
  const fetch = fakeFetch(live());
  const result = await submitIndexNow(baseConfig(), { fetch, log: () => {} });
  assert.equal(result.status, 202);
  assert.equal(result.count, 2);
  assert.ok(fetch.calls.filter((c) => !c.init.method).every((c) => /\?fresh=\d+$/.test(c.url)), 'live files are read past the cache');
  const post = fetch.calls.find((c) => c.init.method === 'POST');
  assert.equal(post.url, 'https://api.indexnow.org/indexnow');
  assert.deepEqual(JSON.parse(post.init.body), { host: 'example.org', key: 'a1b2c3d4e5f6a7b8', keyLocation: 'https://example.org/a1b2c3d4e5f6a7b8.txt', urlList: ['https://example.org/de', 'https://example.org/en'] });
});

test('IndexNow sends nothing while indexing is switched off or in a dry run', async () => {
  const fetch = fakeFetch(live());
  assert.equal((await submitIndexNow(baseConfig({ indexing: false }), { fetch, log: () => {} })).skipped, 'indexing is off');
  assert.equal(fetch.calls.length, 0);
  const dry = await submitIndexNow(baseConfig(), { fetch, log: () => {}, dryRun: true });
  assert.equal(dry.skipped, 'dry run');
  assert.equal(dry.count, 2);
  assert.equal(fetch.calls.some((c) => c.init.method === 'POST'), false);
});

test('IndexNow waits for the published key file and stops when it never matches', async () => {
  const slow = fakeFetch(live({ 'https://example.org/a1b2c3d4e5f6a7b8.txt': (n) => (n >= 2 ? { body: 'a1b2c3d4e5f6a7b8\n' } : null) }));
  const ok = await submitIndexNow(baseConfig(), { fetch: slow, log: () => {}, retries: 3, wait: 0 });
  assert.equal(ok.status, 202);
  const wrong = fakeFetch(live({ 'https://example.org/a1b2c3d4e5f6a7b8.txt': { body: 'other' } }));
  await assert.rejects(submitIndexNow(baseConfig(), { fetch: wrong, log: () => {}, retries: 2, wait: 0 }), /key file/);
});

test('IndexNow fails on a rejected request', async () => {
  const fetch = fakeFetch(live({ 'https://api.indexnow.org/indexnow': { status: 403 } }));
  await assert.rejects(submitIndexNow(baseConfig(), { fetch, log: () => {} }), /403/);
});

test('IndexNow needs a key', async () => {
  await assert.rejects(submitIndexNow(baseConfig({ indexnow: undefined }), { fetch: fakeFetch({}), log: () => {} }), /key/);
});
