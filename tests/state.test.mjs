import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STORAGE_KEY,
  collectionStats,
  computeStreak,
  createState,
  isPackOpened,
  loadState,
  normalizeState,
  openPack,
  packKey,
  saveState,
} from '../src/state.js';
import {
  formatAgeFromHours,
  formatCountdown,
  formatPackDate,
  formatVelocity,
  msUntilNextPack,
  nextPackAt,
  shareText,
  utcDateStr,
} from '../src/format.js';

function makeCard(repo, rarity, velocity, extra = {}) {
  const [owner, name] = repo.split('/');
  return {
    id: repo,
    repo,
    owner,
    name,
    description: 'A fresh repo',
    url: `https://github.com/${repo}`,
    language: 'TypeScript',
    languageColor: '#3178c6',
    stars: Math.round(velocity * 2),
    forks: 3,
    createdAt: '2026-12-29T00:00:00Z',
    starsPerDay: velocity,
    rarity,
    isChase: rarity === 'legendary',
    ...extra,
  };
}

function makePack(date, cards, extra = {}) {
  return { date, sample: false, cards, ...extra };
}

const PACK_A = makePack('2026-12-29', [
  makeCard('a/one', 'common', 12),
  makeCard('b/two', 'rare', 90),
  makeCard('c/three', 'epic', 400),
  makeCard('d/four', 'epic', 500),
  makeCard('e/five', 'legendary', 900),
]);

const PACK_B = makePack('2026-12-30', [
  makeCard('a/one', 'common', 15),
  makeCard('f/six', 'rare', 80),
  makeCard('g/seven', 'rare', 120),
  makeCard('h/eight', 'epic', 350),
  makeCard('i/nine', 'legendary', 1200),
]);

test('openPack marks the pack opened and adds every card to the collection', () => {
  const state = createState();
  const result = openPack(state, PACK_A, new Date('2026-12-29T10:00:00Z'));
  assert.equal(result.firstOpen, true);
  assert.equal(result.added.length, 5);
  assert.ok(result.added.every((entry) => entry.isNew && entry.count === 1));
  assert.equal(isPackOpened(state, PACK_A), true);
  assert.equal(state.opened['2026-12-29'].bestId, 'e/five');
  assert.equal(Object.keys(state.collection).length, 5);
  assert.equal(state.collection['e/five'].count, 1);
});

test('a pack can only be opened once per day per browser', () => {
  const state = createState();
  openPack(state, PACK_A, new Date('2026-12-29T10:00:00Z'));
  const second = openPack(state, PACK_A, new Date('2026-12-29T18:00:00Z'));
  assert.equal(second.firstOpen, false);
  assert.deepEqual(second.added, []);
  assert.equal(state.collection['e/five'].count, 1);
});

test('duplicate pulls bump the count instead of adding a second card', () => {
  const state = createState();
  openPack(state, PACK_A, new Date('2026-12-29T10:00:00Z'));
  const result = openPack(state, PACK_B, new Date('2026-12-30T10:00:00Z'));
  assert.equal(result.firstOpen, true);
  assert.equal(Object.keys(state.collection).length, 9); // a/one repeated
  const duplicate = result.added.find((entry) => entry.card.repo === 'a/one');
  assert.equal(duplicate.isNew, false);
  assert.equal(duplicate.count, 2);
  assert.deepEqual(state.collection['a/one'].pullDates, ['2026-12-29', '2026-12-30']);
  // Refreshed snapshot from the latest pull.
  assert.equal(state.collection['a/one'].card.starsPerDay, 15);
  const stats = collectionStats(state);
  assert.equal(stats.unique, 9);
  assert.equal(stats.totalPulls, 10);
  assert.equal(stats.copiesByRarity.common, 2);
  assert.equal(stats.copiesByRarity.legendary, 2);
  assert.equal(stats.uniqueByRarity.legendary, 2);
  assert.equal(stats.uniqueByRarity.epic, 3);
});

test('the sample pack has its own key and never blocks or counts as the real daily pack', () => {
  const state = createState();
  const sample = { ...PACK_A, sample: true };
  assert.equal(packKey(sample), 'sample:2026-12-29');
  assert.equal(packKey(PACK_A), '2026-12-29');
  openPack(state, sample, new Date('2026-12-29T09:00:00Z'));
  assert.equal(isPackOpened(state, sample), true);
  assert.equal(isPackOpened(state, PACK_A), false);
  const real = openPack(state, PACK_A, new Date('2026-12-29T10:00:00Z'));
  assert.equal(real.firstOpen, true);
  const streak = computeStreak(state, new Date('2026-12-29T12:00:00Z'));
  assert.equal(streak.current, 1);
  assert.equal(streak.totalDays, 1);
});

test('computeStreak counts consecutive daily packs ending today', () => {
  const state = createState();
  for (const date of ['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30']) {
    state.opened[date] = { packDate: date };
  }
  const streak = computeStreak(state, new Date('2026-12-30T15:00:00Z'));
  assert.equal(streak.current, 4);
  assert.equal(streak.best, 4);
  assert.equal(streak.openedToday, true);
  assert.equal(streak.lastOpened, '2026-12-30');
});

