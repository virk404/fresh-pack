/**
 * Fresh Pack — trading-card renderer + 3D tilt/holo interactions.
 * Every string from the pack JSON is inserted with textContent (no innerHTML).
 */
import { RARITY } from './rarity.js';
import { ageLabel, formatLanguage, formatNumber, formatVelocity } from './format.js';
import { h, icon } from './dom.js';

const REDUCED_MOTION = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const FINE_POINTER = () => typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches;

function safeColor(value, fallback = '#8b949e') {
  const text = String(value ?? '').trim();
  if (/^#[0-9a-f]{3,8}$/i.test(text)) return text;
  if (/^hsl\(\s*\d{1,3}(\.\d+)?\s+\d{1,3}%\s+\d{1,3}%\s*\)$/i.test(text)) return text;
  return fallback;
}

function safeAvatarUrl(value) {
  const text = String(value ?? '').trim();
  if (!/^https:\/\//i.test(text)) return null;
  try {
    const url = new URL(text);
    if (!/(^|\.)githubusercontent\.com$/i.test(url.hostname)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function safeRepoUrl(value, repo) {
  const text = String(value ?? '').trim();
  if (/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/?$/i.test(text)) return text;
  return `https://github.com/${repo}`;
}

export function cardSummary(card, now = new Date()) {
  const label = RARITY[card.rarity]?.label ?? 'Common';
  return `${label} card: ${card.repo}, ${formatVelocity(card.starsPerDay)} stars per day, ${formatNumber(card.stars)} stars, ${formatLanguage(card.language)}, created ${ageLabel(card.createdAt, now)}`;
}

/**
 * 3D tilt + shine position on pointer move (desktop fine pointers only).
 * `listenEl` lets an overlay button drive the tilt while the card stays underneath.
 */
export function attachTilt(cardEl, strength = 1, listenEl = cardEl) {
  if (!cardEl || !listenEl || REDUCED_MOTION() || !FINE_POINTER()) return;
  let frame = 0;
  let pending = null;

  const apply = () => {
    frame = 0;
    if (!pending) return;
    const { px, py } = pending;
    pending = null;
    cardEl.style.setProperty('--tx', ((px - 0.5) * 2 * strength).toFixed(3));
    cardEl.style.setProperty('--ty', ((py - 0.5) * 2 * strength).toFixed(3));
    cardEl.style.setProperty('--mx', px.toFixed(3));
    cardEl.style.setProperty('--my', py.toFixed(3));
  };

  const onMove = (event) => {
    if (event.pointerType === 'touch') return;
    const rect = cardEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    pending = {
      px: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
      py: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)),
    };
    cardEl.classList.add('is-tilting');
    if (!frame) frame = requestAnimationFrame(apply);
  };

  const onLeave = () => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    pending = null;
    cardEl.classList.remove('is-tilting');
    for (const prop of ['--tx', '--ty', '--mx', '--my']) cardEl.style.removeProperty(prop);
  };

  listenEl.addEventListener('pointermove', onMove);
  listenEl.addEventListener('pointerleave', onLeave);
  listenEl.addEventListener('pointercancel', onLeave);
}

/**
 * Build a card element.
 * options: { now, tilt = true, duplicateCount = 0, index = null, total = null, decorative = false }
 */
export function createCard(card, options = {}) {
  const now = options.now ?? new Date();
  const rarity = RARITY[card.rarity] ? card.rarity : 'common';
  const rarityLabel = RARITY[rarity].label;
  const description = String(card.description ?? '').trim() || 'No description provided.';
  const repoUrl = safeRepoUrl(card.url, card.repo);
  const avatarUrl = safeAvatarUrl(card.avatarUrl);
  const languageColor = safeColor(card.languageColor);
  const age = ageLabel(card.createdAt, now);
  const dup = Number(options.duplicateCount) || 0;

  const root = h('article', {
    class: `card card--${rarity}`,
    'data-rarity': rarity,
    'data-repo': String(card.repo ?? ''),
    'data-url': repoUrl,
  });
  if (options.decorative) root.setAttribute('aria-hidden', 'true');
  else {
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', cardSummary(card, now));
  }

  // Backdrop layers: rarity glow, halftone dots, holo foil, pointer glare.
  root.appendChild(h('div', { class: 'card__bg', 'aria-hidden': 'true' }));
  root.appendChild(h('div', { class: 'card__holo', 'aria-hidden': 'true' }));
  root.appendChild(h('div', { class: 'card__glare', 'aria-hidden': 'true' }));

  // Top strip: set name + rarity badge.
  const badge = h('span', { class: 'card__rarity' }, icon('gem'), h('span', { text: rarityLabel }));
  root.appendChild(h('header', { class: 'card__top' },
    h('span', { class: 'card__set', text: 'Fresh Pack' }),
    badge,
  ));

  // Identity: avatar, @owner, repo name.
  const fallback = h('span', { class: 'card__avatar-fallback', 'aria-hidden': 'true' }, String(card.owner ?? '?').replace(/^[^a-z0-9]+/i, '').slice(0, 1).toUpperCase() || '?');
  const avatar = h('span', { class: 'card__avatar' }, fallback);
  if (avatarUrl) {
    const img = h('img', {
      class: 'card__avatar-img',
      src: avatarUrl,
      alt: '',
      loading: options.lazyAvatar === false ? 'eager' : 'lazy',
      decoding: 'async',
      referrerpolicy: 'no-referrer',
      draggable: 'false',
    });
    img.addEventListener('error', () => img.remove(), { once: true });
    img.addEventListener('load', () => avatar.classList.add('has-image'), { once: true });
    avatar.appendChild(img);
  }

  const ownerText = `@${String(card.owner ?? '').replace(/^@/, '')}`;
  const nameText = String(card.name ?? '');
  const longName = nameText.length > 15;
  const identity = h('div', { class: 'card__identity' },
    avatar,
    h('div', { class: 'card__names' },
      h('span', { class: 'card__owner', text: ownerText }),
      h('span', { class: `card__name${longName ? ' card__name--long' : ''}`, text: nameText, title: String(card.repo ?? '') }),
    ),
  );
  root.appendChild(identity);

  root.appendChild(h('p', { class: 'card__desc', text: description }));

  // Repo plate: the "this card opens a real repo" link strip.
  const repoPath = String(card.repo ?? '').replace(/^https?:\/\/github\.com\//i, '');
  const displayPath = repoPath.length > 34 ? `${repoPath.slice(0, 33)}…` : repoPath;
  root.appendChild(h('div', { class: 'card__plate' },
    h('span', { class: 'card__plate-path', text: `github.com/${displayPath}` }),
    icon('arrow-up-right'),
  ));

  // Stats block.
  const velocity = h('div', { class: 'card__velocity' },
    h('span', { class: 'card__velocity-num', text: formatVelocity(card.starsPerDay) }),
    h('span', { class: 'card__velocity-label', text: 'stars / day' }),
  );
  const metric = (label, value) => h('div', { class: 'card__metric' },
    h('span', { class: 'card__metric-label', text: label }),
    h('span', { class: 'card__metric-value', text: value }),
  );
  const stats = h('div', { class: 'card__stats' },
    velocity,
    h('div', { class: 'card__metrics' },
      metric('Stars', formatNumber(card.stars)),
      metric('Forks', formatNumber(card.forks)),
      metric('Created', age),
    ),
  );
  root.appendChild(stats);

  // Footer: language dot + name, card number or open hint.
  const lang = h('span', { class: 'card__lang' },
    h('i', { class: 'card__lang-dot', style: { background: languageColor } }),
    h('span', { text: formatLanguage(card.language) }),
  );
  let right;
  if (options.index !== null && options.index !== undefined && options.total) {
    right = h('span', { class: 'card__num', text: `NO. ${String(options.index + 1).padStart(2, '0')}/${String(options.total).padStart(2, '0')}` });
  } else {
    right = h('span', { class: 'card__num card__num--open' }, h('span', { text: 'Open' }), icon('arrow-up-right'));
  }
  root.appendChild(h('footer', { class: 'card__foot' }, lang, right));

  if (card.isChase && rarity === 'legendary') {
    root.appendChild(h('span', { class: 'card__ribbon' }, icon('spark'), h('span', { text: 'Chase card' })));
  }
  if (dup > 1) {
    root.appendChild(h('span', { class: 'card__dup', 'aria-label': `Collected ${dup} times`, text: `×${dup}` }));
  }

  if (options.tilt !== false) attachTilt(root);
  return root;
}

/**
 * A card wrapped in an accessible button hit-area (used in the pull spread and binder).
 * options: { onClick(card), labelPrefix = 'View', ...cardOptions }
 */
export function createCardSlot(card, options = {}) {
  const { onClick, labelPrefix = 'View', ...cardOptions } = options;
  const now = cardOptions.now ?? new Date();
  const summary = cardSummary(card, now);
  const button = h('button', {
    class: 'card-slot__hit',
    type: 'button',
    'aria-label': `${labelPrefix} — ${summary}`,
  });
  if (typeof onClick === 'function') button.addEventListener('click', () => onClick(card));
  const cardEl = createCard(card, { ...cardOptions, decorative: true, tilt: false });
  const slot = h('div', { class: 'card-slot' }, cardEl, button);
  if (cardOptions.tilt !== false) attachTilt(cardEl, 1, slot);
  return slot;
}
