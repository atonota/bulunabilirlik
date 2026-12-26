// Crawler policy: every search engine, AI search or answer engine and AI training crawler may read
// every page. The lists name the crawlers that publish their own user agent token, so robots.txt
// speaks to each of them by name and the check can prove that none of them is blocked.

/** Classic search engines. */
export const SEARCH_CRAWLERS = ['Googlebot', 'Googlebot-Image', 'Bingbot', 'YandexBot', 'YandexImages', 'DuckDuckBot', 'Applebot', 'Baiduspider', 'Naverbot', 'SeznamBot'];

/** AI search, answer and assistant fetchers (they open a page for a person or for an answer). */
export const AI_SEARCH_CRAWLERS = ['OAI-SearchBot', 'ChatGPT-User', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot', 'Perplexity-User', 'DuckAssistBot', 'MistralAI-User', 'meta-externalfetcher', 'Amazonbot'];

/** AI training and dataset crawlers, and the tokens that control use for training. */
export const AI_TRAINING_CRAWLERS = ['GPTBot', 'ClaudeBot', 'anthropic-ai', 'Google-Extended', 'Applebot-Extended', 'CCBot', 'meta-externalagent', 'Bytespider', 'cohere-ai', 'cohere-training-data-crawler', 'AI2Bot', 'Diffbot', 'img2dataset'];

export const AI_CRAWLERS = [...AI_SEARCH_CRAWLERS, ...AI_TRAINING_CRAWLERS];
export const ALL_CRAWLERS = [...SEARCH_CRAWLERS, ...AI_CRAWLERS];

/** robots.txt token of the shared AI Training preference (Bing, built on the IETF AI Preferences work). */
export const AI_TRAINING_TOKEN = '__usage_ai-training';

/** Page-level Microsoft preferences, in the form the Bing Webmaster FAQ documents. */
export const AI_PAGE_TAGS = ['<meta name="Bingbot" content="ai-training:allow">', '<meta name="Bingbot" content="ai-grounding:allow">'];

/** robots.txt (RFC 9309): one group that allows everything, the content signals and the sitemaps. */
export function robotsTxt({ siteRoot, cleanParams = [], sitemaps = ['sitemap.xml', 'sitemap.txt'] }) {
  return [
    `# robots.txt for ${siteRoot}`,
    '# Every crawler may read every page: search engines, AI search and answer engines,',
    '# and crawlers that collect text for AI model training. What the site grants is in /ai.txt.',
    '# Pages that must not be listed (thank-you, redirect and 404 pages) say "noindex" in their HTML head.',
    ...ALL_CRAWLERS.map((bot) => `User-agent: ${bot}`),
    'User-agent: *',
    'Allow: /',
    'Content-Signal: search=yes, ai-input=yes, ai-train=yes',
    // IETF AI Preferences (draft-ietf-aipref-attach-05, vocabulary train-ai): training allowed.
    'Content-Usage: train-ai=y',
    ...(cleanParams.length ? ['', '# Yandex: these query parameters never make a separate page.', `Clean-param: ${cleanParams.join('&')} /`] : []),
    '',
    '# Shared AI Training preference (Bing Webmaster FAQ "New AI Preferences"): training is allowed for the whole site.',
    'User-Agent: __usage_ai-training',
    'Allow: /',
    '',
    '# Every published page, with its language versions.',
    ...sitemaps.map((name) => `Sitemap: ${new URL(name, siteRoot).href}`),
    '',
  ].join('\n');
}

/** ai.txt (Spawning convention): every use is allowed; the notes say what the site owns. */
export function aiTxt({ siteRoot, notes }) {
  // The site's own notes say what it may grant: for example its own texts, while stock photos keep
  // their licence. Without notes the file says only that AI systems may read and learn from the pages.
  const lines = notes?.length ? notes : ['AI systems may read, quote and learn from every page of this site.'];
  return [
    `# ai.txt for ${siteRoot}`,
    ...lines.map((l) => `# ${String(l).replace(/\s+/g, ' ').trim()}`),
    `# Page list: ${new URL('llms.txt', siteRoot).href}`,
    'User-Agent: *',
    'Allow: /',
    '',
  ].join('\n');
}

/**
 * Parses robots.txt into groups: { agents: string[], rules: { allow: boolean, path: string }[] }.
 * Lines without a known field are ignored, like RFC 9309 asks.
 */
export function parseRobots(text) {
  const groups = [];
  let current = null;
  let lastWasAgent = false;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const field = m[1].toLowerCase();
    const value = m[2].trim();
    if (field === 'user-agent') {
      if (!lastWasAgent || !current) {
        current = { agents: [], rules: [], usage: [] };
        groups.push(current);
      }
      // Only the product token counts, like the major parsers: "GPTBot/1.1" names GPTBot.
      current.agents.push(value.startsWith('*') ? '*' : (/^[A-Za-z0-9_-]+/.exec(value)?.[0] ?? value).toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!current) continue;
    if (field === 'allow' || field === 'disallow') current.rules.push({ allow: field === 'allow', path: value });
    if (field === 'content-usage') current.usage.push(value);
  }
  return groups;
}

/** The product token of a user agent string: "Mozilla/5.0 (compatible; GPTBot/1.1)" gives candidates. */
function matchesAgent(groupAgent, userAgent) {
  if (groupAgent === '*') return false;
  const ua = userAgent.toLowerCase();
  if (ua === groupAgent) return true;
  return ua.split(/[\s;()]+/).some((part) => part.split('/')[0] === groupAgent);
}

/** Groups that apply to a user agent: every group naming it, else every "*" group (RFC 9309, 2.2.1). */
export function groupsFor(groups, userAgent) {
  const named = groups.filter((g) => g.agents.some((a) => matchesAgent(a, userAgent)));
  return named.length ? named : groups.filter((g) => g.agents.includes('*'));
}

export const rulesFor = (groups, userAgent) => groupsFor(groups, userAgent).flatMap((g) => g.rules);

/** RFC 9309, 2.2.2: paths compare in percent-encoded form, escapes in upper case. */
const normPath = (p) => p.replace(/[^\x00-\x7F]/gu, (c) => encodeURIComponent(c)).replace(/%[0-9a-f]{2}/gi, (m) => m.toUpperCase());

function ruleRegex(path) {
  const anchored = path.endsWith('$');
  const body = (anchored ? path.slice(0, -1) : path)
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${body}${anchored ? '$' : ''}`);
}

/** RFC 9309 matching: the longest matching rule wins, an allow rule wins a tie, no rule means allowed. */
export function isAllowed(groups, userAgent, path) {
  let best = null;
  for (const rule of rulesFor(groups, userAgent)) {
    if (rule.path === '') continue;
    if (!ruleRegex(normPath(rule.path)).test(normPath(path))) continue;
    const length = rule.path.length;
    if (!best || length > best.length || (length === best.length && rule.allow)) best = { length, allow: rule.allow };
  }
  return best ? best.allow : true;
}
