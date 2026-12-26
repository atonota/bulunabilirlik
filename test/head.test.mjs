import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalLink, alternateLinks, headLinks } from '../src/head.mjs';

test('canonicalLink needs an absolute address', () => {
  assert.equal(canonicalLink('https://example.org/de'), '<link rel="canonical" href="https://example.org/de">');
  assert.throws(() => canonicalLink('/de'), /absolute/);
});

test('alternateLinks lists every language once, itself included, and x-default last', () => {
  const html = alternateLinks({
    alternates: [
      { hreflang: 'de-DE', href: 'https://example.org/de' },
      { hreflang: 'en-GB', href: 'https://example.org/en' },
    ],
    xDefault: 'https://example.org/de',
  });
  assert.equal(html, ['<link rel="alternate" hreflang="de-DE" href="https://example.org/de">', '<link rel="alternate" hreflang="en-GB" href="https://example.org/en">', '<link rel="alternate" hreflang="x-default" href="https://example.org/de">'].join('\n'));
  assert.throws(() => alternateLinks({ alternates: [{ hreflang: 'de-DE', href: 'https://a.org/1' }, { hreflang: 'de-DE', href: 'https://a.org/2' }] }), /twice/);
  assert.throws(() => alternateLinks({ alternates: [{ hreflang: 'deutsch', href: 'https://a.org/1' }] }), /hreflang/);
});

test('headLinks writes the canonical and the language links and escapes addresses', () => {
  const html = headLinks({ url: 'https://example.org/de?a=1&b="2"', alternates: [{ hreflang: 'de-DE', href: 'https://example.org/de?a=1&b="2"' }] });
  assert.match(html, /^<link rel="canonical" href="https:\/\/example\.org\/de\?a=1&amp;b=&quot;2&quot;">\n<link rel="alternate" hreflang="de-DE"/);
});
