/**
 * Fresh Pack — pack selection and rarity rules.
 *
 * Pure ES module shared by the browser app, the daily GitHub Action and the tests.
 * No DOM, no Node APIs, no dependencies.
 *
 * Rarity rules:
 *   - Legendary: the fastest-growing card in the pack (the chase card). Exactly one per pack.
 *   - Epic:      other cards at or above 300 stars/day.
 *   - Rare:      other cards at or above 75 stars/day.
 *   - Common:    everything else.
 *
 * Velocity is stars per day since the repo was created, with a 6-hour age floor so a
 * three-hour-old repo cannot run away with the leaderboard.
 */

export const RARITIES = Object.freeze(['common', 'rare', 'epic', 'legendary']);

export const RARITY = Object.freeze({
  common: Object.freeze({ label: 'Common', rank: 1, threshold: 0 }),
  rare: Object.freeze({ label: 'Rare', rank: 2, threshold: 75 }),
  epic: Object.freeze({ label: 'Epic', rank: 3, threshold: 300 }),
  legendary: Object.freeze({ label: 'Legendary', rank: 4, threshold: null }),
});

export const PACK_SIZE = 5;
export const MIN_AGE_HOURS = 6;
export const DEFAULT_WINDOW_HOURS = 72;
export const FALLBACK_WINDOW_HOURS = 168;

/**
 * 1-indexed ranks sampled from the velocity-sorted leaderboard of fresh repos:
 * the fastest repo (1) plus four contenders from deeper in the top 60.
 * Spreading the picks keeps every pack a mix of rarities instead of five near-identical top-5 repos.
 */
export const RANK_STRATA = Object.freeze([1, 4, 12, 28, 55]);

/** Hours between `createdAt` and `now` (never negative). */
export function ageHoursSince(createdAt, now = new Date()) {
  const created = new Date(createdAt).getTime();
  const current = now instanceof Date ? now.getTime() : new Date(now).getTime();
  if (!Number.isFinite(created) || !Number.isFinite(current)) return 0;
  return Math.max(0, (current - created) / 3_600_000);
}

/** Stars per day since creation, with a floor on the age and one decimal of precision. */
export function starsPerDay(stars, ageHours) {
  const count = Math.max(0, Number(stars) || 0);
  const hours = Math.max(MIN_AGE_HOURS, Number(ageHours) || 0);
  return Math.round((count / hours) * 24 * 10) / 10;
}

/** Rarity tier for a velocity, before the "one Legendary per pack" chase rule is applied. */
export function rarityForVelocity(velocity) {
  const v = Number(velocity) || 0;
  if (v >= RARITY.epic.threshold) return 'epic';
  if (v >= RARITY.rare.threshold) return 'rare';
  return 'common';
}

function idKey(card) {
  return String(card.id ?? `${card.owner}/${card.name}`).toLowerCase();
}

function ownerKey(card) {
  return String(card.owner ?? card.repo ?? card.id ?? '').toLowerCase();
}

/** Fastest first. Ties fall back to total stars, then repo name for determinism. */
export function compareFastest(a, b) {
  return (
    (b.starsPerDay - a.starsPerDay) ||
    (b.stars - a.stars) ||
    String(a.repo ?? a.id).localeCompare(String(b.repo ?? b.id))
  );
}

/**
 * Pick a pack from normalized candidate cards (each needs id, owner, stars, starsPerDay).
 * Returns cards fastest-first, never two from the same owner unless the pool forces it.
 */
export function selectPack(candidates, size = PACK_SIZE) {
  const pool = (Array.isArray(candidates) ? candidates : [])
    .filter((card) => card && card.id && Number.isFinite(card.starsPerDay))
    .sort(compareFastest);

  const chosen = [];
  const usedIds = new Set();
  const usedOwners = new Set();

  const take = (index, { ignoreOwner = false } = {}) => {
    const card = pool[index];
    if (!card || chosen.length >= size) return false;
    if (usedIds.has(idKey(card))) return false;
    if (!ignoreOwner && usedOwners.has(ownerKey(card))) return false;
    usedIds.add(idKey(card));
    usedOwners.add(ownerKey(card));
    chosen.push(card);
    return true;
  };

  // Pass 1: the leaderboard strata (1st, 4th, 12th, 28th, 55th fastest).
  for (const rank of RANK_STRATA) {
    if (chosen.length >= size) break;
    let index = Math.max(0, rank - 1);
    while (index < pool.length && (usedIds.has(idKey(pool[index])) || usedOwners.has(ownerKey(pool[index])))) {
      index += 1;
    }
    take(index);
  }

  // Pass 2: small pools — fill the remaining slots with the next fastest unused repos.
  for (let index = 0; index < pool.length && chosen.length < size; index += 1) {
    take(index);
  }

  // Pass 3: only if there are not enough distinct owners, allow a repeated owner.
  for (let index = 0; index < pool.length && chosen.length < size; index += 1) {
    take(index, { ignoreOwner: true });
  }

  return chosen;
}

/**
 * Apply rarity rules and return the cards in reveal order: slowest first, chase card last.
 * The highest-velocity card is always the single Legendary; nobody else can be Legendary.
 */
export function assignRarities(cards) {
  const ordered = [...(cards || [])]
    .filter((card) => card && Number.isFinite(card.starsPerDay))
    .sort((a, b) => (a.starsPerDay - b.starsPerDay) || (a.stars - b.stars) || String(a.repo ?? a.id).localeCompare(String(b.repo ?? b.id)));

  return ordered.map((card, index) => {
    const isChase = index === ordered.length - 1;
    return {
      ...card,
      rarity: isChase ? 'legendary' : rarityForVelocity(card.starsPerDay),
      isChase,
    };
  });
}

/** Select and grade a full pack. The last card is always the chase Legendary. */
export function buildPackCards(candidates, { size = PACK_SIZE } = {}) {
  return assignRarities(selectPack(candidates, size));
}

/** The best card in a set: rarest wins, then velocity, then stars. */
export function bestCard(cards) {
  let best = null;
  for (const card of cards || []) {
    if (!card) continue;
    if (!best) { best = card; continue; }
    const rank = RARITY[card.rarity]?.rank ?? 0;
    const bestRank = RARITY[best.rarity]?.rank ?? 0;
    if (
      rank > bestRank ||
      (rank === bestRank && card.starsPerDay > best.starsPerDay) ||
      (rank === bestRank && card.starsPerDay === best.starsPerDay && card.stars > best.stars)
    ) {
      best = card;
    }
  }
  return best;
}
