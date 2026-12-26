// Astro integration. Add it last in astro.config.mjs, after integrations that copy or change pages:
//   import bulunabilirlik from 'bulunabilirlik';
//   import config from './bulunabilirlik.config.mjs';
//   integrations: [..., bulunabilirlik(config)]
import { fileURLToPath } from 'node:url';
import { normalizeConfig } from './config.mjs';
import { generate } from './generate.mjs';

export default function bulunabilirlik(input) {
  const config = normalizeConfig(input);
  return {
    name: 'bulunabilirlik',
    hooks: {
      'astro:config:done': ({ config: astro }) => {
        const site = String(astro.site ?? '').replace(/\/+$/, '');
        if (site && site !== config.site) throw new Error(`bulunabilirlik: the config site ${config.site} differs from the Astro site ${site}`);
        const base = String(astro.base ?? '/').replace(/\/+$/, '');
        if (base !== config.base) throw new Error(`bulunabilirlik: the config base "${config.base}" differs from the Astro base "${base}"`);
      },
      'astro:build:done': ({ dir, logger }) => {
        const { pages, files } = generate(fileURLToPath(dir), config);
        logger.info(`${pages.length} pages: ${files.length} files written (robots.txt, ai.txt, llms.txt, llms-full.txt, sitemap, Markdown twins)`);
      },
    },
  };
}

export { normalizeConfig } from './config.mjs';
export { generate } from './generate.mjs';
export { check, CHECKS } from './check.mjs';
export { submitIndexNow } from './indexnow.mjs';
export * from './jsonld.mjs';
export * from './head.mjs';
export { validateJsonLd } from './validate-jsonld.mjs';
export { ALL_CRAWLERS, AI_CRAWLERS, AI_SEARCH_CRAWLERS, AI_TRAINING_CRAWLERS, SEARCH_CRAWLERS, robotsTxt, aiTxt, parseRobots, isAllowed, AI_TRAINING_TOKEN, AI_PAGE_TAGS } from './crawlers.mjs';
export { findReservations } from './reservation.mjs';
