// Finds AI-training and text-and-data-mining reservations written in plain words, in English, German,
// Turkish and Russian. A rule matches one sentence when every one of its patterns is in that sentence,
// so "you may use the texts to train AI models" does not match, but "may not be used to train AI
// models" does. Sites can allow a sentence on purpose with config.reservation.allow.

const NOT_RU_LETTER = '(?:^|[^а-яё])';
// Patterns are written in folded form: lower case, dotless ı as i, no combining dot (see fold()).
const RULES = [
  { lang: 'en', name: 'training restriction', all: [/\btrain(s|ed|ing)?\b/, /\b(not|no|never)\b[^.]{0,40}\b(licen[cs]ed|permit(ted)?|allow(ed)?|authori[sz]ed|be used)\b|\b(prohibit|forbid|disallow|reserv)\w*/, /\b(ai|artificial intelligence|machine learning|models?|llms?|datasets?)\b/] },
  { lang: 'en', name: 'text and data mining reservation', all: [/\b(text (and|&) data mining|data mining|tdm)\b/, /\b(reserv\w*|opt(s|ed)?[- ]out|not (permitted|allowed|licen[cs]ed)|prohibit\w*)\b/] },
  { lang: 'de', name: 'Trainingsverbot', all: [/train(ing|ieren|iert)|trainier/, /\bnicht\b|\bverboten\b|\buntersagt\b|vorbeh/, /\bki\b|künstliche\w* intelligenz|\bmodell|maschinell\w* lernen|machine learning/] },
  { lang: 'de', name: 'TDM-Vorbehalt', all: [/text- und data-mining|text und data mining|data-mining|data mining|\btdm\b|§\s*44b/, /vorbeh|behalten\b.*\bvor\b|nicht gestattet|untersagt|verboten/] },
  { lang: 'tr', name: 'eğitim yasağı', all: [/eğitim/, /yapay zek[aâ]/, /kullanilamaz|kullanilmaz|yasak|izin verilmez|izin vermiyor|izin yok|sakli/] },
  { lang: 'tr', name: 'veri madenciliği yasağı', all: [/metin ve veri madencili/, /sakli|yasak|izin verilmez|kullanilamaz/] },
  { lang: 'ru', name: 'запрет обучения', all: [/обуч/, /запрещ|не допускается|не разрешается|нельзя|не может быть использ|не могут быть использ/, new RegExp(`${NOT_RU_LETTER}ии(?:[^а-яё]|$)|искусственн|модел|нейросет`)] },
  { lang: 'ru', name: 'оговорка об анализе данных', all: [/анализ\w* текст\w* и данн|интеллектуальн\w* анализ/, /запрещ|оговор|сохраня/] },
];

// Sentences that are never reservations: a site's promise about its visitors' or customers' data,
// and sentences that say nothing is reserved.
const EXEMPT = [
  /\bwe\b[^.]{0,20}\b(do not|don't|never)\b[^.]{0,10}\b(use|share|sell|send)\b/,
  /\b(your|customer|customers'|user|users'|personal|client)\b[^.]{0,20}\bdata\b/,
  /\bno\b[^.]{0,40}\breservation\b|\bnothing\b[^.]{0,20}\bis reserved|\bnot reserved\b|tdm-reservation[^.]{0,10}\b0\b/,
  /\bihre daten\b|kundendaten|nutzerdaten|personenbezogen|ohne vorbehalt|kein\w* vorbehalt|vorbehalt\b.*\b(erklären|machen|treffen|erheben)\w* wir nicht\b|wir (erklären|machen) keinen vorbehalt/,
  /verileriniz|kişisel veri|müşteri veri|kullanici veri/,
];

/** Lower case that also matches Turkish capitals: "EĞİTİM" and "eğitim", "KULLANILAMAZ" and "kullanılamaz". */
const fold = (s) => s.toLowerCase().replace(/\u0307/g, '').replace(/ı/g, 'i');

// A sentence ends at . ! ? or ; followed by a space, but not after a common abbreviation
// ("e.g.", "z. B.", "Abs.", "Art.", "Nr.", "bzw.", "vgl.", "etc."), nor inside "§ 44b Abs. 3".
const SPLIT = /(?<!(?:^|[\s(])(?:e\.g|i\.e|z\. ?b|u\. ?a|abs|art|nr|bzw|vgl|etc|ca|no|vs|ggf|inkl|zb|örn|vb|bkz|ст|т\. ?е|т\. ?д|п)\.)(?<=[.!?;])\s+|\s+\.\s+/i;

// Lines first (text files list one fact per line), then sentences inside each line.
const sentences = (text) =>
  String(text)
    .split(/\r?\n/)
    .flatMap((line) => line.replace(/\s+/g, ' ').split(SPLIT))
    .map((s) => s.trim())
    .filter(Boolean);

// Names of standards are not reservations: "W3C TDM Reservation Protocol" in a list of standards.
const NAMES = /\b(w3c )?tdm reservation protocol\b|\btdmrep\b|\btdm-reservation\b/g;

/** Reservation sentences found in a text: [{ rule, lang, sentence }]. Allow rules see the original case. */
export function findReservations(text, { allow = [] } = {}) {
  const allowed = allow.map((a) => (a instanceof RegExp ? new RegExp(a.source, a.flags.replace(/[gy]/g, '').replace('i', '') + 'i') : new RegExp(a, 'i')));
  const hits = [];
  for (const sentence of sentences(text)) {
    if (allowed.some((a) => a.test(sentence))) continue;
    const folded = fold(sentence);
    if (EXEMPT.some((e) => e.test(folded))) continue;
    const plain = folded.replace(NAMES, ' ');
    const rule = RULES.find((r) => r.all.every((re) => re.test(plain)));
    if (rule) hits.push({ rule: rule.name, lang: rule.lang, sentence: folded.slice(0, 200) });
  }
  return hits;
}
