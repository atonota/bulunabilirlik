// Head tags for canonical and language links. Sites render the returned HTML in their layout
// (Astro: <Fragment set:html={headLinks(...)} />), so every site writes these tags the same way.

const escape = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const isAbsolute = (url) => /^https?:\/\/[^\s/]+/.test(url ?? '');
const HREFLANG = /^(x-default|[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|\d{3}))?)$/i;

export const isHreflang = (code) => HREFLANG.test(code);

export function canonicalLink(url) {
  if (!isAbsolute(url)) throw new Error(`canonical must be an absolute address, not ${JSON.stringify(url)}`);
  return `<link rel="canonical" href="${escape(url)}">`;
}

/** Language links: every version once, the page itself included, then x-default. */
export function alternateLinks({ alternates = [], xDefault }) {
  const seen = new Set();
  const lines = [];
  for (const { hreflang, href } of alternates) {
    if (!isHreflang(hreflang) || hreflang === 'x-default') throw new Error(`hreflang must be a language code like de-DE, not ${JSON.stringify(hreflang)}`);
    if (seen.has(hreflang)) throw new Error(`hreflang ${hreflang} is listed twice`);
    if (!isAbsolute(href)) throw new Error(`hreflang ${hreflang} needs an absolute address`);
    seen.add(hreflang);
    lines.push(`<link rel="alternate" hreflang="${hreflang}" href="${escape(href)}">`);
  }
  if (xDefault) {
    if (!isAbsolute(xDefault)) throw new Error('x-default needs an absolute address');
    lines.push(`<link rel="alternate" hreflang="x-default" href="${escape(xDefault)}">`);
  }
  return lines.join('\n');
}

export function headLinks({ url, alternates = [], xDefault }) {
  return [canonicalLink(url), alternateLinks({ alternates, xDefault })].filter(Boolean).join('\n');
}
