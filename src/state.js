/**
 * Fresh Pack — browser state: opened packs, collection, duplicates, streak.
 * Pure functions with storage passed in, so everything here is testable in Node.
 */
import { bestCard, RARITIES } from './rarity.js';
import { isPackDateKey, utcDateStr } from './format.js';

export const STORAGE_KEY = 'freshpack.v1';
export const STATE_VERSION = 1;

export function createState() {
  return {
    version: STATE_VERSION,
    opened: {},
    collection: {},
    settings: { muted: false },
  };
}

export function normalizeState(raw) {
  const base = createState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const isMap = (value) => value && typeof value === 'object' && !Array.isArray(value);
  const opened = {};
  if (isMap(raw.opened)) {
    for (const [key, value] of Object.entries(raw.opened)) {
      if (value && typeof value === 'object') opened[key] = value;
    }
  }
  const collection = {};
  if (isMap(raw.collection)) {
    for (const [key, value] of Object.entries(raw.collection)) {
      if (value && typeof value === 'object' && value.card && typeof value.card === 'object') {
        const count = Math.max(1, Math.floor(Number(value.count) || 1));
        collection[key] = {
          card: value.card,
          count,
          firstPulledAt: value.firstPulledAt || null,
          lastPulledAt: value.lastPulledAt || null,
          pullDates: Array.isArray(value.pullDates) ? value.pullDates.filter((d) => typeof d === 'string') : [],
        };
      }
    }
  }
  return {
    version: STATE_VERSION,
    opened,
    collection,
    settings: { muted: Boolean(raw.settings && raw.settings.muted) },
  };
}

export function loadState(storage) {
  try {
    const text = storage.getItem(STORAGE_KEY);
    return text ? normalizeState(JSON.parse(text)) : createState();
  } catch {
    return createState();
  }
}

export function saveState(state, storage) {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

/** Opened packs are keyed by UTC date; sample packs get their own key so they never block a real pack. */
export function packKey(pack) {
  return pack && pack.sample ? `sample:${pack.date}` : String(pack && pack.date);
}

export function isPackOpened(state, pack) {
  return Boolean(state.opened[packKey(pack)]);
}

function snapshotCard(card) {
  return { ...card };
}

/**
 * Record opening today's pack:
 *   - marks the pack as opened (one per day per browser)
 *   - adds every card to the collection, bumping duplicate counts instead of duplicating entries
 * Returns { state, firstOpen, added: [{ card, count, isNew }] }.
 */
export function openPack(state, pack, now = new Date()) {
  const key = packKey(pack);
  if (state.opened[key]) return { state, firstOpen: false, added: [] };
  if (!pack || !Array.isArray(pack.cards) || pack.cards.length === 0) {
    throw new Error('openPack needs a pack with cards');
  }

  const openedAt = (now instanceof Date ? now : new Date(now)).toISOString();
  const best = bestCard(pack.cards);
  const added = [];

  for (const card of pack.cards) {
    const collectionKey = String(card.id).toLowerCase();
    const existing = state.collection[collectionKey];
    if (existing) {
      existing.count += 1;
      existing.card = snapshotCard(card);
      existing.lastPulledAt = openedAt;
      if (!existing.pullDates.includes(pack.date)) existing.pullDates.push(pack.date);
      added.push({ card, count: existing.count, isNew: false });
    } else {
      state.collection[collectionKey] = {
        card: snapshotCard(card),
        count: 1,
        firstPulledAt: openedAt,
        lastPulledAt: openedAt,
        pullDates: [pack.date],
      };
      added.push({ card, count: 1, isNew: true });
    }
  }

  state.opened[key] = {
    packDate: pack.date,
    sample: Boolean(pack.sample),
    openedAt,
    bestId: best ? best.id : null,
    cardIds: pack.cards.map((card) => card.id),
  };

  return { state, firstOpen: true, added };
}

const DAY_MS = 86_400_000;

/** Days since 1970-01-01 for a YYYY-MM-DD date string (UTC). */
export function dayNumber(dateStr) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  return Math.floor(Date.UTC(y, (m || 1) - 1, d || 1) / DAY_MS);
}

/** Today's UTC date string. */
export function todayStr(now = new Date()) {
  return utcDateStr(now);
}

/**
 * Streak = consecutive daily packs opened, counted on pack dates (UTC).
 * The current streak stays alive through today if yesterday's pack was opened and today's
 * is still waiting. Sample packs never count toward streaks.
 */
export function computeStreak(state, now = new Date()) {
  const opened = state && state.opened && typeof state.opened === 'object' ? state.opened : {};
  const dates = Object.keys(opened)
    .filter((key) => isPackDateKey(key))
    .sort();
  const set = new Set(dates);
  const today = todayStr(now);
  const todayNum = dayNumber(today);
  const yesterday = utcDateStr(new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1, Number(today.slice(8, 10)) - 1)));

  let current = 0;
  let cursor = set.has(today) ? todayNum : todayNum - 1;
  while (set.has(utcDateStr(new Date(cursor * DAY_MS)))) {
    current += 1;
    cursor -= 1;
  }

  let best = 0;
  let run = 0;
  let previous = null;
  for (const dateStr of dates) {
    const n = dayNumber(dateStr);
    run = previous !== null && n === previous + 1 ? run + 1 : 1;
    if (run > best) best = run;
    previous = n;
  }

  return {
    current,
    best: Math.max(best, current),
    openedToday: set.has(today),
    openedYesterday: set.has(yesterday),
    lastOpened: dates.length ? dates[dates.length - 1] : null,
    totalDays: dates.length,
  };
}

/** Aggregate binder stats: unique cards, total pulls, copies and unique cards per rarity. */
export function collectionStats(state) {
  const entries = Object.values((state && state.collection) || {});
  const copiesByRarity = Object.fromEntries(RARITIES.map((r) => [r, 0]));
  const uniqueByRarity = Object.fromEntries(RARITIES.map((r) => [r, 0]));
  let totalPulls = 0;
  for (const entry of entries) {
    const count = Math.max(1, Number(entry.count) || 1);
    const rarity = entry.card && RARITIES.includes(entry.card.rarity) ? entry.card.rarity : 'common';
    totalPulls += count;
    copiesByRarity[rarity] += count;
    uniqueByRarity[rarity] += 1;
  }
  return { unique: entries.length, totalPulls, copiesByRarity, uniqueByRarity };
}
