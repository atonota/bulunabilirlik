#!/usr/bin/env node
// bulunabilirlik check     [--dist dist] [--config bulunabilirlik.config.mjs] [--json]
// bulunabilirlik indexnow  [--config bulunabilirlik.config.mjs] [--dry-run]
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { check } from '../src/check.mjs';
import { submitIndexNow } from '../src/indexnow.mjs';

const USAGE = `Usage:
  bulunabilirlik check    [--dist dist] [--config bulunabilirlik.config.mjs] [--json]
      Checks a built site. Exits 1 when a crawler is blocked, an AI-training reservation appears,
      a page has no real content without JavaScript, JSON-LD is invalid, hreflang is not reciprocal,
      a canonical or sitemap entry is missing, or llms.txt is stale.
  bulunabilirlik indexnow [--config bulunabilirlik.config.mjs] [--dry-run]
      Sends the live sitemap addresses to IndexNow. Run it after the deploy.`;

let args;
try {
  args = parseArgs({
    allowPositionals: true,
    options: { dist: { type: 'string', default: 'dist' }, config: { type: 'string', default: 'bulunabilirlik.config.mjs' }, json: { type: 'boolean', default: false }, 'dry-run': { type: 'boolean', default: false }, help: { type: 'boolean', short: 'h', default: false } },
  });
} catch (error) {
  console.error(`${error.message}\n\n${USAGE}`);
  process.exit(2);
}
const [command] = args.positionals;
if (args.values.help || !command) {
  console.log(USAGE);
  process.exit(args.values.help ? 0 : 2);
}
if (!['check', 'indexnow'].includes(command)) {
  console.error(`Unknown command "${command}".\n\n${USAGE}`);
  process.exit(2);
}

const configFile = resolve(args.values.config);
if (!existsSync(configFile)) {
  console.error(`The config file ${configFile} does not exist.`);
  process.exit(2);
}
// A broken config or a missing build is a usage error (exit 2), not a finding (exit 1).
let config;
try {
  config = (await import(pathToFileURL(configFile).href)).default;
  if (!config || typeof config !== 'object') throw new Error(`${configFile} has no default export with the settings`);
} catch (error) {
  console.error(`bulunabilirlik: ${error.message}`);
  process.exit(2);
}

if (command === 'check') {
  let result;
  try {
    result = check(resolve(args.values.dist), config);
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }
  if (args.values.json) console.log(JSON.stringify(result, null, 2));
  else if (!result.failures.length) console.log(`bulunabilirlik: ${result.checks.length} checks passed on ${result.pages} pages.`);
  else {
    const lines = [`bulunabilirlik: ${result.failures.length} problems on ${result.pages} pages.`];
    for (const name of result.checks) {
      const failures = result.failures.filter((f) => f.check === name);
      if (!failures.length) continue;
      lines.push('', `${name} (${failures.length}):`, ...failures.map((f) => `  - ${f.file}: ${f.message}`));
    }
    console.error(lines.join('\n'));
  }
  // exitCode, not exit(): a long report written to a pipe must be flushed before Node ends.
  process.exitCode = result.failures.length ? 1 : 0;
} else {
  try {
    await submitIndexNow(config, { dryRun: args.values['dry-run'] });
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
