import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  MIN_AGE_HOURS,
  PACK_SIZE,
  RANK_STRATA,
  RARITIES,
  ageHoursSince,
  assignRarities,
  bestCard,
  buildPackCards,
  rarityForVelocity,
  selectPack,
  starsPerDay,
} from '../src/rarity.js';

/** Build a synthetic normalized candidate. */
function candidate(index, overrides = {}) {
  const stars = overrides.stars ?? 1000 - index * 10;
  return {
    id: `owner${index}/repo${index}`,
    repo: `owner${index}/repo${index}`,
    owner: `owner${index}`,
    name: `repo${index}`,
    stars,
    forks: Math.floor(stars / 20),
    starsPerDay: overrides.starsPerDay ?? 1000 - index * 10,
    ...overrides,
  };
}

test('starsPerDay is stars per day with a 6h age floor', () => {
  assert.equal(starsPerDay(200, 24), 200);
  assert.equal(starsPerDay(100, 12), 200);
  assert.equal(starsPerDay(1, 1), 4); // 1 star in the 6h-floor window = 4/day
  assert.equal(starsPerDay(1000, 0.5), 4000);
  assert.equal(MIN_AGE_HOURS, 6);
  assert.equal(starsPerDay(123, 50), 59); // 123 / 50h * 24 = 59.04
  assert.equal(starsPerDay(10, 33), 7.3); // 7.272… rounded to one decimal
  assert.equal(starsPerDay(-50, 24), 0);
  assert.equal(starsPerDay(100, NaN), 400); // missing age falls back to the floor
});

test('ageHoursSince measures hours between creation and now', () => {
  const now = new Date('2026-12-30T12:00:00Z');
  assert.equal(ageHoursSince('2026-12-29T22:00:00Z', now), 14);
  assert.equal(ageHoursSince('2026-12-31T00:00:00Z', now), 0); // future dates clamp to 0
  assert.equal(ageHoursSince('not a date', now), 0);
});

test('rarityForVelocity uses the 75 and 300 stars/day thresholds', () => {
  assert.equal(rarityForVelocity(0), 'common');
  assert.equal(rarityForVelocity(74.9), 'common');
  assert.equal(rarityForVelocity(75), 'rare');
  assert.equal(rarityForVelocity(299.9), 'rare');
  assert.equal(rarityForVelocity(300), 'epic');
  assert.equal(rarityForVelocity(99999), 'epic'); // Legendary is reserved for the chase card
  assert.equal(rarityForVelocity(undefined), 'common');
});

test('selectPack samples the leaderboard strata: ranks 1, 4, 12, 28, 55', () => {
  const pool = Array.from({ length: 80 }, (_, i) => candidate(i));
  const picked = selectPack(pool);
  assert.equal(picked.length, PACK_SIZE);
  assert.deepEqual(
    picked.map((card) => card.repo),
    RANK_STRATA.map((rank) => `owner${rank - 1}/repo${rank - 1}`),
  );
  // Fastest first.
  assert.equal(picked[0].repo, 'owner0/repo0');
  // Input array is not mutated.
  assert.equal(pool[0].repo, 'owner0/repo0');
  assert.equal(pool[1].repo, 'owner1/repo1');
});

test('selectPack handles small pools by filling with the next fastest repos', () => {
  const pool = Array.from({ length: 6 }, (_, i) => candidate(i));
  const picked = selectPack(pool);
  assert.equal(picked.length, 5);
  assert.deepEqual(
    picked.map((card) => card.repo),
    ['owner0/repo0', 'owner3/repo3', 'owner1/repo1', 'owner2/repo2', 'owner4/repo4'],
  );
  assert.equal(selectPack([]).length, 0);
  assert.equal(selectPack(Array.from({ length: 3 }, (_, i) => candidate(i))).length, 3);
});

test('selectPack never picks the same owner twice when it can avoid it', () => {
  // Ranks 1 and 4 belong to the same owner; rank 12 also collides; the pool has plenty of others.
  const pool = Array.from({ length: 60 }, (_, i) => candidate(i));
  pool[3].owner = pool[0].owner; // rank 4 owner collision
  pool[11].owner = pool[0].owner; // rank 12 owner collision
  const picked = selectPack(pool);
  const owners = picked.map((card) => card.owner);
  assert.equal(new Set(owners).size, owners.length);
  assert.deepEqual(
    picked.map((card) => card.repo),
    ['owner0/repo0', 'owner4/repo4', 'owner12/repo12', 'owner27/repo27', 'owner54/repo54'],
  );
});

test('selectPack relaxes owner dedupe only when the pool has fewer than five owners', () => {
  const pool = Array.from({ length: 6 }, (_, i) => candidate(i, { owner: i < 5 ? 'same' : 'other', id: `o${i}/r${i}`, repo: `o${i}/r${i}` }));
  const picked = selectPack(pool);
  assert.equal(picked.length, 5);
  assert.equal(new Set(picked.map((card) => card.id)).size, 5);
});

