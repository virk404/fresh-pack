#!/usr/bin/env node
/**
 * Fresh Pack — daily pack generator.
 *
 * Queries the GitHub search API for repos created in the last 72 hours (falling back to
 * 7 days if the pool is too small), scores them by star velocity, picks five and grades them.
 *
 *   node scripts/generate-pack.mjs            → writes data/pack.json + data/packs/<date>.json
 *   node scripts/generate-pack.mjs --sample   → writes data/sample-pack.json (bundled fallback)
 *   node scripts/generate-pack.mjs --dry-run  → prints the pack, writes nothing
 *   node scripts/generate-pack.mjs --force    → regenerate even if today's pack already exists
 *
 * Env:
 *   GITHUB_TOKEN  optional; raises rate limits and is supplied automatically in GitHub Actions
 *   PACK_NOW      optional ISO timestamp to pin "now" (reproducible runs / tests)
 *   PACK_PRINT    "1" to print the generated pack summary
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_WINDOW_HOURS,
  FALLBACK_WINDOW_HOURS,
  PACK_SIZE,
  RANK_STRATA,
  ageHoursSince,
  assignRarities,
  selectPack,
  starsPerDay,
} from '../src/rarity.js';
import { languageColor } from './language-colors.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = path.join(ROOT, 'data');
const API = process.env.GITHUB_API_URL || 'https://api.github.com';

const args = new Set(process.argv.slice(2));
const SAMPLE = args.has('--sample');
const DRY_RUN = args.has('--dry-run');
const FORCE = args.has('--force');

/** Today's live pack date, if data/pack.json already exists. Keeps manual re-runs idempotent. */
async function existingPackDate() {
  try {
    const existing = JSON.parse(await readFile(path.join(DATA_DIR, 'pack.json'), 'utf8'));
    return typeof existing?.date === 'string' ? existing.date : null;
  } catch {
    return null;
  }
}

function nowFromEnv() {
  if (!process.env.PACK_NOW) return new Date();
  const pinned = new Date(process.env.PACK_NOW);
  if (Number.isNaN(pinned.getTime())) throw new Error(`PACK_NOW is not a valid date: ${process.env.PACK_NOW}`);
  return pinned;
}

function cleanText(value, max = 180) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}

function safeHomepage(value) {
  const raw = String(value ?? '').trim();
  if (!/^https?:\/\//i.test(raw)) return null;
  try {
    return new URL(raw).toString();
  } catch {
    return null;
  }
}

/** Words that show up in scam / cracked-software / bot-farm repos, not in projects we want on a card. */
const JUNK_PATTERN = /\b(gta[ -]?6|keygen|torrent|nulled|warez|aimbot|robux|v-?bucks|wallet drainer|free download|cracked version|pre-?activated|mod menu|cheat (engine|menu))\b/i;

/** Quality gates: a card has to be a real, described, licensed project with signs of real interest. */
export function isEligibleRepo(repo) {
  if (!repo || repo.fork || repo.archived || repo.disabled) return false;
  if (!repo.owner || !repo.owner.login || !repo.name) return false;
  const description = String(repo.description ?? '').trim();
  if (description.length < 10) return false;
  if ((Number(repo.stargazers_count) || 0) < 5) return false;
  // A real burst of interest almost always comes with at least one fork; this also filters
  // out brand-new repos that only look fast because of the age floor.
  if ((Number(repo.forks_count) || 0) < 1) return false;
  // Open source with a detectable license only — a simple, honest quality bar.
  if (!repo.license || !repo.license.key) return false;
  if (JUNK_PATTERN.test(`${repo.full_name} ${description}`)) return false;
  return true;
}

/** Turn a GitHub search item into the card fields the app renders. */
export function normalizeRepo(repo, now) {
  const stars = Number(repo.stargazers_count) || 0;
  const forks = Number(repo.forks_count) || 0;
  const createdAt = repo.created_at;
  const ageHours = ageHoursSince(createdAt, now);
  const language = repo.language || null;
  const avatarBase = String(repo.owner?.avatar_url || '').split('?')[0];
  return {
    id: repo.full_name,
    repo: repo.full_name,
    owner: repo.owner.login,
    name: repo.name,
    ownerUrl: repo.owner.html_url || `https://github.com/${repo.owner.login}`,
    avatarUrl: avatarBase ? `${avatarBase}?v=4&s=160` : null,
    description: cleanText(repo.description),
    url: repo.html_url || `https://github.com/${repo.full_name}`,
    homepage: safeHomepage(repo.homepage),
    language,
    languageColor: languageColor(language),
    stars,
    forks,
    createdAt,
    pushedAt: repo.pushed_at || null,
    ageHours: Math.round(ageHours * 10) / 10,
    starsPerDay: starsPerDay(stars, ageHours),
  };
}

async function searchFreshRepos(since, headers) {
  const query = `created:>=${since.toISOString().replace(/\.\d{3}Z$/, 'Z')} fork:false archived:false`;
  const params = new URLSearchParams({ q: query, sort: 'stars', order: 'desc', per_page: '100' });
  const response = await fetch(`${API}/search/repositories?${params}`, { headers });
  if (!response.ok) {
    const remaining = response.headers.get('x-ratelimit-remaining');
    const reset = response.headers.get('x-ratelimit-reset');
    const resetHint = reset ? ` (resets ${new Date(Number(reset) * 1000).toISOString()})` : '';
    throw new Error(`GitHub search failed: HTTP ${response.status}${remaining !== null ? `, ${remaining} left` : ''}${resetHint}`);
  }
  const body = await response.json();
  return Array.isArray(body.items) ? body.items : [];
}

function headers() {
  const result = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'fresh-pack-generator',
  };
  if (process.env.GITHUB_TOKEN) result.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  return result;
}

