// JSON-LD helpers (schema.org). Each helper returns a plain object; graph() joins them and
// jsonLdScript() writes the script tag. Helpers refuse values that would make invalid data, for
// example an offer without a real price: no offer is better than an invented one.

const isAbsolute = (url) => typeof url === 'string' && /^https?:\/\/[^\s/]+/.test(url);
const ref = (value) => (typeof value === 'string' ? { '@id': value } : value);
const clean = (object) => Object.fromEntries(Object.entries(object).filter(([, v]) => v !== undefined && v !== null && !(Array.isArray(v) && v.length === 0)));

function requireAbsolute(url, what) {
  if (url !== undefined && !isAbsolute(url)) throw new Error(`${what} must be an absolute https address, not ${JSON.stringify(url)}`);
  return url;
}

/** A real price: a number, or a string of digits with an optional decimal point. */
export const isPrice = (value) => (typeof value === 'number' && Number.isFinite(value) && value >= 0) || (typeof value === 'string' && /^\d+(\.\d+)?$/.test(value));

/** Offer: price and ISO 4217 currency are required. */
export function offer({ price, priceCurrency, url, availability = 'https://schema.org/InStock', name, description, priceSpecification, category, ...rest }) {
  if (!isPrice(price)) throw new Error(`offer: price must be a real number, not ${JSON.stringify(price)}`);
  if (!/^[A-Z]{3}$/.test(priceCurrency ?? '')) throw new Error(`offer: currency must be an ISO 4217 code like USD, not ${JSON.stringify(priceCurrency)}`);
  requireAbsolute(url, 'offer url');
  return clean({ '@type': 'Offer', name, description, price: String(price), priceCurrency, url, availability, priceSpecification, category, ...rest });
}

const offers = (list) => (list?.length ? list.map((o) => (o['@type'] === 'Offer' ? o : offer(o))) : undefined);

/** A logo address, or an ImageObject with url (and width and height). */
function logoOf(logo) {
  if (!logo) return undefined;
  if (typeof logo === 'string') return { '@type': 'ImageObject', url: requireAbsolute(logo, 'organization logo') };
  requireAbsolute(logo.url, 'organization logo');
  return { '@type': 'ImageObject', ...logo };
}

/** Organization. sameAs always starts with the GitHub organisation: the public source of the code. */
export function organization({ id, name, url, github, logo, sameAs = [], ...rest }) {
  if (!name) throw new Error('organization: name is required');
  if (!/^https:\/\/github\.com\/[^/]+\/?$/.test(github ?? '')) throw new Error(`organization: github must be the GitHub organisation address (https://github.com/<name>), not ${JSON.stringify(github)}`);
  requireAbsolute(url, 'organization url');
  for (const s of sameAs) requireAbsolute(s, 'organization sameAs');
  return clean({
    '@type': 'Organization',
    '@id': id,
    name,
    url,
    logo: logoOf(logo),
    sameAs: [github, ...sameAs.filter((s) => s !== github)],
    ...rest,
  });
}

export function website({ id, url, name, inLanguage, publisher, ...rest }) {
  requireAbsolute(url, 'website url');
  return clean({ '@type': 'WebSite', '@id': id, url, name, inLanguage, publisher: publisher && ref(publisher), ...rest });
}

export function webPage({ type = 'WebPage', id, url, name, description, inLanguage, isPartOf, dateModified, datePublished, breadcrumb, ...rest }) {
  requireAbsolute(url, 'web page url');
  return clean({ '@type': type, '@id': id, url, name, description, inLanguage, isPartOf: isPartOf && ref(isPartOf), datePublished, dateModified, breadcrumb: breadcrumb && ref(breadcrumb), ...rest });
}

/** SoftwareApplication. offers only when the plan has a real price. */
export function softwareApplication({ type = 'SoftwareApplication', id, name, description, url, applicationCategory, operatingSystem, offers: list, publisher, license, ...rest }) {
  if (!name || !applicationCategory) throw new Error('softwareApplication: name and applicationCategory are required');
  requireAbsolute(url, 'software url');
  return clean({ '@type': type, '@id': id, name, description, url, applicationCategory, operatingSystem, license, publisher: publisher && ref(publisher), offers: offers(list), ...rest });
}

/** Product. offers only when a real price exists. */
export function product({ id, name, description, url, brand, image, offers: list, ...rest }) {
  if (!name) throw new Error('product: name is required');
  requireAbsolute(url, 'product url');
  return clean({ '@type': 'Product', '@id': id, name, description, url, image, brand: brand && ref(brand), offers: offers(list), ...rest });
}

export function breadcrumbList(items, { id } = {}) {
  return clean({
    '@type': 'BreadcrumbList',
    '@id': id,
    itemListElement: items.map((item, i) => ({ '@type': 'ListItem', position: i + 1, name: item.name, item: requireAbsolute(item.url, 'breadcrumb item') })),
  });
}

export function faqPage(items, { id, url } = {}) {
  return clean({
    '@type': 'FAQPage',
    '@id': id,
    url,
    mainEntity: items.map(({ question, answer }) => {
      if (!question || !answer) throw new Error('faqPage: every item needs a question and an answer');
      return { '@type': 'Question', name: question, acceptedAnswer: { '@type': 'Answer', text: answer } };
    }),
  });
}

export function techArticle({ id, headline, description, url, inLanguage, datePublished, dateModified, author, publisher, image, ...rest }) {
  if (!headline) throw new Error('techArticle: headline is required');
  requireAbsolute(url, 'article url');
  return clean({ '@type': 'TechArticle', '@id': id, headline, description, url, inLanguage, datePublished, dateModified, image, author: author && ref(author), publisher: publisher && ref(publisher), ...rest });
}

export function howTo({ id, name, description, url, inLanguage, totalTime, steps, ...rest }) {
  if (!name) throw new Error('howTo: name is required');
  if (!steps?.length) throw new Error('howTo: at least one step is required');
  return clean({
    '@type': 'HowTo',
    '@id': id,
    name,
    description,
    url,
    inLanguage,
    totalTime,
    step: steps.map((s, i) => clean({ '@type': 'HowToStep', position: i + 1, name: s.name, text: s.text, url: requireAbsolute(s.url, 'step url') })),
    ...rest,
  });
}

/** Joins nodes into one schema.org graph. */
export const graph = (...nodes) => ({ '@context': 'https://schema.org', '@graph': nodes.flat().filter(Boolean) });

/** The JSON text for a script block. "<" is escaped, so no text inside the data can close the tag early. */
export const jsonLdJson = (data) => JSON.stringify(data).replace(/</g, '\\u003c');

/** The whole script tag. */
export const jsonLdScript = (data) => `<script type="application/ld+json">${jsonLdJson(data)}</script>`;