test('the streak stays alive until the end of tomorrow if yesterday was opened', () => {
  const state = createState();
  state.opened['2026-12-28'] = {};
  state.opened['2026-12-29'] = {};
  const morning = computeStreak(state, new Date('2026-12-30T08:00:00Z'));
  assert.equal(morning.current, 2);
  assert.equal(morning.openedToday, false);

  // A full missed day breaks the current streak but keeps the best.
  const later = computeStreak(state, new Date('2026-12-31T08:00:00Z'));
  assert.equal(later.current, 0);
  assert.equal(later.best, 2);
});

test('computeStreak keeps the best run across gaps and month boundaries', () => {
  const state = createState();
  for (const date of ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-04']) {
    state.opened[date] = {};
  }
  const streak = computeStreak(state, new Date('2027-01-01T20:00:00Z'));
  assert.equal(streak.current, 5);
  assert.equal(streak.best, 5);

  const afterGap = computeStreak(state, new Date('2027-01-04T20:00:00Z'));
  assert.equal(afterGap.current, 1);
  assert.equal(afterGap.best, 5);

  const broken = computeStreak(state, new Date('2027-01-07T20:00:00Z'));
  assert.equal(broken.current, 0);
  assert.equal(broken.best, 5);
});

test('an empty state has no streak', () => {
  const streak = computeStreak(createState(), new Date('2026-12-30T12:00:00Z'));
  assert.equal(streak.current, 0);
  assert.equal(streak.best, 0);
  assert.equal(streak.lastOpened, null);
});

test('loadState / saveState survive missing, broken and hostile storage', () => {
  const memory = new Map();
  const storage = {
    getItem: (key) => (memory.has(key) ? memory.get(key) : null),
    setItem: (key, value) => memory.set(key, value),
  };
  assert.deepEqual(loadState(storage), createState());

  const state = createState();
  state.settings.muted = true;
  openPack(state, PACK_A, new Date('2026-12-29T10:00:00Z'));
  assert.equal(saveState(state, storage), true);
  const loaded = loadState(storage);
  assert.equal(loaded.settings.muted, true);
  assert.equal(loaded.collection['e/five'].count, 1);

  memory.set(STORAGE_KEY, '{not json');
  assert.deepEqual(loadState(storage), createState());

  const broken = normalizeState({ opened: 'nope', collection: { bad: 5, ok: { card: { id: 'x/y', rarity: 'rare' }, count: -3 } }, settings: null });
  assert.deepEqual(broken.opened, {});
  assert.equal(Object.keys(broken.collection).length, 1);
  assert.equal(broken.collection.ok.count, 1);
  assert.equal(broken.settings.muted, false);

  const throwing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('full'); } };
  assert.deepEqual(loadState(throwing), createState());
  assert.equal(saveState(createState(), throwing), false);
});

test('format helpers: velocity, age, dates, countdown and share text', () => {
  assert.equal(formatVelocity(212.4), '+212');
  assert.equal(formatVelocity(1810.3), '+1,810');
  assert.equal(formatAgeFromHours(14.2), '14h ago');
  assert.equal(formatAgeFromHours(0.4), '24m ago');
  assert.equal(formatAgeFromHours(47.6), '48h ago');
  assert.equal(formatAgeFromHours(50), '2d ago');
  assert.equal(formatAgeFromHours(24 * 75), '3mo ago');
  assert.equal(formatPackDate('2026-12-30'), 'Dec 30, 2026');
  assert.equal(formatPackDate('2026-12-30', { short: true }), 'Dec 30');
  assert.equal(formatPackDate('nonsense'), 'nonsense');
  assert.equal(formatCountdown(5 * 3_600_000 + 42 * 60_000 + 18_000), '05:42:18');
  assert.equal(formatCountdown(-5), '00:00:00');
  assert.equal(utcDateStr(new Date('2026-12-30T23:59:59Z')), '2026-12-30');
});

test('nextPackAt targets 00:10 UTC', () => {
  assert.equal(nextPackAt(new Date('2026-12-30T00:00:00Z')).toISOString(), '2026-12-30T00:10:00.000Z');
  assert.equal(nextPackAt(new Date('2026-12-30T00:09:59Z')).toISOString(), '2026-12-30T00:10:00.000Z');
  assert.equal(nextPackAt(new Date('2026-12-30T00:10:00Z')).toISOString(), '2026-12-31T00:10:00.000Z');
  assert.equal(nextPackAt(new Date('2026-12-30T23:59:00Z')).toISOString(), '2026-12-31T00:10:00.000Z');
  assert.equal(msUntilNextPack(new Date('2026-12-30T23:10:00Z')), 3_600_000);
});

test('shareText opens with the classic brag line', () => {
  const text = shareText(makeCard('owner/repo', 'legendary', 212.4));
  const lines = text.split('\n');
  assert.equal(lines[0], 'I pulled a Legendary: owner/repo (+212 stars/day)');
  assert.match(lines[1], /^Fresh Pack — today's fresh GitHub repos as collectible cards: https:\/\/virk404\.github\.io\/fresh-pack\/$/);
});
