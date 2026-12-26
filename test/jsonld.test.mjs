import test from 'node:test';
import assert from 'node:assert/strict';
import { organization, website, softwareApplication, product, offer, breadcrumbList, faqPage, techArticle, howTo, graph, jsonLdScript, jsonLdJson } from '../src/jsonld.mjs';
import { validateJsonLd } from '../src/validate-jsonld.mjs';

const ORG = { id: 'https://example.org/#organization', name: 'Example', url: 'https://example.org/', github: 'https://github.com/example', logo: 'https://example.org/logo.png' };

test('organization always links to its GitHub organisation with sameAs', () => {
  const o = organization({ ...ORG, sameAs: ['https://www.wikidata.org/wiki/Q1'] });
  assert.equal(o['@type'], 'Organization');
  assert.equal(o['@id'], ORG.id);
  assert.deepEqual(o.sameAs, ['https://github.com/example', 'https://www.wikidata.org/wiki/Q1']);
  assert.deepEqual(o.logo, { '@type': 'ImageObject', url: ORG.logo });
  assert.deepEqual(organization({ ...ORG, logo: { url: ORG.logo, width: 512, height: 512 } }).logo, { '@type': 'ImageObject', url: ORG.logo, width: 512, height: 512 });
  assert.throws(() => organization({ ...ORG, github: undefined }), /GitHub/);
  assert.throws(() => organization({ ...ORG, github: 'https://gitlab.com/example' }), /GitHub/);
});

test('website names its publisher by reference', () => {
  const w = website({ id: 'https://example.org/#website', url: 'https://example.org/', name: 'Example', inLanguage: ['de-DE', 'en-GB'], publisher: ORG.id });
  assert.deepEqual(w.publisher, { '@id': ORG.id });
  assert.deepEqual(w.inLanguage, ['de-DE', 'en-GB']);
});

test('offer needs a real price and currency', () => {
  assert.deepEqual(offer({ price: 400, priceCurrency: 'USD', url: 'https://example.org/preise' }), { '@type': 'Offer', price: '400', priceCurrency: 'USD', url: 'https://example.org/preise', availability: 'https://schema.org/InStock' });
  assert.equal(offer({ price: 0, priceCurrency: 'USD' }).price, '0', 'a free plan has the price 0');
  assert.throws(() => offer({ priceCurrency: 'USD' }), /price/);
  assert.throws(() => offer({ price: 'on request', priceCurrency: 'USD' }), /price/);
  assert.throws(() => offer({ price: 400, priceCurrency: 'dollars' }), /currency/);
});

test('softwareApplication and product carry offers only when a real price exists', () => {
  const app = softwareApplication({ name: 'Example SDK', url: 'https://example.org/sdk', applicationCategory: 'DeveloperApplication', operatingSystem: 'Linux', publisher: ORG.id, license: 'https://opensource.org/license/mit' });
  assert.equal(app['@type'], 'SoftwareApplication');
  assert.equal('offers' in app, false);
  const priced = softwareApplication({ name: 'Example Cloud', applicationCategory: 'BusinessApplication', operatingSystem: 'Web', offers: [{ price: 400, priceCurrency: 'USD' }] });
  assert.equal(priced.offers[0].price, '400');
  const p = product({ name: 'Example', description: 'A product.', brand: ORG.id });
  assert.equal('offers' in p, false);
  assert.deepEqual(p.brand, { '@id': ORG.id });
  assert.equal(product({ name: 'Example', offers: [] }).offers, undefined, 'an empty list adds nothing');
});

test('breadcrumbList numbers the items from 1', () => {
  const b = breadcrumbList([
    { name: 'Start', url: 'https://example.org/de' },
    { name: 'Produkte', url: 'https://example.org/de/produkte' },
  ]);
  assert.deepEqual(b.itemListElement.map((i) => [i.position, i.name, i.item]), [
    [1, 'Start', 'https://example.org/de'],
    [2, 'Produkte', 'https://example.org/de/produkte'],
  ]);
  assert.throws(() => breadcrumbList([{ name: 'Start', url: '/de' }]), /absolute/);
});

