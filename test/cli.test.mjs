import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import bulunabilirlik from '../src/index.mjs';
import { generate } from '../src/generate.mjs';
import { baseConfig, makeDist, read, remove, write } from './fixture.mjs';

const BIN = fileURLToPath(new URL('../bin/bulunabilirlik.mjs', import.meta.url));

function withConfig(dist) {
  // Inside the build folder, so remove(dist) deletes it too. The check reads no .mjs file.
  const file = join(dist, 'test.config.mjs');
  writeFileSync(file, `export default ${JSON.stringify(baseConfig())};\n`);
  return file;
}

test('the check command exits 0 on a correct build and 1 with a readable list otherwise', () => {
  const dist = makeDist();
  try {
    generate(dist, baseConfig());
    const config = withConfig(dist);
    const ok = spawnSync(process.execPath, [BIN, 'check', '--dist', dist, '--config', config], { encoding: 'utf8' });
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /10 checks passed on 4 pages/);
    write(dist, 'robots.txt', 'User-agent: ClaudeBot\nDisallow: /\n');
    const bad = spawnSync(process.execPath, [BIN, 'check', '--dist', dist, '--config', config], { encoding: 'utf8' });
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /crawlers/);
    assert.match(bad.stderr, /ClaudeBot/);
    const json = spawnSync(process.execPath, [BIN, 'check', '--dist', dist, '--config', config, '--json'], { encoding: 'utf8' });
    assert.equal(json.status, 1);
    assert.equal(JSON.parse(json.stdout).failures[0].check, 'crawlers');
  } finally {
    remove(dist);
  }
});

test('the CLI explains its usage and exits 2 on a wrong command', () => {
  const help = spawnSync(process.execPath, [BIN, '--help'], { encoding: 'utf8' });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /check/);
  assert.match(help.stdout, /indexnow/);
  const wrong = spawnSync(process.execPath, [BIN, 'nonsense'], { encoding: 'utf8' });
  assert.equal(wrong.status, 2);
});

test('the Astro integration runs generate after the build', async () => {
  const dist = makeDist();
  try {
    const integration = bulunabilirlik(baseConfig());
    assert.equal(integration.name, 'bulunabilirlik');
    const logs = [];
    await integration.hooks['astro:build:done']({ dir: new URL(`file://${dist}/`), logger: { info: (m) => logs.push(m) } });
    assert.match(read(dist, 'llms.txt'), /^# Example$/m);
    assert.match(logs.join('\n'), /4 pages/);
  } finally {
    remove(dist);
  }
});

test('the package entry exports the wording check', async () => {
  const { findReservations } = await import('../src/index.mjs');
  assert.equal(findReservations('The texts may not be used to train AI models.').length, 1);
});

test('the Astro integration checks site and base against the Astro config', () => {
  const integration = bulunabilirlik(baseConfig());
  assert.throws(() => integration.hooks['astro:config:done']({ config: { site: 'https://other.org', base: '/' } }), /site/);
  integration.hooks['astro:config:done']({ config: { site: 'https://example.org', base: '/' } });
});

test('the JSON report reaches a pipe in full, even when it is long', () => {
  const dist = makeDist();
  try {
    generate(dist, baseConfig());
    const config = withConfig(dist);
    for (let i = 0; i < 800; i++) write(dist, `de/kopie-${i}.html`, read(dist, 'de.html').replace(/<link rel="canonical"[^>]*>/, ''));
    const run = spawnSync(process.execPath, [BIN, 'check', '--dist', dist, '--config', config, '--json'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    assert.equal(run.status, 1);
    assert.ok(run.stdout.length > 65536, `the report is long (${run.stdout.length} bytes)`);
    assert.equal(JSON.parse(run.stdout).failures.filter((f) => f.check === 'canonical').length, 800);
  } finally {
    remove(dist);
  }
});
