// Language choice for a static site with one address per language. The visitor always decides: the code
// guesses a language, a window offers it, and only the visitor's confirmation changes the page.
// Everything stays on the device: no request, no cookie, no IP address, no location permission.
// This module runs in the browser and in Node, so it imports nothing.

/** Local storage key. The value is a locale code, or CLOSED when the visitor closed the window. */
export const STORAGE_KEY = 'site-language';
export const CLOSED = 'closed';
/** Address mark that tells the home page: this visitor came through the root address. Removed on arrival. */
export const WAIT_HASH = '#choose-language';
/** Set on <html> while the cookie question has to wait for the language question. */
export const WAIT_ATTRIBUTE = 'data-language-wait';
/** Sent on document once the language question is out of the way. */
export const SETTLED_EVENT = 'languagesettled';
/** The sister sites. A visitor who follows a link between them keeps the language of that link. */
export const FAMILY_HOSTS = ['atonota.com', 'corecore.app', 'corecore.dev', 'idpass.dev'];

// Time zones of the markets the sites address. Only read when the browser's language list gives nothing.
const ZONES = {
  de: ['Europe/Berlin', 'Europe/Busingen', 'Europe/Vienna', 'Europe/Zurich', 'Europe/Vaduz'],
  tr: ['Europe/Istanbul', 'Asia/Istanbul', 'Turkey'],
  en: [
    'Europe/London', 'Europe/Belfast', 'Europe/Dublin', 'Europe/Guernsey', 'Europe/Isle_of_Man', 'Europe/Jersey', 'GB', 'Eire',
    'America/New_York', 'America/Detroit', 'America/Chicago', 'America/Denver', 'America/Boise', 'America/Phoenix', 'America/Los_Angeles', 'America/Anchorage', 'Pacific/Honolulu',
    'America/St_Johns', 'America/Halifax', 'America/Toronto', 'America/Winnipeg', 'America/Regina', 'America/Edmonton', 'America/Vancouver',
    'Pacific/Auckland',
  ],
};
const ENGLISH_ZONE_GROUPS = /^(Australia|US|Canada|America\/(Indiana|Kentucky|North_Dakota))\//;

const primary = (tag) => tag.toLowerCase().split('-')[0];
const byLanguage = (language, locales) => locales.find((code) => primary(code) === language) ?? null;

/** First supported entry of the browser's language list. "de-AT" finds de-DE, "en-US" finds en-GB. */
export function matchLanguages(languages, locales) {
  for (const tag of languages ?? []) {
    if (typeof tag !== 'string' || !tag) continue;
    const match = locales.find((code) => code.toLowerCase() === tag.toLowerCase()) ?? byLanguage(primary(tag), locales);
    if (match) return match;
  }
  return null;
}

export function matchTimeZone(timeZone, locales) {
  if (!timeZone) return null;
  const language = Object.keys(ZONES).find((key) => ZONES[key].includes(timeZone)) ?? (ENGLISH_ZONE_GROUPS.test(timeZone) ? 'en' : null);
  return language ? byLanguage(language, locales) : null;
}

/** Browser languages, then time zone, then the site's default language. */
export function guessLocale({ languages, timeZone, locales, defaultLocale }) {
  return matchLanguages(languages, locales) ?? matchTimeZone(timeZone, locales) ?? defaultLocale;
}

/** A stored value counts only while it names a published language or a closed window. */
export function readChoice(raw, locales) {
  return raw === CLOSED || locales.includes(raw) ? raw : null;
}

/**
 * How the visitor reached this page: "root" (through the root address), "internal" (from a page of this
 * site), "family" (from a sister site) or "direct" (search result, typed address, any other site).
 * Browsers often send only the origin of another site, so the sister page's language is not readable there.
 * Sister links therefore lead straight to a page in the visitor's language (familyLink).
 */
export function entryOf({ referrer, origin, base = '/', hash = '' }) {
  if (hash === WAIT_HASH) return 'root';
  let from;
  try {
    from = new URL(referrer);
  } catch {
    return 'direct';
  }
  if (from.origin === origin) return from.pathname === base ? 'root' : 'internal';
  return from.protocol === 'https:' && FAMILY_HOSTS.includes(from.hostname) ? 'family' : 'direct';
}

/** Whether the window opens on this page, and which language it offers first. */
export function decide({ stored, entry, pageLocale, languages, timeZone, locales, defaultLocale }) {
  // The link of a sister site already carried the language the visitor reads there.
  const guess = entry === 'family' ? pageLocale : guessLocale({ languages, timeZone, locales, defaultLocale });
  if (readChoice(stored, locales) || entry === 'internal') return { open: false, guess };
  return { open: entry === 'root' || guess !== pageLocale, guess };
}

/** Turns the bare address of a sister site into its home page in this language; other links stay. */
export function familyLink(href, locale, prefixes) {
  const prefix = prefixes[locale];
  const bare = /^https:\/\/([a-z.]+)\/?$/.exec(href);
  if (!prefix || !bare || !FAMILY_HOSTS.includes(bare[1])) return href;
  return `https://${bare[1]}/${prefix.replace(/^\//, '')}`;
}