test('faqPage, techArticle and howTo have the shapes search engines read', () => {
  const f = faqPage([{ question: 'Was ist das?', answer: 'Ein Beispiel.' }]);
  assert.deepEqual(f.mainEntity[0], { '@type': 'Question', name: 'Was ist das?', acceptedAnswer: { '@type': 'Answer', text: 'Ein Beispiel.' } });
  const a = techArticle({ headline: 'Architektur', url: 'https://example.org/de/architektur', inLanguage: 'de-DE', dateModified: '2026-12-20', author: ORG.id, publisher: ORG.id });
  assert.equal(a['@type'], 'TechArticle');
  assert.deepEqual(a.author, { '@id': ORG.id });
  const h = howTo({ name: 'Erste Schritte', steps: [{ name: 'Installieren', text: 'npm ci ausführen.' }, { text: 'Starten.' }] });
  assert.deepEqual(h.step.map((s) => s.position), [1, 2]);
  assert.equal(h.step[0]['@type'], 'HowToStep');
  assert.throws(() => howTo({ name: 'Leer', steps: [] }), /step/);
});

test('graph and jsonLdScript make one safe script block', () => {
  const g = graph(organization(ORG), faqPage([{ question: 'a</script><b>', answer: 'c' }]));
  assert.equal(g['@context'], 'https://schema.org');
  assert.equal(g['@graph'].length, 2);
  const html = jsonLdScript(g);
  assert.match(html, /^<script type="application\/ld\+json">/);
  assert.doesNotMatch(html.slice(1, -9), /<\//, 'no closing tag can end the block early');
  assert.deepEqual(JSON.parse(html.replace(/^<script[^>]*>|<\/script>$/g, '')), g);
  assert.equal(jsonLdJson(g), html.replace(/^<script[^>]*>|<\/script>$/g, ''), 'jsonLdJson is the text inside the tag');
});

test('every helper output passes the validator', () => {
  const g = graph(
    organization(ORG),
    website({ id: 'https://example.org/#website', url: 'https://example.org/', name: 'Example', publisher: ORG.id }),
    softwareApplication({ name: 'SDK', applicationCategory: 'DeveloperApplication', operatingSystem: 'Linux', offers: [{ price: 0, priceCurrency: 'USD' }] }),
    product({ name: 'Cloud', offers: [{ price: 750, priceCurrency: 'USD' }] }),
    breadcrumbList([{ name: 'Start', url: 'https://example.org/' }]),
    faqPage([{ question: 'Q?', answer: 'A.' }]),
    techArticle({ headline: 'H', url: 'https://example.org/a' }),
    howTo({ name: 'H', steps: [{ text: 'Do it.' }] }),
  );
  assert.deepEqual(validateJsonLd(g), []);
});

test('the validator names what is wrong', () => {
  const errors = (d) => validateJsonLd(d).join('\n');
  assert.match(errors({ '@type': 'Organization', name: 'X' }), /@context/);
  assert.match(errors({ '@context': 'https://schema.org', name: 'X' }), /@type/);
  assert.match(errors({ '@context': 'https://schema.org', '@type': 'Organization', url: 'https://x.org' }), /Organization.*name/);
  assert.match(errors({ '@context': 'https://schema.org', '@type': 'Product', name: 'P', offers: { '@type': 'Offer', priceCurrency: 'USD' } }), /Offer.*price/);
  assert.match(errors({ '@context': 'https://schema.org', '@type': 'Product', name: 'P', offers: { '@type': 'Offer', price: 'ask us', priceCurrency: 'USD' } }), /Offer.*price/);
  assert.match(errors({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: [{ '@type': 'Question', name: 'Q' }] }), /acceptedAnswer/);
  assert.match(errors({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 2, name: 'A', item: 'https://x.org/' }] }), /position/);
  assert.match(errors({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'A', item: '/a' }] }), /absolute/);
  assert.match(errors({ '@context': 'https://schema.org', '@type': 'HowTo', name: 'H', step: [] }), /step/);
  assert.match(errors({ '@context': 'https://schema.org', '@type': 'TechArticle' }), /headline/);
  assert.match(errors({ '@context': 'https://schema.org', '@type': 'Organization', name: 'X', sameAs: ['github.com/x'] }), /sameAs/);
  assert.match(errors({ '@context': 'https://schema.org', '@type': 'WebPage', name: 'X', dateModified: '20.12.2026' }), /dateModified/);
  assert.match(errors({ '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: 'X' }), /applicationCategory/);
});