/**
 * Fetch → filter → normalize → pick → grade. Tries the 72h window first, widens to 7 days
 * only when the fresh pool cannot fill a pack.
 */
export async function generatePack({ now, sample = false } = {}) {
  const at = now instanceof Date ? now : new Date(now ?? Date.now());
  const date = at.toISOString().slice(0, 10);
  let windowHours = DEFAULT_WINDOW_HOURS;
  let pool = [];

  for (const hours of [DEFAULT_WINDOW_HOURS, FALLBACK_WINDOW_HOURS]) {
    windowHours = hours;
    const since = new Date(at.getTime() - hours * 3_600_000);
    const items = await searchFreshRepos(since, headers());
    const seen = new Set();
    pool = items
      .filter(isEligibleRepo)
      .map((repo) => normalizeRepo(repo, at))
      .filter((card) => {
        const key = card.id.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    if (pool.length >= PACK_SIZE) break;
  }

  if (pool.length < PACK_SIZE) {
    throw new Error(`Only ${pool.length} eligible fresh repos found in the last ${windowHours}h — need ${PACK_SIZE}.`);
  }

  const cards = assignRarities(selectPack(pool, PACK_SIZE));
  return {
    version: 1,
    date,
    generatedAt: at.toISOString(),
    windowHours,
    sample: Boolean(sample),
    source: 'github-search',
    generatedBy: sample ? 'scripts/generate-pack.mjs --sample' : 'scripts/generate-pack.mjs',
    selection: {
      poolSize: pool.length,
      strata: [...RANK_STRATA],
      rule: 'fastest fresh repo + four contenders from deeper in the top 55 by star velocity',
    },
    cards,
  };
}

function summarize(pack) {
  const lines = [
    `Fresh Pack · ${pack.date}${pack.sample ? ' (sample)' : ''} · window ${pack.windowHours}h · pool ${pack.selection.poolSize}`,
    ...pack.cards.map((card, index) =>
      `  ${index + 1}. [${card.rarity}${card.isChase ? ', chase' : ''}] ${card.repo} — ${card.stars}★ · ${card.starsPerDay}/day · ${card.language ?? 'no language'} · created ${card.ageHours}h ago`),
  ];
  return lines.join('\n');
}

async function writeJson(file, value) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

async function main() {
  const now = nowFromEnv();
  const today = now.toISOString().slice(0, 10);

  // One pack per UTC day: scheduled runs and manual dispatches on the same day are no-ops.
  if (!SAMPLE && !DRY_RUN && !FORCE && (await existingPackDate()) === today) {
    console.log(`data/pack.json already holds the ${today} pack — nothing to do (use --force to regenerate).`);
    return;
  }

  const pack = await generatePack({ now, sample: SAMPLE });
  const summary = summarize(pack);

  if (DRY_RUN) {
    console.log(`${summary}\n(dry run — nothing written)`);
    return;
  }

  if (SAMPLE) {
    await writeJson(path.join(DATA_DIR, 'sample-pack.json'), pack);
    console.log(`${summary}\n→ data/sample-pack.json`);
    return;
  }

  await writeJson(path.join(DATA_DIR, 'pack.json'), pack);
  await writeJson(path.join(DATA_DIR, 'packs', `${pack.date}.json`), pack);
  console.log(`${summary}\n→ data/pack.json\n→ data/packs/${pack.date}.json`);
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  main().catch((error) => {
    console.error(`generate-pack failed: ${error.message}`);
    process.exitCode = 1;
  });
}
