import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { CLOSED, decide, entryOf, familyLink, guessLocale, matchLanguages, matchTimeZone, readChoice, rootScript, STORAGE_KEY, WAIT_HASH } from '../src/language.mjs';

const locales = ['de-DE', 'en-GB', 'tr-TR'];
const defaultLocale = 'de-DE';
const guess = (languages, timeZone) => guessLocale({ languages, timeZone, locales, defaultLocale });

test('the first supported entry of the browser list wins, in list order', () => {
  assert.equal(matchLanguages(['fr-FR', 'tr-TR', 'de-DE'], locales), 'tr-TR');
  assert.equal(matchLanguages(['en-GB', 'de-DE'], locales), 'en-GB');
  assert.equal(matchLanguages(['fr-FR', 'es'], locales), null);
  assert.equal(matchLanguages([], locales), null);
  assert.equal(matchLanguages(undefined, locales), null);
  assert.equal(matchLanguages(['', null, 'tr'], locales), 'tr-TR');
});

test('a near language counts at its own place in the list', () => {
  assert.equal(matchLanguages(['de-AT'], locales), 'de-DE');
  assert.equal(matchLanguages(['de-CH', 'en-GB'], locales), 'de-DE');
  for (const tag of ['en', 'en-US', 'en-AU', 'EN-ca']) assert.equal(matchLanguages([tag, 'de-DE'], locales), 'en-GB');
  // "den" and "trv" are languages of their own.
  assert.equal(matchLanguages(['den', 'trv'], locales), null);
});

test('an exact match beats a near match for the same entry', () => {
  assert.equal(matchLanguages(['en-US'], ['en-GB', 'en-US']), 'en-US');
});

test('a language without a published version is never offered', () => {
  assert.equal(matchLanguages(['ru-RU', 'tr'], locales), 'tr-TR');
  assert.equal(matchTimeZone('Europe/Istanbul', ['de-DE', 'en-GB']), null);
});

test('the time zone only counts when the language list gives nothing', () => {
  assert.equal(guess(['fr-FR'], 'Europe/Istanbul'), 'tr-TR');
  assert.equal(guess(['fr-FR'], 'Europe/Berlin'), 'de-DE');
  assert.equal(guess(['fr-FR'], 'Europe/Vienna'), 'de-DE');
  assert.equal(guess(['fr-FR'], 'Europe/London'), 'en-GB');
  assert.equal(guess(['fr-FR'], 'America/New_York'), 'en-GB');
  assert.equal(guess(['fr-FR'], 'Australia/Sydney'), 'en-GB');
  assert.equal(guess(['en-US'], 'Europe/Istanbul'), 'en-GB');
});

test('without any hint the default language is offered', () => {
  assert.equal(guess(['fr-FR'], 'Europe/Paris'), 'de-DE');
  assert.equal(guess([], undefined), 'de-DE');
  assert.equal(guess(undefined, 'constructor'), 'de-DE');
});

test('only a known answer counts as an earlier choice', () => {
  assert.equal(readChoice('tr-TR', locales), 'tr-TR');
  assert.equal(readChoice(CLOSED, locales), CLOSED);
  for (const raw of [null, undefined, '', 'ru-RU', '{"v":1}']) assert.equal(readChoice(raw, locales), null);
});

const entry = (referrer, extra = {}) => entryOf({ referrer, origin: 'https://corecore.dev', base: '/', hash: '', ...extra });

test('the way into the page is told apart', () => {
  assert.equal(entry(''), 'direct');
  assert.equal(entry('https://www.google.com/'), 'direct');
  assert.equal(entry('https://corecore.dev/de/produkt'), 'internal');
  assert.equal(entry('https://corecore.dev/'), 'root');
  assert.equal(entry('', { hash: WAIT_HASH }), 'root');
  assert.equal(entry('https://idpass.dev/'), 'family');
  assert.equal(entry('https://atonota.com/'), 'family');
  assert.equal(entry('https://atonota.com.example.org/'), 'direct');
  assert.equal(entry('not an address'), 'direct');
  assert.equal(entry('https://corecore.dev/site/', { base: '/site/' }), 'root');
});

