// A strict, offline JSON-LD check for the schema.org types these sites use. It returns a list of
// plain messages; an empty list means the data is valid. Rules follow the required properties of
// schema.org and of the search engines' structured data guides.
import { isPrice } from './jsonld.mjs';

const isAbsolute = (url) => typeof url === 'string' && /^https?:\/\/[^\s/]+/.test(url);
const DATE = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
const list = (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const types = (node) => list(node['@type']).map((t) => String(t).replace(/^https?:\/\/schema\.org\//, ''));
const isRef = (node) => node && typeof node === 'object' && Object.keys(node).length === 1 && typeof node['@id'] === 'string';

const REQUIRED = {
  Organization: ['name'],
  WebSite: ['url'],
  SoftwareApplication: ['name', 'applicationCategory'],
  WebApplication: ['name', 'applicationCategory'],
  MobileApplication: ['name', 'applicationCategory'],
  Product: ['name'],
  BreadcrumbList: ['itemListElement'],
  FAQPage: ['mainEntity'],
  TechArticle: ['headline'],
  Article: ['headline'],
  BlogPosting: ['headline'],
  NewsArticle: ['headline'],
  HowTo: ['name', 'step'],
  Offer: [],
  Question: ['name', 'acceptedAnswer'],
  Answer: ['text'],
  ListItem: ['position'],
  HowToStep: ['text'],
  ImageObject: [],
};

function checkNode(node, path, errors) {
  if (isRef(node)) return;
  const t = types(node);
  if (!t.length) {
    errors.push(`${path}: node has no @type`);
    return;
  }
  for (const type of t) {
    for (const prop of REQUIRED[type] ?? []) {
      const v = node[prop];
      if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) errors.push(`${path}: ${type} needs ${prop}${prop === 'step' ? ' (at least one step)' : ''}`);
    }
  }
  if (t.includes('Offer')) {
    // The price may sit in the offer or in its priceSpecification.
    const spec = list(node.priceSpecification)[0] ?? {};
    if (node.price === undefined && spec.price === undefined) errors.push(`${path}: Offer needs price`);
    if (node.priceCurrency === undefined && spec.priceCurrency === undefined) errors.push(`${path}: Offer needs priceCurrency`);
    if (node.price !== undefined && !isPrice(typeof node.price === 'number' ? node.price : String(node.price))) errors.push(`${path}: Offer price must be a real number, not ${JSON.stringify(node.price)}`);
    if (node.priceCurrency !== undefined && !/^[A-Z]{3}$/.test(node.priceCurrency)) errors.push(`${path}: Offer priceCurrency must be an ISO 4217 code`);
  }
  if (t.includes('BreadcrumbList')) {
    list(node.itemListElement).forEach((item, i) => {
      if (item.position !== i + 1) errors.push(`${path}.itemListElement[${i}]: position must be ${i + 1}, not ${JSON.stringify(item.position)}`);
      const target = typeof item.item === 'object' ? item.item?.['@id'] : item.item;
      if (i < list(node.itemListElement).length - 1 || target !== undefined) {
        if (!isAbsolute(target)) errors.push(`${path}.itemListElement[${i}]: item must be an absolute address`);
      }
      if (!item.name && !item.item?.name) errors.push(`${path}.itemListElement[${i}]: ListItem needs name`);
    });
  }
  if (t.includes('HowTo')) {
    list(node.step).forEach((s, i) => {
      if (typeof s === 'object' && !s.text && !s.itemListElement && !s.name) errors.push(`${path}.step[${i}]: HowToStep needs text`);
    });
  }
  for (const prop of ['url', 'sameAs', 'logo', 'image']) {
    for (const v of list(node[prop])) {
      if (typeof v === 'string' && !isAbsolute(v)) errors.push(`${path}: ${prop} must be an absolute address, not ${JSON.stringify(v)}`);
    }
  }
  for (const prop of ['dateModified', 'datePublished', 'dateCreated', 'uploadDate']) {
    if (node[prop] !== undefined && !DATE.test(String(node[prop]))) errors.push(`${path}: ${prop} must be an ISO 8601 date, not ${JSON.stringify(node[prop])}`);
  }
  for (const [key, value] of Object.entries(node)) {
    if (key.startsWith('@')) continue;
    list(value).forEach((v, i) => {
      // Nested values need no @type (an address, a { "@id", "url" } pair, a @list): only typed ones are checked.
      if (v && typeof v === 'object' && !Array.isArray(v) && v['@type'] !== undefined) {
        checkNode(v, `${path}.${key}${Array.isArray(value) ? `[${i}]` : ''}`, errors);
      }
    });
  }
}

/** Validates one JSON-LD document (an object, an array of objects or a @graph). */
export function validateJsonLd(data) {
  const errors = [];
  const docs = list(data);
  if (!docs.length) return ['the JSON-LD block is empty'];
  docs.forEach((doc, d) => {
    const where = docs.length > 1 ? `[${d}]` : '$';
    if (!doc || typeof doc !== 'object') {
      errors.push(`${where}: a JSON-LD document must be an object`);
      return;
    }
    const contexts = list(doc['@context']).map((c) => (typeof c === 'string' ? c : c?.['@vocab']));
    if (!contexts.some((c) => /^https?:\/\/schema\.org\/?$/.test(c ?? ''))) errors.push(`${where}: @context must be https://schema.org`);
    const nodes = Array.isArray(doc['@graph']) ? doc['@graph'] : [doc];
    nodes.forEach((node, i) => checkNode(node, Array.isArray(doc['@graph']) ? `${where}.@graph[${i}]` : where, errors));
  });
  return errors;
}
