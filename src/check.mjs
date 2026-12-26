// The build check. It reads dist like a crawler without JavaScript and fails on anything that keeps a
// search or AI engine from finding, reading or using the site. Every failure names its check, its file
// and what to fix.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { normalizeConfig } from './config.mjs';
import { AI_TRAINING_TOKEN, ALL_CRAWLERS, parseRobots, isAllowed, groupsFor } from './crawlers.mjs';
import { allText, twinFile, twinUrl } from './html.mjs';
import { isHreflang } from './head.mjs';
import { LASTMOD, machineFiles, ownedFiles, readPages } from './generate.mjs';
import { findReservations } from './reservation.mjs';
import { validateJsonLd } from './validate-jsonld.mjs';

export const CHECKS = ['crawlers', 'training-reservation', 'ai-preferences', 'content', 'consent', 'jsonld', 'hreflang', 'canonical', 'sitemap', 'llms'];
const TEXT_FILES = /\.(txt|md|json|xml|webmanifest|html)$/;
const read = (dist, file) => (existsSync(join(dist, file)) ? readFileSync(join(dist, file), 'utf8') : null);
const pathOf = (url) => new URL(url).pathname;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function allFiles(dist) {
  const out = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else out.push(relative(dist, full).split(sep).join('/'));
    }
  };
  walk(dist);
  return out.sort();
}

function checkCrawlers(ctx) {
  const { dist, config, pages, all, fail } = ctx;
  if (config.base) fail('robots.txt', `robots.txt, ai.txt and .well-known/tdmrep.json only work at the origin root (${config.site}/robots.txt). Under the base path ${config.base} they have no effect: publish them at the origin root`);
  const robots = read(dist, 'robots.txt');
  if (robots === null) fail('robots.txt', 'robots.txt is missing');
  else {
    const groups = parseRobots(robots);
    // Pages, their Markdown twins and the machine files must all be readable.
    const machine = ['llms.txt', 'llms-full.txt', 'sitemap.xml'].map((f) => pathOf(new URL(f, config.siteRoot).href));
    const paths = ['/', ...pages.map((p) => pathOf(p.url)), ...pages.map((p) => pathOf(twinUrl(p.file, config))), ...machine];
    // Strict reading: the merged RFC 9309 result, and each applying group alone, because some
    // crawlers obey only the first group that names them.
    for (const bot of [...ALL_CRAWLERS, 'AnyOtherCrawler/1.0']) {
      const applying = groupsFor(groups, bot);
      const blocked = paths.filter((p) => !isAllowed(groups, bot, p) || applying.some((g) => !isAllowed([g], bot, p)));
      // Name a page, a Markdown twin and a machine file when each kind is blocked.
      const shown = [...new Set([blocked.find((p) => !p.endsWith('.md') && !p.endsWith('.txt') && !p.endsWith('.xml')), blocked.find((p) => p.endsWith('.md')), blocked.find((p) => /\.(txt|xml)$/.test(p))].filter(Boolean))];
      if (blocked.length) fail('robots.txt', `${bot} may not read ${shown.join(', ')}${blocked.length > shown.length ? ` and ${blocked.length - shown.length} more` : ''}. Every search, AI search and AI training crawler must be allowed`);
    }
  }
  const ai = read(dist, 'ai.txt');
  if (ai !== null && /^\s*Disallow:\s*\S/im.test(ai)) fail('ai.txt', 'ai.txt has a Disallow line. It must allow every use');
  for (const page of all) {
    if (/\bno(image)?ai\b/.test(page.robots)) fail(page.file, `the robots meta tag says "${page.robots}": noai and noimageai block AI use`);
    if (page.listable && /\bnosnippet\b|max-snippet:\s*0\b/.test(page.robots)) fail(page.file, `the robots meta tag says "${page.robots}": nosnippet keeps the page out of AI answers and snippets`);
    // A bot tag may repeat the page's own noindex (system pages); it may not block one bot alone.
    for (const m of page.botMetas) {
      const blocks = /\b(noai|noimageai)\b/i.test(m.content) || (!page.noindex && /\b(noindex|none|nofollow)\b/i.test(m.content));
      if (blocks) fail(page.file, `<meta name="${m.name}" content="${m.content}"> blocks the ${m.name} crawler`);
    }
  }
  const headers = read(dist, '_headers');
  if (headers && /x-robots-tag:[^\n]*\b(noai|noimageai|noindex|none)\b/i.test(headers)) fail('_headers', 'an X-Robots-Tag header blocks crawlers');
}