test('assignRarities makes exactly one Legendary: the fastest card, revealed last', () => {
  const cards = [
    candidate(0, { starsPerDay: 120 }),  // rare
    candidate(1, { starsPerDay: 1500 }), // fastest → Legendary
    candidate(2, { starsPerDay: 40 }),   // common
    candidate(3, { starsPerDay: 420 }),  // epic
    candidate(4, { starsPerDay: 90 }),   // rare
  ];
  const graded = assignRarities(cards);
  assert.deepEqual(graded.map((card) => card.rarity), ['common', 'rare', 'rare', 'epic', 'legendary']);
  assert.deepEqual(graded.map((card) => card.starsPerDay), [40, 90, 120, 420, 1500]);
  assert.equal(graded.filter((card) => card.rarity === 'legendary').length, 1);
  assert.equal(graded.filter((card) => card.isChase).length, 1);
  assert.equal(graded.at(-1).isChase, true);
  assert.equal(graded.at(-1).starsPerDay, 1500);
  assert.equal(graded[0].isChase, false);
  // Input untouched.
  assert.equal(cards[0].rarity, undefined);
});

test('only the chase card can be Legendary, even when several cards clear the Epic bar', () => {
  const cards = [1000, 900, 800, 700, 600].map((v, i) => candidate(i, { starsPerDay: v }));
  const graded = assignRarities(cards);
  assert.equal(graded.filter((card) => card.rarity === 'legendary').length, 1);
  assert.deepEqual(graded.map((card) => card.rarity), ['epic', 'epic', 'epic', 'epic', 'legendary']);
});

test('assignRarities breaks velocity ties by stars, then repo name', () => {
  const cards = [
    candidate(0, { id: 'b/tie', repo: 'b/tie', stars: 100, starsPerDay: 200 }),
    candidate(1, { id: 'a/tie', repo: 'a/tie', stars: 100, starsPerDay: 200 }),
    candidate(2, { id: 'c/strong', repo: 'c/strong', stars: 150, starsPerDay: 200 }),
  ];
  const graded = assignRarities(cards);
  assert.deepEqual(graded.map((card) => card.repo), ['a/tie', 'b/tie', 'c/strong']);
  assert.equal(graded.at(-1).rarity, 'legendary');
  assert.equal(graded.at(-1).repo, 'c/strong');
});

test('buildPackCards picks and grades a pack end to end', () => {
  const pool = Array.from({ length: 70 }, (_, i) => {
    const velocity = 2000 / (i + 1);
    return candidate(i, { starsPerDay: velocity, stars: Math.round(velocity * 1.5) });
  });
  const pack = buildPackCards(pool);
  assert.equal(pack.length, 5);
  assert.equal(pack.at(-1).rarity, 'legendary');
  assert.equal(pack.at(-1).repo, 'owner0/repo0');
  assert.equal(pack.filter((card) => card.rarity === 'legendary').length, 1);
  // Reveal order is ascending velocity, so the four contenders appear slowest first.
  const expectedOthers = [54, 27, 11, 3].map((i) => rarityForVelocity(pool[i].starsPerDay));
  assert.deepEqual(pack.slice(0, 4).map((card) => card.rarity), expectedOthers);
});

test('bestCard returns the rarest card, then the fastest', () => {
  const pack = assignRarities([candidate(0, { starsPerDay: 50 }), candidate(1, { starsPerDay: 900 }), candidate(2, { starsPerDay: 120 })]);
  assert.equal(bestCard(pack).rarity, 'legendary');
  assert.equal(bestCard(pack).repo, 'owner1/repo1');
  assert.equal(bestCard([]), null);
});

test('the bundled sample pack obeys every pack invariant', async () => {
  const raw = await readFile(new URL('../data/sample-pack.json', import.meta.url), 'utf8');
  const pack = JSON.parse(raw);
  assert.equal(pack.sample, true);
  assert.equal(pack.cards.length, PACK_SIZE);
  assert.equal(pack.cards.filter((card) => card.rarity === 'legendary').length, 1);
  const last = pack.cards.at(-1);
  assert.equal(last.rarity, 'legendary');
  assert.equal(last.isChase, true);
  for (let i = 0; i < pack.cards.length; i += 1) {
    const card = pack.cards[i];
    assert.ok(RARITIES.includes(card.rarity));
    if (i > 0) assert.ok(card.starsPerDay >= pack.cards[i - 1].starsPerDay, 'ascending reveal order');
    if (card.rarity !== 'legendary') assert.equal(card.rarity, rarityForVelocity(card.starsPerDay));
    assert.equal(card.isChase, card.rarity === 'legendary');
    assert.match(card.repo, /^[\w.-]+\/[\w.-]+$/);
    assert.match(card.url, /^https:\/\/github\.com\//);
  }
  assert.equal(new Set(pack.cards.map((card) => card.owner.toLowerCase())).size, PACK_SIZE);
});