/**
 * Inline script for the root address. Put it before the page's meta refresh: without JavaScript the refresh
 * still leads to the default language. The root address has no language of its own, so a visitor who
 * already chose one goes there; everyone else goes to the default home page, where the window opens.
 */
export function rootScript({ homes, defaultLocale }) {
  const json = (value) => JSON.stringify(value).replace(/</g, '\\u003c');
  return `(function () {
  var homes = ${json(homes)}, stored = null;
  try { stored = localStorage.getItem(${json(STORAGE_KEY)}); } catch (e) {}
  var chosen = stored !== null && Object.prototype.hasOwnProperty.call(homes, stored);
  var target = chosen ? homes[stored] : homes[${json(defaultLocale)}] + (stored === ${json(CLOSED)} ? '' : ${json(WAIT_HASH)});
  window.stop();
  location.replace(target);
})();`;
}

/**
 * Runs the language question on a page. Markup the site provides:
 * - <html data-language-wait> on every page whose cookie question waits;
 * - <template data-language-choice data-page-locale data-default-locale data-base> with one <dialog lang="..">
 *   per published language. Each dialog holds a <form> with radio buttons (name "language", value = locale
 *   code, data-href = address of this page in that language) and one or more [data-language-close] buttons;
 * - [data-language-links] around the site's own language menu, whose links carry hreflang.
 * The template keeps the window out of the HTML that crawlers fetch and away from visitors without
 * JavaScript. A crawler that runs scripts may see the window; the page content, canonical and hreflang stay
 * the same. Wrap the window's content in <div data-nosnippet>: search engines read that attribute on
 * div, span and section only.
 */
export function startLanguageChoice() {
  const root = document.documentElement;
  const settle = () => {
    if (!root.hasAttribute(WAIT_ATTRIBUTE)) return;
    root.removeAttribute(WAIT_ATTRIBUTE);
    document.dispatchEvent(new CustomEvent(SETTLED_EVENT));
  };
  const read = () => {
    try {
      return localStorage.getItem(STORAGE_KEY);
    } catch {
      return null; // Blocked storage counts as "no answer yet".
    }
  };
  const save = (value) => {
    try {
      localStorage.setItem(STORAGE_KEY, value);
    } catch {
      // Storage can be blocked; the answer then holds for this page only.
    }
  };

  // The language menu is an explicit choice as well.
  document.addEventListener('click', (event) => {
    const link = event.target instanceof Element ? event.target.closest('[data-language-links] a[hreflang]') : null;
    if (link) save(link.getAttribute('hreflang'));
  });

  const template = document.querySelector('template[data-language-choice]');
  if (!template) return settle();
  const { pageLocale, defaultLocale, base } = template.dataset;
  const dialogs = Array.from(template.content.querySelectorAll('dialog'));
  const locales = dialogs.map((dialog) => dialog.lang);
  const stored = read();
  const entry = entryOf({ referrer: document.referrer, origin: location.origin, base, hash: location.hash });
  if (location.hash === WAIT_HASH) history.replaceState(history.state, '', location.pathname + location.search);
  const { open, guess } = decide({
    stored,
    entry,
    pageLocale,
    languages: navigator.languages,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    locales,
    defaultLocale,
  });
  const source = dialogs.find((dialog) => dialog.lang === guess);
  if (!open || !source || typeof source.showModal !== 'function') return settle();

  const dialog = document.importNode(source, true);
  const selected = dialog.querySelector(`input[name="language"][value="${guess}"]`);
  selected.checked = true;
  let answer = CLOSED;
  let target = null;
  dialog.querySelector('form').addEventListener('submit', (event) => {
    event.preventDefault();
    const choice = dialog.querySelector('input[name="language"]:checked');
    answer = choice.value;
    // The query and the section mark go along: they carry the subject of a contact form or the place
    // on the page, for example. A mark the other page does not know changes nothing.
    if (answer !== pageLocale) target = choice.dataset.href + location.search + location.hash;
    dialog.close();
  });
  dialog.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest('[data-language-close]')) dialog.close();
  });
  // Every way out ends here: the confirm button, the close button and Escape.
  dialog.addEventListener('close', async () => {
    // Closing the window here does not undo a language chosen meanwhile in another tab.
    if (answer !== CLOSED || !locales.includes(read())) save(answer);
    if (target) {
      // The cookie question then comes on the next page. If the visitor returns to this one, it comes here.
      addEventListener('pageshow', (event) => {
        if (!event.persisted) return;
        dialog.remove();
        settle();
      });
      location.assign(target);
    }
    // The cookie banner waits until the window has left the screen. The window never stays in the page:
    // styles that look for it (a scrim, for example) would still apply when the visitor comes back.
    await Promise.allSettled(dialog.getAnimations().map((animation) => animation.finished));
    dialog.remove();
    if (!target) settle();
  });
  // First in the page: once the window is gone, the Tab key goes on from here, at the top of the page.
  document.body.prepend(dialog);
  dialog.showModal();
  const focusChoice = () => {
    if (dialog.open && !dialog.contains(document.activeElement)) selected.focus();
  };
  selected.focus();
  // With a section mark in the address the browser goes to that section while the page loads and takes the
  // focus out of the window. It comes back once the page has loaded.
  if (location.hash && document.readyState !== 'complete') addEventListener('load', () => requestAnimationFrame(focusChoice), { once: true });
}