function checkReservation(ctx) {
  const { dist, config, all, pages, fail } = ctx;
  const tdm = read(dist, '.well-known/tdmrep.json');
  if (tdm !== null) {
    let entries = [];
    try {
      entries = [JSON.parse(tdm)].flat();
    } catch {
      fail('.well-known/tdmrep.json', 'tdmrep.json is not valid JSON');
    }
    if (entries.some((e) => Number(e?.['tdm-reservation']) === 1)) fail('.well-known/tdmrep.json', 'tdmrep.json reserves text and data mining (tdm-reservation: 1)');
  }
  for (const page of all) if (page.tdmMeta !== undefined && Number(page.tdmMeta) === 1) fail(page.file, '<meta name="tdm-reservation" content="1"> reserves text and data mining');
  // Generated files repeat the page text; the pages and the site's own text files are enough.
  const generated = new Set([...ownedFiles(config), ...pages.map((p) => twinFile(p.file))]);
  const htmlByFile = new Map(all.map((p) => [p.file, p]));
  for (const file of allFiles(dist).filter((f) => TEXT_FILES.test(f) && !generated.has(f))) {
    const text = htmlByFile.has(file) ? allText(htmlByFile.get(file).doc) : read(dist, file);
    const hits = findReservations(text, { allow: config.reservation.allow });
    if (hits.length) fail(file, `AI-training reservation wording (${hits[0].rule}): "${hits[0].sentence}"${hits.length > 1 ? ` and ${plural(hits.length - 1, 'more sentence')}` : ''}`);
  }
}

// Microsoft reads these from 1 February 2027; after 1 March 2027 noarchive and nocache are no longer
// training or grounding preferences. Every signal must say allow, explicitly.
const RESTRICTS = /\bnoarchive\b|\bnocache\b|\bai-training\s*:\s*disallow\b|\bai-grounding\s*:\s*disallow(extended)?\b/i;

function checkAiPreferences(ctx) {
  const { dist, all, pages, fail } = ctx;
  const robots = read(dist, 'robots.txt');
  if (robots !== null) {
    const groups = parseRobots(robots);
    const star = groups.filter((g) => g.agents.includes('*'));
    if (!star.some((g) => g.usage.some((u) => /(^|[\s,])train-ai=y\b/.test(u)))) fail('robots.txt', 'robots.txt has no "Content-Usage: train-ai=y" line in the User-agent: * group (IETF AI Preferences)');
    for (const g of groups) for (const u of g.usage) if (/(^|[\s,])train-ai=n\b/.test(u)) fail('robots.txt', `"Content-Usage: ${u}" refuses AI training`);
    const token = groups.filter((g) => g.agents.includes(AI_TRAINING_TOKEN));
    if (!token.length || !token.some((g) => g.rules.some((r) => r.allow && r.path === '/'))) fail('robots.txt', `robots.txt has no "User-Agent: ${AI_TRAINING_TOKEN}" group with "Allow: /" (shared AI Training preference)`);
    const blocked = ['/', ...pages.map((p) => pathOf(p.url))].find((p) => token.some((g) => !isAllowed([g], AI_TRAINING_TOKEN, p)));
    if (token.length && blocked) fail('robots.txt', `the ${AI_TRAINING_TOKEN} group refuses AI training for ${blocked}`);
  }
  for (const page of all) {
    if (!page.complete || page.redirect) continue;
    for (const d of page.directives) if (RESTRICTS.test(d.content)) fail(page.file, `<meta name="${d.name}" content="${d.content}"> restricts AI training or grounding`);
  }
  for (const page of pages) {
    if (!page.aiTraining) fail(page.file, 'the page has no <meta name="Bingbot" content="ai-training:allow">');
    if (!page.aiGrounding) fail(page.file, 'the page has no <meta name="Bingbot" content="ai-grounding:allow">');
  }
  const headers = read(dist, '_headers');
  if (headers && /x-robots-tag:[^\n]*(\bnoarchive\b|\bnocache\b|ai-training\s*:\s*disallow|ai-grounding\s*:\s*disallow)/i.test(headers)) fail('_headers', 'an X-Robots-Tag header restricts AI training or grounding');
}

