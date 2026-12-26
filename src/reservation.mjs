// Finds AI-training and text-and-data-mining reservations written in plain words, in English, German,
// Turkish and Russian. A rule matches one sentence when every one of its patterns is in that sentence,
// so "you may use the texts to train AI models" does not match, but "may not be used to train AI
// models" does. Sites can allow a sentence on purpose with config.reservation.allow.

const NOT_RU_LETTER = '(?:^|[^а-яё])';
const RULES = [
  { lang: 'en', name: 'training restriction', all: [/\btrain(s|ed|ing)?\b/, /\b(not|no|never)\b[^.]{0,40}\b(licen[cs]ed|permitted|allowed|authori[sz]ed|used|use)\b|\b(prohibit|forbid|disallow|reserv)\w*/, /\b(ai|artificial intelligence|machine learning|models?|llms?|datasets?)\b/] },
  { lang: 'en', name: 'text and data mining reservation', all: [/\b(text (and|&) data mining|data mining|tdm)\b/, /\b(reserv\w*|opt(s|ed)?[- ]out|not (permitted|allowed|licen[cs]ed)|prohibit\w*)\b/] },
  { lang: 'de', name: 'Trainingsverbot', all: [/train(ing|ieren|iert)|trainier/, /\bnicht\b|\bverboten\b|\buntersagt\b|vorbeh/, /\bki\b|künstliche\w* intelligenz|\bmodell|maschinell\w* lernen|machine learning/] },
  { lang: 'de', name: 'TDM-Vorbehalt', all: [/text- und data-mining|text und data mining|data-mining|data mining|\btdm\b|§\s*44b/, /vorbeh|behalten\b.*\bvor\b|nicht gestattet|untersagt|verboten/] },
  { lang: 'tr', name: 'eğitim yasağı', all: [/eğitim/, /yapay zek[aâ]|\bmodel/, /kullanılamaz|kullanılmaz|yasak|izin verilmez|izin vermiyor|izin yok|saklı/] },
  { lang: 'tr', name: 'veri madenciliği yasağı', all: [/metin ve veri madencili/, /saklı|yasak|izin verilmez|kullanılamaz/] },
  { lang: 'ru', name: 'запрет обучения', all: [/обуч/, /запрещ|не допускается|не разрешается|нельзя|не может быть использ|не могут быть использ/, new RegExp(`${NOT_RU_LETTER}ии(?:[^а-яё]|$)|искусственн|модел|нейросет`)] },
  { lang: 'ru', name: 'оговорка об анализе данных', all: [/анализ\w* текст\w* и данн|интеллектуальн\w* анализ/, /запрещ|оговор|сохраня/] },
];

const sentences = (text) => text.toLowerCase().replace(/\s+/g, ' ').split(/(?<=[.!?;])\s+|\s+\.\s+|\n/).map((s) => s.trim()).filter(Boolean);

/** Reservation sentences found in a text: [{ rule, lang, sentence }]. */
export function findReservations(text, { allow = [] } = {}) {
  const allowed = allow.map((a) => (a instanceof RegExp ? a : new RegExp(a, 'i')));
  const hits = [];
  for (const sentence of sentences(text)) {
    if (allowed.some((a) => a.test(sentence))) continue;
    const rule = RULES.find((r) => r.all.every((re) => re.test(sentence)));
    if (rule) hits.push({ rule: rule.name, lang: rule.lang, sentence: sentence.slice(0, 200) });
  }
  return hits;
}
