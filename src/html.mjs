// Reads a built HTML page the way a crawler without JavaScript does: the head data, the main content
// as Markdown and the words a visitor sees before any script runs.
import { parse } from 'parse5';
import { ALL_CRAWLERS } from './crawlers.mjs';
import { normalizeConfig } from './config.mjs';

const BLOCK = new Set(['address', 'article', 'aside', 'blockquote', 'caption', 'details', 'dd', 'div', 'dl', 'dt', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hgroup', 'hr', 'legend', 'li', 'main', 'ol', 'p', 'pre', 'section', 'summary', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'ul']);
const SKIP_TAGS = new Set(['script', 'style', 'template', 'noscript', 'svg', 'math', 'button', 'select', 'option', 'textarea', 'input', 'iframe', 'object', 'canvas', 'dialog', 'head']);
const BOT_NAMES = new Set(ALL_CRAWLERS.map((b) => b.toLowerCase()));

export const attr = (node, name) => node.attrs?.find((a) => a.name === name)?.value;
const children = (node) => node.childNodes ?? [];
const isElement = (node) => Boolean(node.tagName);

function* walk(node) {
  for (const child of children(node)) {
    yield child;
    yield* walk(child);
  }
}

const findAll = (root, test) => [...walk(root)].filter((n) => isElement(n) && test(n));
const find = (root, test) => {
  for (const n of walk(root)) if (isElement(n) && test(n)) return n;
  return null;
};

/** Matches simple selectors: tag, #id, .class, [attr] and [attr="value"], combined, comma separated. */
export function matches(node, selector) {
  if (!isElement(node)) return false;
  return selector.split(',').some((part) => {
    const s = part.trim();
    if (/[\s>+~:]/.test(s.replace(/\[[^\]]*\]/g, ''))) throw new Error(`bulunabilirlik: the selector "${s}" is not supported. Use one element: tag, #id, .class or [attribute]`);
    const tag = /^[a-z][a-z0-9-]*/i.exec(s)?.[0];
    if (tag && node.tagName !== tag.toLowerCase()) return false;
    for (const [, id] of s.matchAll(/#([\w-]+)/g)) if (attr(node, 'id') !== id) return false;
    for (const [, cls] of s.matchAll(/\.([\w-]+)/g)) if (!(attr(node, 'class') ?? '').split(/\s+/).includes(cls)) return false;
    for (const [, name, value] of s.matchAll(/\[([\w-]+)(?:=["']?([^"'\]]*)["']?)?\]/g)) {
      const v = attr(node, name);
      if (v === undefined || (value !== undefined && v !== value)) return false;
    }
    return Boolean(tag || /[#.[]/.test(s));
  });
}

/** True when the element is not shown before any script runs. */
function hiddenWithoutScript(node) {
  if (attr(node, 'hidden') !== undefined) return true;
  const style = (attr(node, 'style') ?? '').replace(/\s+/g, '').toLowerCase();
  return /display:none|visibility:hidden/.test(style);
}

function skipped(node, extraSkip) {
  if (!isElement(node)) return node.nodeName === '#comment';
  if (SKIP_TAGS.has(node.tagName)) return true;
  if (hiddenWithoutScript(node)) return true;
  if (attr(node, 'aria-hidden') === 'true' || attr(node, 'data-nosnippet') !== undefined) return true;
  return extraSkip.some((s) => matches(node, s));
}

const squash = (s) => s.replace(/\s+/g, ' ').trim();

function textOf(node, extraSkip = []) {
  if (node.nodeName === '#text') return node.value;
  if (skipped(node, extraSkip)) return '';
  if (node.tagName === 'br') return ' ';
  if (node.tagName === 'img') return ` ${attr(node, 'alt') ?? ''} `;
  const inner = children(node).map((c) => textOf(c, extraSkip)).join('');
  return BLOCK.has(node.tagName) ? ` ${inner} ` : inner;
}

const countWords = (text) => text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

/** A build path as an address path: "%", "?" and "#" are escaped first, the URL parser does the rest. */
const encodePath = (path) => path.replace(/%/g, '%25').replace(/\?/g, '%3F').replace(/#/g, '%23');
const root = ({ site, base }) => `${site}${base}/`;

/** The address a static host serves for a built file: X.html as X, folder/index.html as folder/. */
export function addressOf(file, config) {
  const rel = file.split('\\').join('/');
  const path = rel === 'index.html' ? '' : rel.endsWith('/index.html') ? rel.slice(0, -'index.html'.length) : rel.replace(/\.html$/, '');
  return new URL(encodePath(path), root(config)).href;
}

/** The Markdown twin of a built file (llms.txt convention): X.html gives X.md, index.html gives index.html.md. */
export const twinFile = (file) => (file === 'index.html' || file.endsWith('/index.html') ? `${file}.md` : file.replace(/\.html$/, '.md'));

/** Where the Markdown twin of an address lives in the build. */
export function twinPath(url, config) {
  let path = url.slice(root(config).length);
  try {
    path = decodeURIComponent(path);
  } catch {
    // A lone "%" stays as it is.
  }
  return path === '' || path.endsWith('/') ? `${path}index.html.md` : `${path}.md`;
}

/** The public address of the Markdown twin of a built file. */
export const twinUrl = (file, config) => new URL(encodePath(twinFile(file)), root(config)).href;

function absolute(href, pageUrl) {
  try {
    return new URL(href, pageUrl).href;
  } catch {
    return href;
  }
}

// ---------- Markdown ----------

function inline(node, ctx) {
  if (node.nodeName === '#text') return node.value;
  if (!isElement(node) || skipped(node, ctx.skip)) return '';
  const inner = () => children(node).map((c) => inline(c, ctx)).join('');
  switch (node.tagName) {
    case 'br':
      return ' ';
    case 'img': {
      const alt = squash(attr(node, 'alt') ?? '');
      const src = attr(node, 'src');
      return alt && src ? `![${alt}](${absolute(src, ctx.url)})` : '';
    }
    case 'a': {
      const text = squash(inner());
      const href = attr(node, 'href');
      if (!text) return '';
      if (!href || href.startsWith('#') || /^javascript:/i.test(href)) return text;
      const target = absolute(href, ctx.url);
      return `[${text}](${/[()\s<>]/.test(target) ? `<${target}>` : target})`;
    }
    case 'strong':
    case 'b': {
      const t = squash(inner());
      return t ? ` **${t}** ` : '';
    }
    case 'em':
    case 'i': {
      const t = squash(inner());
      return t ? ` *${t}* ` : '';
    }
    case 'code': {
      const t = squash(inner());
      return t ? `\`${t}\`` : '';
    }
    default:
      return BLOCK.has(node.tagName) ? ` ${blocks(node, ctx).join(' ')} ` : inner();
  }
}

/** Inline text with the spaces around emphasis tidied: "Die **Plattform** ist" not "Die  **Plattform** ist". */
const tidy = (s) => squash(s).replace(/\s+([.,:!?)])/g, '$1').replace(/\(\s+/g, '(');

function blocks(node, ctx) {
  const out = [];
  let buffer = '';
  const flush = () => {
    const t = tidy(buffer);
    if (t) out.push(t);
    buffer = '';
  };
  for (const child of children(node)) {
    if (child.nodeName === '#text') {
      buffer += child.value;
      continue;
    }
    if (!isElement(child) || skipped(child, ctx.skip)) continue;
    if (BLOCK.has(child.tagName)) {
      flush();
      out.push(...block(child, ctx));
    } else buffer += inline(child, ctx);
  }
  flush();
  return out;
}

const inlineOf = (node, ctx) => tidy(children(node).map((c) => inline(c, ctx)).join(''));

function list(node, ctx, ordered) {
  const lines = [];
  let n = 0;
  for (const li of children(node).filter((c) => c.tagName === 'li' && !skipped(c, ctx.skip))) {
    n += 1;
    const marker = ordered ? `${n}. ` : '- ';
    const pad = ' '.repeat(marker.length);
    const parts = blocks(li, ctx);
    if (!parts.length) continue;
    const [first, ...rest] = parts;
    lines.push(`${marker}${first.split('\n').join(`\n${pad}`)}`);
    for (const r of rest) lines.push(`${pad}${r.split('\n').join(`\n${pad}`)}`);
  }
  return lines.length ? [lines.join('\n')] : [];
}

function table(node, ctx) {
  const rows = findAll(node, (n) => n.tagName === 'tr').filter((tr) => !skipped(tr, ctx.skip));
  const cells = rows.map((tr) => children(tr).filter((c) => c.tagName === 'td' || c.tagName === 'th').map((c) => tidy(blocks(c, ctx).join(' ')).replace(/\|/g, '\\|')));
  const width = Math.max(0, ...cells.map((r) => r.length));
  if (!width) return [];
  const row = (r) => `| ${Array.from({ length: width }, (_, i) => r[i] ?? '').join(' | ')} |`;
  const caption = find(node, (n) => n.tagName === 'caption');
  const out = [row(cells[0]), `| ${Array(width).fill('---').join(' | ')} |`, ...cells.slice(1).map(row)].join('\n');
  return caption ? [inlineOf(caption, ctx), out].filter(Boolean) : [out];
}

function definitionList(node, ctx) {
  const lines = [];
  let term = '';
  for (const child of children(node).filter(isElement)) {
    if (skipped(child, ctx.skip)) continue;
    if (child.tagName === 'dt') term = inlineOf(child, ctx);
    if (child.tagName === 'dd') lines.push(term ? `**${term}**: ${tidy(blocks(child, ctx).join(' '))}` : tidy(blocks(child, ctx).join(' ')));
    if (child.tagName === 'div') lines.push(...definitionList(child, ctx));
  }
  return lines.length ? [lines.join('\n')] : [];
}

function block(node, ctx) {
  const tag = node.tagName;
  if (/^h[1-6]$/.test(tag)) {
    const t = inlineOf(node, ctx);
    return t ? [`${'#'.repeat(Number(tag[1]))} ${t}`] : [];
  }
  switch (tag) {
    case 'p':
    case 'summary':
    case 'figcaption':
    case 'caption':
    case 'legend':
    case 'dt': {
      const t = inlineOf(node, ctx);
      return t ? [t] : [];
    }
    case 'ul':
      return list(node, ctx, false);
    case 'ol':
      return list(node, ctx, true);
    case 'table':
      return table(node, ctx);
    case 'dl':
      return definitionList(node, ctx);
    case 'pre': {
      const t = children(node).map((c) => textOf(c, ctx.skip)).join('').replace(/^\n+|\s+$/g, '');
      const fence = '`'.repeat(Math.max(3, ...[...t.matchAll(/`+/g)].map((m) => m[0].length + 1)));
      return t ? [`${fence}\n${t}\n${fence}`] : [];
    }
    case 'blockquote':
      return blocks(node, ctx).map((b) => b.split('\n').map((l) => `> ${l}`).join('\n'));
    case 'hr':
      return [];
    default:
      return blocks(node, ctx);
  }
}

function mainOf(doc) {
  return find(doc, (n) => n.tagName === 'main') ?? find(doc, (n) => attr(n, 'role') === 'main');
}

/** The main content of a page as Markdown. */
export function toMarkdown(htmlOrDoc, url, { skip = [] } = {}) {
  const doc = typeof htmlOrDoc === 'string' ? parse(htmlOrDoc) : htmlOrDoc;
  const main = mainOf(doc);
  if (!main) return '';
  return blocks(main, { url, skip }).join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
}

// ---------- Page data ----------

function ancestors(node) {
  const out = [];
  for (let p = node.parentNode; p; p = p.parentNode) out.push(p);
  return out;
}

/** Reads one built page. `file` is its path inside the build, with "/" separators. */
export function readPage(html, file, input) {
  const config = input.siteRoot ? input : normalizeConfig(input);
  const doc = parse(html, { sourceCodeLocationInfo: true });
  const head = find(doc, (n) => n.tagName === 'head') ?? doc;
  const metas = findAll(head, (n) => n.tagName === 'meta');
  const links = findAll(head, (n) => n.tagName === 'link');
  // Meta names compare without case, as HTML says. Every robots tag counts.
  const named = (key) => metas.filter((m) => (attr(m, 'name') ?? '').toLowerCase() === key.toLowerCase() || attr(m, 'property') === key);
  const meta = (key) => {
    const tag = named(key)[0];
    return tag ? attr(tag, 'content') : undefined;
  };
  const rels = (n) => (attr(n, 'rel') ?? '').toLowerCase().split(/\s+/);
  const url = addressOf(file, config);
  const robots = named('robots').map((m) => attr(m, 'content') ?? '').join(', ').toLowerCase();
  const botMetas = metas.filter((m) => BOT_NAMES.has((attr(m, 'name') ?? '').toLowerCase())).map((m) => ({ name: attr(m, 'name'), content: attr(m, 'content') ?? '' }));
  // Every robots-style tag (robots and each named crawler): directives such as noarchive or ai-training.
  const directives = metas.filter((m) => { const n = (attr(m, 'name') ?? '').toLowerCase(); return n === 'robots' || BOT_NAMES.has(n); }).map((m) => ({ name: attr(m, 'name'), content: (attr(m, 'content') ?? '').toLowerCase() }));
  const canonicals = links.filter((l) => rels(l).includes('canonical')).map((l) => attr(l, 'href') ?? '');
  const alternates = links.filter((l) => rels(l).includes('alternate') && attr(l, 'hreflang')).map((l) => ({ hreflang: attr(l, 'hreflang'), href: attr(l, 'href') ?? '' }));
  const htmlEl = find(doc, (n) => n.tagName === 'html');
  const jsonld = findAll(doc, (n) => n.tagName === 'script' && (attr(n, 'type') ?? '').toLowerCase() === 'application/ld+json').map((n) => {
    const raw = children(n).map((c) => c.value ?? '').join('');
    try {
      return { raw, data: JSON.parse(raw) };
    } catch (error) {
      return { raw, error: error.message };
    }
  });
  let lastmod = config.sitemap.lastmodMeta.map(meta).find(Boolean);
  if (!lastmod) {
    const nodes = jsonld.flatMap((j) => (j.data ? [j.data, ...(Array.isArray(j.data['@graph']) ? j.data['@graph'] : [])] : []));
    lastmod = nodes.find((n) => typeof n?.dateModified === 'string')?.dateModified;
  }
  const main = mainOf(doc);
  const skip = config.markdown.skip;
  const mainHidden = Boolean(main && [main, ...ancestors(main)].some((n) => isElement(n) && hiddenWithoutScript(n)));
  const mainWords = main && !mainHidden ? countWords(textOf(main, skip)) : 0;
  const h1 = find(main ?? doc, (n) => n.tagName === 'h1');
  const docTitle = find(head, (n) => n.tagName === 'title');
  const titles = { 'og:title': meta('og:title'), h1: h1 && squash(textOf(h1)), title: docTitle && squash(textOf(docTitle)) };
  const title = config.titleFrom.map((k) => titles[k]).find(Boolean) ?? url;
  let consent = null;
  if (config.consent?.selector) {
    const el = find(find(doc, (n) => n.tagName === 'body') ?? doc, (n) => matches(n, config.consent.selector));
    if (el) {
      const labelledby = attr(el, 'aria-labelledby');
      const named = Boolean(attr(el, 'aria-label')) || Boolean(labelledby && find(doc, (n) => attr(n, 'id') === labelledby));
      const afterMain = Boolean(main && el.sourceCodeLocation && main.sourceCodeLocation && el.sourceCodeLocation.startOffset >= main.sourceCodeLocation.endOffset);
      consent = { found: true, named, afterMain };
    }
  }
  // A full document: a doctype and a closing </html>, comments around them allowed.
  const trimmed = html.trim().replace(/^(<!--[\s\S]*?-->\s*)+/, '').replace(/(\s*<!--[\s\S]*?-->)+$/, '');
  const complete = /^<!doctype html>/i.test(trimmed) && /<\/html>$/i.test(trimmed);
  const redirect = metas.some((m) => (attr(m, 'http-equiv') ?? '').toLowerCase() === 'refresh');
  const noindex = /\b(noindex|none)\b/.test(robots);
  const image = meta('og:image');
  return {
    file,
    url,
    doc,
    complete,
    redirect,
    robots,
    botMetas,
    directives,
    aiTraining: directives.some((d) => d.name.toLowerCase() === 'bingbot' && /\bai-training\s*:\s*allow\b/.test(d.content)),
    aiGrounding: directives.some((d) => d.name.toLowerCase() === 'bingbot' && /\bai-grounding\s*:\s*allow\b/.test(d.content)),
    noindex,
    canonicals,
    alternates,
    lang: attr(htmlEl ?? {}, 'lang') ?? '',
    title,
    description: squash(meta('description') ?? ''),
    lastmod,
    image: image ? absolute(image, url) : undefined,
    tdmMeta: meta('tdm-reservation'),
    markdownLink: links.some((l) => rels(l).includes('alternate') && (attr(l, 'type') ?? '').toLowerCase() === 'text/markdown'),
    headEnd: head.sourceCodeLocation?.endTag?.startOffset,
    jsonld,
    hasMain: Boolean(main),
    mainHidden,
    mainWords,
    consent,
    consentAfterMain: consent ? consent.afterMain : true,
    listable: complete && !redirect && !noindex && canonicals.length === 1 && canonicals[0] === url,
  };
}

/** The Markdown twin of a page: YAML front matter, then the main content. */
export function twinMarkdown(page, config) {
  const skip = config.markdown?.skip ?? [];
  const front = [['title', page.title], ['url', page.url], ['language', page.lang], ['lastmod', page.lastmod]].filter(([, v]) => v).map(([k, v]) => `${k}: ${JSON.stringify(String(v))}`);
  return `---\n${front.join('\n')}\n---\n\n${toMarkdown(page.doc, page.url, { skip })}\n`;
}

/** Every human-readable text of a page, hidden parts and meta texts included (for wording checks). */
export function allText(doc) {
  const parts = [];
  for (const n of walk(doc)) {
    if (n.nodeName === '#text' && !['script', 'style'].includes(n.parentNode?.tagName)) parts.push(n.value);
    if (isElement(n) && n.tagName === 'meta' && /^(description|og:description|twitter:description|keywords|rights|copyright|dc\.rights|dcterms\.rights|dc\.description|dcterms\.license)$/i.test(attr(n, 'name') ?? attr(n, 'property') ?? '')) parts.push(`. ${attr(n, 'content') ?? ''} .`);
    if (isElement(n) && ['p', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'td', 'th', 'dd', 'dt', 'div', 'section', 'footer'].includes(n.tagName)) parts.push(' . ');
  }
  return parts.join(' ').replace(/\s+/g, ' ');
}
