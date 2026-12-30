/**
 * Fresh Pack — formatting helpers. Pure functions, shared by UI, tests and share card.
 */
import { RARITY, ageHoursSince } from './rarity.js';

export const SITE_URL = 'https://virk404.github.io/fresh-pack/';
export const REPO_URL = 'https://github.com/virk404/fresh-pack';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** YYYY-MM-DD in UTC. */
export function utcDateStr(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

export function isPackDateKey(key) {
  return DATE_RE.test(String(key));
}

export function formatNumber(value) {
  return new Intl.NumberFormat('en-US').format(Math.round(Number(value) || 0));
}

/** "+1,810" — velocity for display. */
export function formatVelocity(velocity) {
  return `+${formatNumber(velocity)}`;
}

/** "created 14h ago" style age label (returns just the "14h ago" part). */
export function formatAgeFromHours(hours) {
  const h = Number(hours);
  if (!Number.isFinite(h) || h < 0) return 'just now';
  if (h < 1) return `${Math.max(1, Math.round(h * 60))}m ago`;
  if (h < 48) return `${Math.round(h)}h ago`;
  const days = Math.round(h / 24);
  if (days < 60) return `${days}d ago`;
  return `${Math.round(days / 30)}mo ago`;
}

export function ageLabel(createdAt, now = new Date()) {
  return formatAgeFromHours(ageHoursSince(createdAt, now));
}

/** "Dec 30, 2026" or "Dec 30". */
export function formatPackDate(dateStr, { short = false } = {}) {
  const match = DATE_RE.test(String(dateStr)) ? String(dateStr).split('-').map(Number) : null;
  if (!match) return String(dateStr ?? '');
  const [year, month, day] = match;
  const monthName = MONTHS[month - 1] ?? '';
  return short ? `${monthName} ${day}` : `${monthName} ${day}, ${year}`;
}

export function formatLanguage(language) {
  return language ? String(language) : 'Plain text';
}

/** Next daily pack time: 00:10 UTC. */
export function nextPackAt(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now);
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 10, 0, 0);
  return new Date(next <= d.getTime() ? next + 24 * 3_600_000 : next);
}

export function msUntilNextPack(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now);
  return Math.max(0, nextPackAt(d).getTime() - d.getTime());
}

/** "05:42:18" */
export function formatCountdown(ms) {
  const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return [h, m, s].map((part) => String(part).padStart(2, '0')).join(':');
}

/** Copy-text for a pull. Line one is the classic brag; line two points at the app. */
export function shareText(card) {
  const label = RARITY[card.rarity]?.label ?? 'Common';
  return `I pulled a ${label}: ${card.repo} (${formatVelocity(card.starsPerDay)} stars/day)\nFresh Pack — today's fresh GitHub repos as collectible cards: ${SITE_URL}`;
}

/** "3x2" / "1x3" style compact stat for tight corners. */
export function compactCount(value) {
  const n = Number(value) || 0;
  if (n < 1000) return String(Math.round(n));
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0).replace(/\.0$/, '')}k`;
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}m`;
}