function checkContent(ctx) {
  const { config, pages, fail } = ctx;
  for (const page of pages) {
    if (!page.hasMain) {
      fail(page.file, 'the page has no <main> element, so its real content cannot be found');
      continue;
    }
    if (page.mainHidden) {
      fail(page.file, '<main> is hidden until JavaScript runs');
      continue;
    }
    const min = config.content.pages[page.url] ?? config.content.minWords;
    if (page.mainWords < min) fail(page.file, `${plural(page.mainWords, 'word')} in <main> before JavaScript runs, at least ${min} needed`);
  }
}

function checkConsent(ctx) {
  const { config, pages, fail } = ctx;
  if (!config.consent?.selector) return;
  for (const page of pages) {
    if (!page.consent) continue;
    if (!page.consent.afterMain) fail(page.file, 'the consent banner comes before the main content. Put it after </main>, for example at the end of <body>');
    if (!page.consent.named) fail(page.file, 'the consent banner has no accessible name: give it aria-labelledby or aria-label');
  }
}

function checkJsonLd(ctx) {
  for (const page of ctx.pages) {
    if (!page.jsonld.length) {
      ctx.fail(page.file, 'the page has no JSON-LD block');
      continue;
    }
    page.jsonld.forEach((block, i) => {
      if (block.error) ctx.fail(page.file, `JSON-LD block ${i + 1} is not valid JSON: ${block.error}`);
      else for (const message of validateJsonLd(block.data)) ctx.fail(page.file, `JSON-LD block ${i + 1}: ${message}`);
    });
  }
}

const primary = (code) => code.toLowerCase().split('-')[0];
const isDefault = (code) => code.toLowerCase() === 'x-default';
/** A hreflang code fits a page language when the language matches and the regions do not differ. */
const fits = (code, lang) => Boolean(lang) && primary(code) === primary(lang) && !(code.includes('-') && lang.includes('-') && code.toLowerCase() !== lang.toLowerCase());
const clusterKey = (alts) => alts.map((a) => `${a.hreflang.toLowerCase()} ${a.href}`).sort().join('\n');

