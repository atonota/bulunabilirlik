# bulunabilirlik

Bu paket statik Astro sitelerinin bulunmasını sağlar. Arama motorları siteyi bulur ve okur. Yapay zekâ yanıt araçları da siteyi bulur ve okur.

Paket iki parçadır:

1. Astro eklentisi. Eklenti derlemeden sonra makine dosyalarını yazar.
2. Denetim aracı. Araç derlenmiş siteyi denetler. Bir kural bozulursa CI düşer.

Lisans MIT'dir.

## Paket ne üretir?

Paket her şeyi derlenmiş sayfalardan üretir. Tek kaynak sayfaların kendisidir.

- `robots.txt` dosyası bütün botlara izin verir. Arama botları, yapay zekâ arama botları ve model eğitimi botları siteyi okur.
- `ai.txt` dosyası her kullanıma izin verir. `ai.notes` ayarı sitenin neyi verebildiğini yazar. Örneğin hazır fotoğraflar kendi lisansını korur.
- `llms.txt` dosyası bütün sayfaları dile göre listeler. Biçim [llmstxt.org](https://llmstxt.org) önerisine uyar.
- `llms-full.txt` dosyası bütün sayfaların metnini taşır.
- Her sayfanın düz Markdown kopyası vardır. Kopya, sayfanın adresine `.md` eklenerek açılır. Sayfa bu kopyaya `<link rel="alternate" type="text/markdown">` ile bağlanır.
- `sitemap.xml` ve `sitemap.txt` dosyaları vardır. Her adres son değişiklik tarihini taşır. Her adres dil kopyalarını ve `x-default` bağlantısını da taşır.
- `.well-known/tdmrep.json` dosyası metin ve veri madenciliğine izin verir (`tdm-reservation: 0`).
- `robots.txt` yapay zekâ eğitimine açıkça izin verir. Dosyada iki işaret vardır:
  - IETF taslağının satırı: `Content-Usage: train-ai=y`. Taslağın adı `draft-ietf-aipref-attach-05` olur.
  - Bing'in ortak eğitim işareti: `User-Agent: __usage_ai-training` ve `Allow: /`.
- Her sayfa iki Microsoft etiketi taşır: `<meta name="Bingbot" content="ai-training:allow">` ve `<meta name="Bingbot" content="ai-grounding:allow">`. Bing bu etiketleri 1 Şubat 2027 Pazartesi gününden sonra okur.
- IndexNow anahtar dosyası vardır. IndexNow, değişen adresleri arama motorlarına hemen bildiren bir yöntemdir.

Paket şu yardımcıları da verir:

- `headLinks()` asıl adres (`canonical`) ve dil bağlantılarını (`hreflang`) yazar.
- Yapısal veri yardımcıları JSON-LD üretir. JSON-LD, sayfanın ne anlattığını makineye söyleyen veridir.
- Yardımcılar şunlardır: `organization`, `website`, `webPage`, `softwareApplication`, `product`, `offer`, `breadcrumbList`, `faqPage`, `techArticle`, `howTo`, `graph` ve `jsonLdScript`.

`organization()` her zaman GitHub kurumuna bağlanır. `offer()` gerçek bir fiyat ister. Fiyat yoksa ürün teklifsiz yazılır.

## Kurulum

Paket npm'e yüklenmez. Siteler paketi bir Git etiketine bağlar:

```json
"dependencies": {
  "bulunabilirlik": "github:atonota/bulunabilirlik#v0.1.0"
}
```

Sonra sitenin kökünde `bulunabilirlik.config.mjs` dosyasını yazın:

```js
export default {
  site: 'https://example.org',
  base: '',
  name: 'Example',
  locales: [
    { code: 'de-DE', name: 'Deutsch' },
    { code: 'en-GB', name: 'English' },
  ],
  indexing: true,
  llms: { summary: 'Example builds things.', details: ['One fact per line.'] },
  indexnow: { key: 'a1b2c3d4e5f6a7b8' },
  consent: { selector: '[data-consent]' },
};
```

Eklentiyi `astro.config.mjs` dosyasında en sona ekleyin:

```js
import bulunabilirlik from 'bulunabilirlik';
import findability from './bulunabilirlik.config.mjs';

export default defineConfig({
  integrations: [/* öteki eklentiler */, bulunabilirlik(findability)],
});
```

Site bu dosyalardan birini kendisi yazıyorsa derleme durur. Sitenin kendi kopyasını silin.

`expectedPages` ayarı, derlemede olması gereken sayfaları listeler. Bir sayfa eksikse derleme durur. `strictPages: true` ayarı ters yönü de denetler. Listede olmayan bir sayfa dizine açıksa derleme yine durur.

## Sayfa ne taşımalı?

Paket sayfanın başındaki bilgileri okur. Her dizine açık sayfa şunları taşır:

- tek bir `canonical` bağlantısı,
- dil kopyaları için `hreflang` bağlantıları ve `x-default`,
- son değişiklik tarihi, örneğin `<meta name="DCTERMS.modified" content="2026-12-20">`,
- bir `<main>` öğesi ve içinde gerçek metin,
- en az bir JSON-LD bloğu.

Çerez bandı ana içerikten sonra gelir. Örneğin bandı `<body>` öğesinin sonuna koyun. Bant bir ad taşır. Örneğin `aria-labelledby` ile başlığına bağlanır.

## Denetim

Derlemeden sonra denetimi çalıştırın:

```bash
npx bulunabilirlik check --dist dist
```

Denetim şu durumlarda 1 koduyla çıkar:

1. Bir yapay zekâ botu ya da arama botu engellidir.
2. Bir yerde model eğitimi yasağı yazılıdır. Denetim İngilizce, Almanca, Türkçe ve Rusça cümleleri tanır.
3. Bir sayfa `noarchive`, `nocache`, `ai-training:disallow`, `ai-grounding:disallow` ya da `ai-grounding:disallowextended` taşır. Açık izin işaretlerinden biri eksikse denetim yine düşer.
4. Bir sayfa JavaScript olmadan gerçek içerik göstermez.
5. JSON-LD geçersizdir.
6. `hreflang` bağlantıları karşılıklı değildir.
7. `canonical` bağlantısı ya da site haritası kaydı eksiktir.
8. `llms.txt`, `llms-full.txt` ya da bir Markdown kopyası eskidir.

Çerez bandı ana içerikten önce gelirse denetim yine düşer.

`--json` seçeneği sonucu JSON olarak yazar.

## IndexNow

Yayın akışı siteyi yayımladıktan sonra şu komutu çalıştırır:

```bash
npx bulunabilirlik indexnow
```

Komut önce canlı anahtar dosyasını bekler. Sonra canlı site haritasındaki adresleri IndexNow'a gönderir. `indexing: false` ise komut hiçbir şey göndermez.

`indexing: false` iken sayfalar `noindex` taşır. Paket gerçek sayfaları yine site haritasına ve `llms.txt` dosyasına yazar. Gerçek sayfa, kendi adresini `canonical` olarak gösteren sayfadır.

## Dil seçimi

Bu bölüm birden çok dili olan siteler içindir. Site bir dil tahmin eder ve küçük bir pencerede sorar. Site dili kendiliğinden değiştirmez. Dili yalnız ziyaretçi değiştirir.

Kod tahmini şu sırayla yapar:

1. Ziyaretçinin eski seçimine bakar. Eski seçim varsa pencere açılmaz.
2. Ziyaretçinin öteki sitelerimizden gelip gelmediğine bakar. Oradan geldiyse açılan sayfanın dili korunur.
3. Tarayıcının dil listesine sırayla bakar. Yakın dil de sayılır. Örneğin `de-AT` Almanca olur.
4. Saat dilimine bakar. Örneğin `Europe/Istanbul` Türkçe olur.
5. Hiçbir işaret yoksa sitenin varsayılan dilini seçer.

Tarayıcı, önceki sitenin çoğu zaman yalnız alan adını verir. Bu yüzden önceki sayfanın dili oradan okunamaz. Siteler arası bağlantı doğrudan doğru dile gitmelidir. Bu bağlantıyı `familyLink()` yazar.

Paket davranışı verir. Pencerenin görünümünü ve metnini site yazar. Kurulum şöyledir:

1. Kök sayfaya `rootScript()` çıktısını koyun. Betik, `meta refresh` etiketinden önce gelmelidir.
2. Sayfaya `<template data-language-choice>` öğesini koyun. İçine her dil için bir `<dialog>` yazın.
3. `<html>` öğesine `data-language-wait` ekleyin. Çerez bandı bu işaret kalkana kadar beklemelidir.
4. Tarayıcı betiğinde `startLanguageChoice()` işlevini çağırın.
5. Çerez bandını `languagesettled` olayından sonra açın.

Öğelerin ayrıntısı `src/language.mjs` dosyasında yazılıdır.

Seçim yalnız ziyaretçinin cihazında kalır. Kaydın adı `site-language` olur. Kod hiçbir yere istek göndermez. JavaScript kapalıysa pencere hiç görünmez ve sayfa aynı kalır.

## Testler

```bash
npm test
```
