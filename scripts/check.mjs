#!/usr/bin/env node
/**
 * Fresh Pack — repo sanity check used locally and in CI.
 *   - node --check on every browser/Node module
 *   - pack JSON invariants: 5 cards, exactly one Legendary, Legendary is the chase and fastest
 *   - no missing local assets referenced by index.html
 */
import { spawnSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PACK_SIZE, RARITIES } from '../src/rarity.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;

function fail(message) {
  failures += 1;
  console.error(`FAIL  ${message}`);
}

function pass(message) {
  console.log(`ok    ${message}`);
}

async function listFiles(dir, extensions) {
  const out = [];
  let entries = [];
  try {
    entries = await readdir(path.join(ROOT, dir), { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.isDirectory()) continue;
    if (extensions.some((ext) => entry.name.endsWith(ext))) out.push(path.join(dir, entry.name));
  }
  return out;
}

// 1. Syntax check every module.
const files = [
  ...(await listFiles('src', ['.js'])),
  ...(await listFiles('scripts', ['.mjs', '.js'])),
  ...(await listFiles('tests', ['.mjs', '.js'])),
];
for (const file of files) {
  const result = spawnSync(process.execPath, ['--check', file], { cwd: ROOT, encoding: 'utf8' });
  if (result.status !== 0) fail(`syntax: ${file}\n${result.stderr.trim()}`);
}
if (failures === 0) pass(`syntax: ${files.length} modules`);

// 2. Pack invariants.
function checkPack(name, pack, { expectSample }) {
  if (!pack || !Array.isArray(pack.cards)) return fail(`${name}: missing cards[]`);
  if (pack.cards.length !== PACK_SIZE) fail(`${name}: expected ${PACK_SIZE} cards, got ${pack.cards.length}`);
  if (expectSample !== undefined && Boolean(pack.sample) !== expectSample) fail(`${name}: sample flag should be ${expectSample}`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(pack.date))) fail(`${name}: bad date ${pack.date}`);
  const legendary = pack.cards.filter((card) => card.rarity === 'legendary');
  if (legendary.length !== 1) fail(`${name}: expected exactly one Legendary, got ${legendary.length}`);
  if (!pack.cards.every((card) => RARITIES.includes(card.rarity))) fail(`${name}: unknown rarity in cards`);
  if (pack.cards.some((card) => card.rarity === 'legendary' && !card.isChase)) fail(`${name}: Legendary must be the chase card`);
  if (pack.cards.some((card) => card.isChase && card.rarity !== 'legendary')) fail(`${name}: chase card must be Legendary`);
  const maxVelocity = Math.max(...pack.cards.map((card) => card.starsPerDay));
  const last = pack.cards[pack.cards.length - 1];
  if (!last || last.rarity !== 'legendary' || last.starsPerDay !== maxVelocity) fail(`${name}: chase card must be last and fastest`);
  for (let i = 1; i < pack.cards.length; i += 1) {
    if (pack.cards[i].starsPerDay < pack.cards[i - 1].starsPerDay) fail(`${name}: cards are not in ascending reveal order`);
  }
  const ids = new Set(pack.cards.map((card) => String(card.id).toLowerCase()));
  if (ids.size !== pack.cards.length) fail(`${name}: duplicate cards in pack`);
  for (const card of pack.cards) {
    for (const field of ['id', 'repo', 'owner', 'name', 'description', 'url', 'createdAt', 'rarity']) {
      if (!card[field]) fail(`${name}: ${card.repo || '?'} missing ${field}`);
    }
    if (!(card.stars >= 0) || !(card.starsPerDay >= 0)) fail(`${name}: ${card.repo} has invalid numbers`);
  }
  if (!failures) pass(`${name}: ${pack.cards.length} cards · 1 Legendary (${legendary[0]?.repo})`);
}

async function readJson(relative) {
  const file = path.join(ROOT, relative);
  if (!existsSync(file)) return null;
  return JSON.parse(await readFile(file, 'utf8'));
}

const pack = await readJson('data/pack.json');
const sample = await readJson('data/sample-pack.json');
if (!pack) fail('data/pack.json missing');
else checkPack('data/pack.json', pack, { expectSample: false });
if (!sample) fail('data/sample-pack.json missing');
else checkPack('data/sample-pack.json', sample, { expectSample: true });

// 3. Local assets referenced from index.html exist.
const html = await readFile(path.join(ROOT, 'index.html'), 'utf8');
const refs = [...html.matchAll(/(?:href|src)="(\.\/[^"#?]+|assets\/[^"#?]+|src\/[^"#?]+|styles\.css)"/g)].map((m) => m[1]);
for (const ref of new Set(refs)) {
  if (!existsSync(path.join(ROOT, ref))) fail(`index.html references missing file: ${ref}`);
}
if (refs.length) pass(`index.html: ${new Set(refs).size} local references present`);

if (failures > 0) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nAll checks passed.');
