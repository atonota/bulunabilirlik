// IndexNow: tells Bing, Yandex, Seznam, Naver and the other engines that share IndexNow about the
// published addresses. Runs in the deploy workflow after the Pages deploy, reads the live sitemap and
// first waits until the live key file matches, so engines can verify the key.
import { normalizeConfig } from './config.mjs';
export { isValidKey } from './indexnow-key.mjs';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const TIMEOUT = 30_000;
// GitHub Pages caches files for about ten minutes: a fresh query asks for the new deploy.
const fresh = (url) => `${url}?fresh=${Date.now()}`;

export async function submitIndexNow(input, { fetch = globalThis.fetch, log = console.log, dryRun = false, retries = 12, wait = 10_000 } = {}) {
  const config = normalizeConfig(input);
  if (!config.indexnow) throw new Error('IndexNow: the config has no indexnow.key');
  if (!config.indexing) {
    log('IndexNow skipped: indexing is off, the pages say noindex.');
    return { skipped: 'indexing is off', count: 0 };
  }
  const root = config.siteRoot;
  const { key, endpoint } = config.indexnow;
  const keyLocation = new URL(`${key}.txt`, root).href;
  const sitemapUrl = new URL('sitemap.xml', root).href;
  let urlList = [];
  if (!dryRun) {
    for (let attempt = 1; ; attempt++) {
      // A network error counts like a missing file: wait and try again.
      const res = await fetch(fresh(keyLocation), { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT) }).catch((error) => ({ ok: false, status: error.name }));
      const body = res.ok ? (await res.text()).trim() : '';
      if (body === key) break;
      if (attempt >= retries) throw new Error(`IndexNow: the live key file ${keyLocation} does not hold the key (HTTP ${res.status}). Is the deploy finished?`);
      log(`IndexNow: waiting for ${keyLocation} (attempt ${attempt} of ${retries})`);
      await sleep(wait);
    }
  }
  const sitemap = await fetch(fresh(sitemapUrl), { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT) });
  if (!sitemap.ok) throw new Error(`IndexNow: ${sitemapUrl} answered HTTP ${sitemap.status}`);
  urlList = [...(await sitemap.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, '&')).slice(0, 10_000);
  if (!urlList.length) throw new Error(`IndexNow: ${sitemapUrl} lists no addresses`);
  if (dryRun) {
    log(`IndexNow (dry run): ${urlList.length} addresses for ${new URL(root).host}`);
    return { skipped: 'dry run', count: urlList.length };
  }
  const res = await fetch(endpoint, {
    method: 'POST',
    signal: AbortSignal.timeout(TIMEOUT),
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: new URL(root).host, key, keyLocation, urlList }),
  });
  log(`IndexNow: ${urlList.length} addresses sent, HTTP ${res.status}`);
  if (res.status >= 400) throw new Error(`IndexNow: the request was rejected with HTTP ${res.status}`);
  return { status: res.status, count: urlList.length };
}