function checkHreflang(ctx) {
  const { pages, fail } = ctx;
  const byUrl = new Map(pages.map((p) => [p.url, p]));
  for (const page of pages) {
    const alts = page.alternates;
    if (!alts.length) continue;
    const seen = new Set();
    for (const a of alts) {
      if (!isHreflang(a.hreflang)) fail(page.file, `hreflang "${a.hreflang}" is not a language code like de-DE`);
      if (seen.has(a.hreflang.toLowerCase())) fail(page.file, `hreflang ${a.hreflang} is listed twice`);
      seen.add(a.hreflang.toLowerCase());
      if (!/^https?:\/\//.test(a.href)) fail(page.file, `hreflang ${a.hreflang} must use an absolute address, not ${a.href}`);
    }
    const langs = alts.filter((a) => !isDefault(a.hreflang));
    const selfCodes = langs.filter((a) => a.href === page.url).map((a) => a.hreflang);
    if (!selfCodes.length) fail(page.file, `${page.url} does not list itself among its hreflang links`);
    if (new Set(langs.map((a) => a.hreflang.toLowerCase())).size >= 2 && !alts.some((a) => isDefault(a.hreflang))) fail(page.file, `${page.url} has language versions but no x-default link`);
    const selfCode = selfCodes[0] ?? page.lang;
    // One address may stand for several codes (en-GB and en-US): group the codes by address.
    const targets = new Map();
    for (const a of alts) {
      if (a.href === page.url) continue;
      targets.set(a.href, [...(targets.get(a.href) ?? []), a.hreflang]);
    }
    for (const [href, codes] of targets) {
      const target = byUrl.get(href);
      if (!target) {
        fail(page.file, `hreflang ${codes.join(', ')} points to ${href}, which is not a listed page`);
        continue;
      }
      const langCodes = codes.filter((c) => !isDefault(c) && isHreflang(c));
      if (!langCodes.length) continue;
      if (!langCodes.some((c) => fits(c, target.lang))) fail(page.file, `hreflang ${langCodes.join(', ')} points to ${href}, but that page says lang="${target.lang}"`);
      if (!target.alternates.some((b) => b.href === page.url && !isDefault(b.hreflang))) {
        fail(target.file, `${page.url} lists hreflang ${langCodes.join(', ')} ${href}, but that page does not link back with hreflang ${selfCode}`);
      } else if (clusterKey(target.alternates) !== clusterKey(alts)) {
        fail(target.file, `${href} and ${page.url} do not list the same language versions. Every version must list all versions`);
      }
    }
  }
}

function checkCanonical(ctx) {
  const { all, pages, fail } = ctx;
  const listed = new Set(pages.map((p) => p.url));
  for (const page of all) {
    if (page.redirect || page.noindex || !page.complete) continue;
    if (!page.canonicals.length) {
      fail(page.file, `${page.file}: an indexable page has no canonical link`);
      continue;
    }
    if (page.canonicals.length > 1) fail(page.file, `${plural(page.canonicals.length, 'canonical link')}, exactly one is allowed`);
    const c = page.canonicals[0];
    if (!/^https?:\/\//.test(c)) fail(page.file, `the canonical must be an absolute address, not ${c}`);
    else if (!listed.has(c)) fail(page.file, `the canonical ${c} is not a listed page (it is missing from the sitemap)`);
  }
}

function checkSitemap(ctx) {
  const { dist, pages, fail } = ctx;
  const text = read(dist, 'sitemap.xml');
  if (text === null) {
    fail('sitemap.xml', 'sitemap.xml is missing');
    return;
  }
  const byUrl = new Map(pages.map((p) => [p.url, p]));
  const entries = [...text.matchAll(/<url>([\s\S]*?)<\/url>/g)].map((m) => ({
    loc: /<loc>([^<]*)<\/loc>/.exec(m[1])?.[1]?.replace(/&amp;/g, '&'),
    lastmod: /<lastmod>([^<]*)<\/lastmod>/.exec(m[1])?.[1],
    alternates: [...m[1].matchAll(/<xhtml:link rel="alternate" hreflang="([^"]+)" href="([^"]+)"\/>/g)].map((a) => `${a[1]} ${a[2].replace(/&amp;/g, '&')}`),
  }));
  const locs = new Set(entries.map((e) => e.loc));
  for (const p of pages) if (!locs.has(p.url)) fail('sitemap.xml', `${p.url} is a listed page but not in sitemap.xml`);
  for (const e of entries) {
    const page = byUrl.get(e.loc);
    if (!page) {
      fail('sitemap.xml', `${e.loc} is in sitemap.xml but is not a listed page (missing, noindex or with another canonical)`);
      continue;
    }
    if (!LASTMOD.test(e.lastmod ?? '')) fail('sitemap.xml', `${e.loc} has no valid lastmod`);
    const expected = page.alternates.map((a) => `${a.hreflang} ${a.href}`).sort().join('\n');
    if (e.alternates.sort().join('\n') !== expected) fail('sitemap.xml', `the hreflang links of ${e.loc} in sitemap.xml differ from the page`);
  }
  const txt = read(dist, 'sitemap.txt');
  if (txt !== null && txt.trim().split('\n').sort().join('\n') !== [...locs].sort().join('\n')) fail('sitemap.txt', 'sitemap.txt does not list the same addresses as sitemap.xml');
}

function checkLlms(ctx) {
  const { dist, config, pages, fail } = ctx;
  const expected = machineFiles(pages, config);
  const files = Object.keys(expected).filter((f) => f === 'llms.txt' || f === 'llms-full.txt' || f.endsWith('.md'));
  for (const file of files) {
    const actual = read(dist, file);
    if (actual === null) fail(file, `${file} is missing`);
    else if (actual !== expected[file]) fail(file, `${file} is stale: it does not match the built pages. Build again with the bulunabilirlik integration`);
  }
}

const RUNNERS = { crawlers: checkCrawlers, 'training-reservation': checkReservation, 'ai-preferences': checkAiPreferences, content: checkContent, consent: checkConsent, jsonld: checkJsonLd, hreflang: checkHreflang, canonical: checkCanonical, sitemap: checkSitemap, llms: checkLlms };

/** Runs every check on a built site. Returns { checks, pages, failures }. */
export function check(dist, input, { only = CHECKS } = {}) {
  const config = normalizeConfig(input);
  const unknown = only.filter((n) => !RUNNERS[n]);
  if (unknown.length) throw new Error(`bulunabilirlik: unknown check ${unknown.join(', ')}. Known checks: ${CHECKS.join(', ')}`);
  if (!existsSync(dist)) throw new Error(`bulunabilirlik: the build folder ${dist} does not exist. Build the site first`);
  const all = readPages(dist, config);
  const pages = all.filter((p) => p.listable);
  const failures = [];
  for (const name of only) {
    const fail = (file, message) => failures.push({ check: name, file, message });
    RUNNERS[name]({ dist, config, all, pages, fail });
  }
  return { checks: [...only], pages: pages.length, failures };
}