const plan = (o) => decide({ stored: null, entry: 'direct', pageLocale: 'de-DE', languages: ['de-DE'], timeZone: 'Europe/Berlin', locales, defaultLocale, ...o });

test('an earlier answer keeps the window closed everywhere', () => {
  for (const stored of ['tr-TR', 'de-DE', CLOSED]) {
    for (const e of ['root', 'direct', 'family', 'internal']) assert.equal(plan({ stored, entry: e, languages: ['tr'] }).open, false);
  }
});

test('the first visit to the root address always asks, with the guess selected', () => {
  assert.deepEqual(plan({ entry: 'root' }), { open: true, guess: 'de-DE' });
  assert.deepEqual(plan({ entry: 'root', languages: ['tr'] }), { open: true, guess: 'tr-TR' });
});

test('a direct visit asks only when the page language differs from the guess', () => {
  assert.equal(plan({}).open, false);
  assert.deepEqual(plan({ languages: ['tr'] }), { open: true, guess: 'tr-TR' });
  assert.equal(plan({ languages: ['tr'], pageLocale: 'tr-TR' }).open, false);
});

test('a visitor from a sister site keeps the language of the link', () => {
  assert.deepEqual(plan({ entry: 'family', pageLocale: 'tr-TR' }), { open: false, guess: 'tr-TR' });
});

test('moving around inside the site never asks', () => {
  assert.equal(plan({ entry: 'internal', languages: ['tr'] }).open, false);
});

test('links to a sister site lead to its home page in the same language', () => {
  const prefixes = { 'de-DE': 'de', 'en-GB': 'en', 'tr-TR': 'tr' };
  assert.equal(familyLink('https://atonota.com', 'tr-TR', prefixes), 'https://atonota.com/tr');
  assert.equal(familyLink('https://corecore.dev/', 'en-GB', prefixes), 'https://corecore.dev/en');
  // Any other address stays as it is.
  for (const href of ['https://atonota.com/de/x', 'https://github.com/atonota', '/de', 'mailto:a@atonota.com']) assert.equal(familyLink(href, 'tr-TR', prefixes), href);
  assert.equal(familyLink('https://atonota.com', 'ru-RU', prefixes), 'https://atonota.com');
});

const homes = { 'de-DE': '/de', 'en-GB': '/en', 'tr-TR': '/tr' };
const runRoot = (stored, blocked = false) => {
  const calls = [];
  const context = {
    localStorage: { getItem: (k) => { if (blocked) throw new Error('blocked'); return k === STORAGE_KEY ? stored : null; } },
    window: { stop: () => calls.push('stop') },
    location: { replace: (to) => calls.push(to) },
  };
  vm.runInNewContext(rootScript({ homes, defaultLocale }), context);
  return calls;
};

test('the root script sends a returning visitor to the chosen language and marks a first visit', () => {
  assert.deepEqual(runRoot('tr-TR'), ['stop', '/tr']);
  assert.deepEqual(runRoot(CLOSED), ['stop', '/de']);
  assert.deepEqual(runRoot(null), ['stop', `/de${WAIT_HASH}`]);
  assert.deepEqual(runRoot('toString'), ['stop', `/de${WAIT_HASH}`]);
  assert.deepEqual(runRoot('tr-TR', true), ['stop', `/de${WAIT_HASH}`]);
});

test('the root script cannot break out of its script element', () => {
  assert.ok(!rootScript({ homes: { 'de-DE': '/</script>' }, defaultLocale }).includes('</script'));
});

test('the module runs in a browser: it imports nothing and sends nothing', () => {
  const source = readFileSync(new URL('../src/language.mjs', import.meta.url), 'utf8');
  assert.ok(!/^\s*import\b|\bimport\(|\bfetch\(|sendBeacon|XMLHttpRequest|document\.cookie|geolocation/m.test(source));
});
