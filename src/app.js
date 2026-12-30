/**
 * Fresh Pack — app controller.
 * Loads today's pack JSON, renders the sealed pack / reveal / pull spread / binder,
 * keeps the collection in localStorage, and wires the share card + sound + modals.
 */
import { RARITY, RARITIES, bestCard } from './rarity.js';
import {
  STORAGE_KEY,
  collectionStats,
  computeStreak,
  isPackOpened,
  loadState,
  openPack,
  saveState,
} from './state.js';
import {
  ageLabel,
  formatCountdown,
  formatLanguage,
  formatNumber,
  formatPackDate,
  formatVelocity,
  nextPackAt,
  shareText,
  utcDateStr,
} from './format.js';
import { h, icon, clear } from './dom.js';
import { createCard, createCardSlot } from './card.js';
import { createSound } from './audio.js';
import { launchConfetti } from './confetti.js';
import { canvasToBlob, copyText, downloadBlob, filenameForShare, renderShareCard } from './share.js';

/* ────────────────────────────── constants ────────────────────────────── */

const RARITY_HEX = {
  common: '#a9b8ac',
  rare: '#5ac8ff',
  epic: '#ff64a6',
  legendary: '#ffc63f',
};
const RARITY_RGB = {
  common: '169, 184, 172',
  rare: '90, 200, 255',
  epic: '255, 100, 166',
  legendary: '255, 198, 63',
};
const RARITY_RANK = { common: 1, rare: 2, epic: 3, legendary: 4 };
const REVEAL_LEDE = "Five brand-new GitHub repos that are already stacking stars fast. Rip the pack, keep the best card, and come back tomorrow for five more.";
const REVEAL_LEDE_OPENED = "Today's pull is locked in. Replay the reveal, share your best card, or come back when the countdown hits zero for five fresh repos.";
const SAMPLE_LEDE = "This is the bundled sample pack: five brand-new GitHub repos that were stacking stars fast when it was generated. Rip it open to try the reveal — it never touches your streak.";
const SAMPLE_LEDE_OPENED = 'Sample pack opened. Replay the reveal as often as you like — the real daily drop is still waiting below.';
const FINE_POINTER = () => typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches;

const $ = (id) => document.getElementById(id);
const reduced = () => (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);

/* ────────────────────────────── state ────────────────────────────── */

const params = new URLSearchParams(location.search);
const DEV = params.get('dev') === '1';
const FORCE_SAMPLE = params.get('pack') === 'sample';

const storage = (() => {
  try {
    const ls = window.localStorage;
    const probe = '__freshpack_probe__';
    ls.setItem(probe, '1');
    ls.removeItem(probe);
    return ls;
  } catch {
    return { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  }
})();

let state = loadState(storage);
const sound = createSound(state.settings.muted);

let pack = null;
let fallbackSample = false;
let waitingForFresh = false;
let waitingTimer = 0;
let refreshing = false;
let boundary = nextPackAt().getTime();
let binderFilter = 'all';
let activeView = 'today';
let toastTimer = 0;

/* ────────────────────────────── small helpers ────────────────────────────── */

function showToast(message, ms = 2300) {
  const toast = $('toast');
  if (!toast) return;
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.add('is-visible');
  toastTimer = setTimeout(() => toast.classList.remove('is-visible'), ms);
}

function safeGithubUrl(value, repo) {
  const text = String(value ?? '').trim();
  if (/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/?$/i.test(text)) return text;
  return `https://github.com/${String(repo ?? '').replace(/[^\w.-]/g, '')}`;
}

function isPackDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value ?? ''));
}

function createPackArt(source) {
  const template = $('tpl-pack');
  const node = template.content.firstElementChild.cloneNode(true);
  const dateLabel = isPackDate(source.date) ? formatPackDate(source.date, { short: true }) : String(source.date ?? '');
  const dateNode = node.querySelector('[data-pack-date]');
  if (dateNode) dateNode.textContent = dateLabel;
  const lotNode = node.querySelector('[data-pack-lot]');
  if (lotNode) lotNode.textContent = String(source.date ?? '').replace(/\D/g, '').slice(-4) || '0000';
  return node;
}

function getFocusable(container) {
  return [...container.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
    .filter((el) => !el.hidden && !el.closest('[hidden]') && el.getClientRects().length > 0);
}

function trapFocus(container, event) {
  const items = getFocusable(container);
  if (!items.length) {
    event.preventDefault();
    return;
  }
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  if (event.shiftKey) {
    if (active === first || !container.contains(active)) {
      event.preventDefault();
      last.focus();
    }
  } else if (active === last || !container.contains(active)) {
    event.preventDefault();
    first.focus();
  }
}

/* ────────────────────────────── chrome (header, notes, dev bar) ────────────────────────────── */

function renderChrome() {
  const stats = collectionStats(state);
  const streak = computeStreak(state);

  $('tabBinderCount').textContent = String(stats.unique);

  const headerStreak = $('headerStreak');
  $('headerStreakCount').textContent = String(streak.current);
  headerStreak.classList.toggle('is-zero', streak.current === 0);
  headerStreak.classList.toggle('is-hot', streak.current >= 3);
  headerStreak.title = streak.current
    ? `${streak.current}-day streak · personal best ${streak.best}`
    : 'No active streak — open a daily pack to start one';

  const sampleNote = $('sampleNote');
  const showSampleNote = Boolean(pack && pack.sample);
  sampleNote.hidden = !showSampleNote;
  if (showSampleNote) {
    $('sampleNoteText').textContent = fallbackSample
      ? "Live pack unavailable right now — previewing the bundled sample pack. It never blocks or counts toward your real streak."
      : 'Sample pack preview. It is saved separately and never blocks or counts toward your real streak.';
    const link = $('sampleLiveLink');
    link.href = `./${DEV ? '?dev=1' : ''}`;
    link.textContent = FORCE_SAMPLE ? 'Load live pack' : 'Retry live pack';
  }

  const soundToggle = $('soundToggle');
  soundToggle.classList.toggle('is-muted', sound.muted);
  soundToggle.setAttribute('aria-pressed', String(sound.muted));
  soundToggle.setAttribute('aria-label', sound.muted ? 'Unmute sound' : 'Mute sound');

  if (DEV) {
    const opened = pack ? isPackOpened(state, pack) : false;
    $('devbar').hidden = false;
    $('devbarText').textContent = `${pack ? (pack.sample ? 'sample' : 'live') : 'no pack'} · ${pack?.date ?? '—'} · ${opened ? 'opened' : 'sealed'}`;
    $('devLiveLink').href = '?dev=1';
    $('devSampleLink').href = '?dev=1&pack=sample';
  }
}

/* ────────────────────────────── hero: sealed pack + opened pull scenes ────────────────────────────── */

function buildPackScene(source) {
  const scene = h('div', { class: 'pack-scene' });
  scene.append(
    h('span', { class: 'pack-scene__word', 'aria-hidden': 'true', text: 'fresh' }),
    h('span', { class: 'pack-scene__halo', 'aria-hidden': 'true' }),
    h('span', { class: 'back-sheet pack-scene__back pack-scene__back--left', 'aria-hidden': 'true' }),
    h('span', { class: 'back-sheet pack-scene__back pack-scene__back--right', 'aria-hidden': 'true' }),
  );

  const which = source.sample ? 'the sample pack' : source.date < utcDateStr() ? 'the latest pack' : "today's pack";
  const packBtn = h('button', {
    class: 'pack-btn',
    type: 'button',
    'aria-label': `Tear open ${which} — 5 fresh GitHub repos, one Legendary inside`,
  });
  packBtn.appendChild(createPackArt(source));
  packBtn.addEventListener('click', () => {
    sound.click();
    startOpening();
  });
  scene.appendChild(packBtn);

  scene.append(
    h('span', { class: 'scene-stamp scene-stamp--a', 'aria-hidden': 'true', text: '5 new repos' }),
    h('span', { class: 'scene-stamp scene-stamp--b', 'aria-hidden': 'true' }, icon('spark'), h('span', { text: '1 legendary inside' })),
  );
  return scene;
}

function buildPullScene(source) {
  const best = bestCard(source.cards);
  if (!best) return h('div');
  const rarity = RARITY[best.rarity] ? best.rarity : 'common';
  const scene = h('div', {
    class: 'pull-scene',
    style: { '--scene-glow': `rgba(${RARITY_RGB[rarity]}, 0.42)` },
  });
  scene.appendChild(h('span', { class: 'pull-scene__halo', 'aria-hidden': 'true' }));

  const fan = h('div', { class: 'pull-scene__fan', 'aria-hidden': 'true' });
  for (let i = 1; i <= 4; i += 1) fan.appendChild(h('span', { class: `back-sheet pull-scene__card pull-scene__card--l${i}` }));
  scene.appendChild(fan);

  const hero = h('div', { class: 'pull-scene__hero' }, createCard(best, { decorative: true, tilt: true }));
  scene.appendChild(hero);
  scene.appendChild(h('span', { class: 'pull-scene__stamp', 'aria-hidden': 'true', text: `Best pull · ${RARITY[rarity].label}` }));
  return scene;
}

/* ────────────────────────────── result: today's pull spread ────────────────────────────── */

function renderResult(source) {
  const best = bestCard(source.cards);
  const container = $('todayResult');
  if (!best) {
    container.hidden = true;
    clear(container);
    return;
  }
  const rarity = RARITY[best.rarity] ? best.rarity : 'common';
  const others = source.cards
    .filter((card) => card !== best && card.id !== best.id)
    .sort((a, b) => (RARITY_RANK[b.rarity] || 0) - (RARITY_RANK[a.rarity] || 0) || b.starsPerDay - a.starsPerDay);
  const streak = computeStreak(state);
  const stats = collectionStats(state);

  const newCount = source.cards.filter((card) => (state.collection[String(card.id).toLowerCase()]?.count ?? 1) <= 1).length;
  const dupeCount = source.cards.length - newCount;
  let dupeNode;
  if (newCount && dupeCount) {
    dupeNode = h('p', { class: 'spread__dupe-note' }, h('b', { text: `${newCount} new` }), ` cards added to your binder · ${dupeCount} duplicate${dupeCount === 1 ? '' : 's'} stacked.`);
  } else if (dupeCount) {
    dupeNode = h('p', { class: 'spread__dupe-note' }, 'All five were pulls you already own — ', h('b', { text: 'stacked as duplicates.' }));
  } else {
    dupeNode = h('p', { class: 'spread__dupe-note' }, h('b', { text: `${newCount} new cards` }), ' added to your binder.');
  }

  const shareBtn = h('button', { class: 'btn btn--primary', type: 'button' }, icon('share'), h('span', { text: 'Share my pull' }));
  shareBtn.addEventListener('click', () => {
    sound.click();
    openShareModal(best);
  });
  const copyBtn = h('button', { class: 'btn btn--ghost', type: 'button' }, icon('copy'), h('span', { text: 'Copy brag text' }));
  copyBtn.addEventListener('click', async () => {
    sound.click();
    const ok = await copyText(shareText(best));
    showToast(ok ? 'Brag text copied to clipboard.' : 'Could not copy — try sharing the PNG instead.');
  });
  const replayBtn = h('button', { class: 'btn btn--ghost btn--icon', type: 'button', 'aria-label': 'Replay the pack opening', title: 'Replay the pack opening' }, icon('replay'));
  replayBtn.addEventListener('click', () => {
    sound.click();
    startOpening();
  });

  const bestSlot = createCardSlot(best, {
    onClick: (card) => {
      sound.click();
      openCardModal(card);
    },
    labelPrefix: 'View best pull',
  });

  const grid = h('div', { class: 'spread__grid' });
  for (const card of others) {
    grid.appendChild(createCardSlot(card, {
      onClick: (picked) => {
        sound.click();
        openCardModal(picked);
      },
      labelPrefix: 'View card',
    }));
  }

  const head = h('div', { class: 'result__head' },
    h('div', {},
      h('p', { class: 'kicker' }, h('span', { class: 'kicker__pulse', 'aria-hidden': 'true' }), h('span', { text: `Your pull · ${isPackDate(source.date) ? formatPackDate(source.date, { short: true }) : source.date}` })),
      h('h2', { class: 'result__title', id: 'resultTitle', tabindex: '-1' },
        'You pulled a ',
        h('em', { style: { color: RARITY_HEX[rarity] }, text: RARITY[rarity].label }),
        '.',
      ),
    ),
    h('div', { class: 'result__actions' }, shareBtn, copyBtn, replayBtn),
  );

  const bestCol = h('div', { class: 'spread__best' },
    h('div', { class: 'spread__best-label' },
      h('span', { text: best.isChase ? 'Chase card · best pull' : 'Best pull' }),
      h('b', { style: { color: RARITY_HEX[rarity] }, text: RARITY[rarity].label }),
    ),
    bestSlot,
  );

  const foot = h('div', { class: 'result__foot' },
    h('span', {}, 'Streak ', h('b', { text: `${streak.current} day${streak.current === 1 ? '' : 's'}` })),
    h('span', {}, 'Binder ', h('b', { text: `${stats.unique} card${stats.unique === 1 ? '' : 's'}` })),
    h('span', {}, 'Next drop in ', h('b', { id: 'resultCountdown', text: formatCountdown(Math.max(0, nextPackAt().getTime() - Date.now())) })),
  );

  container.replaceChildren(head, h('div', { class: 'spread' }, bestCol, grid), dupeNode, foot);
  container.hidden = false;
}

/* ────────────────────────────── hero render ────────────────────────────── */

function renderHero() {
  if (!pack) return;
  const opened = isPackOpened(state, pack);
  const today = utcDateStr();
  const stale = !pack.sample && pack.date < today;
  const streak = computeStreak(state);

  const shortDate = isPackDate(pack.date) ? formatPackDate(pack.date, { short: true }) : String(pack.date);
  let kickerText;
  if (waitingForFresh) kickerText = "Brewing today's pack…";
  else if (pack.sample) kickerText = `Sample pack · ${shortDate}`;
  else if (stale) kickerText = `Latest pack · ${shortDate}`;
  else kickerText = `Daily drop · ${shortDate}`;
  $('packKickerText').textContent = kickerText;

  const lede = $('heroLede');
  if (pack.sample) lede.textContent = opened ? SAMPLE_LEDE_OPENED : SAMPLE_LEDE;
  else lede.textContent = opened ? REVEAL_LEDE_OPENED : REVEAL_LEDE;

  const label = $('heroOpenLabel');
  if (opened) label.textContent = 'Replay the pack opening';
  else if (pack.sample) label.textContent = 'Tear open the sample pack';
  else if (stale) label.textContent = 'Tear open the latest pack';
  else label.textContent = "Tear open today's pack";
  const use = $('heroOpenBtn').querySelector('use');
  if (use) use.setAttribute('href', opened ? '#i-replay' : '#i-arrow-right');

  $('heroStreak').textContent = `${streak.current} day${streak.current === 1 ? '' : 's'}`;
  $('countdownLabel').textContent = waitingForFresh ? 'Fresh pack expected' : 'Next pack in';

  const heroArt = clear($('heroArt'));
  heroArt.appendChild(opened ? buildPullScene(pack) : buildPackScene(pack));

  if (opened) renderResult(pack);
  else {
    $('todayResult').hidden = true;
    clear($('todayResult'));
  }
}

/* ────────────────────────────── opening overlay state machine ────────────────────────────── */

const opening = {
  open: false,
  phase: 'sealed',
  index: 0,
  revealed: false,
  settled: false,
  marked: false,
  firstOpen: false,
  cards: [],
  returnFocus: null,
  timers: [],
  confettiCancel: null,
};

function later(fn, ms) {
  const id = setTimeout(() => {
    opening.timers = opening.timers.filter((timer) => timer !== id);
    fn();
  }, ms);
  opening.timers.push(id);
  return id;
}

function clearOpeningTimers() {
  for (const id of opening.timers) clearTimeout(id);
  opening.timers = [];
}

function buildPips(activeIndex, mode) {
  const pips = clear($('openingPips'));
  const count = opening.cards.length;
  const frag = document.createDocumentFragment();
  for (let i = 0; i < count; i += 1) {
    const pip = h('span', { class: 'pip' });
    if (mode === 'done') pip.classList.add('is-done');
    else if (mode === 'reveal') {
      if (i < activeIndex) pip.classList.add('is-done');
      else if (i === activeIndex) pip.classList.add('is-active');
    }
    frag.appendChild(pip);
  }
  pips.appendChild(frag);
}

function setStageActions({ primary = null, secondary = null, note = null } = {}) {
  const wrap = clear($('stageActions'));
  let primaryBtn = null;
  const makeButton = (cfg, variant) => {
    const btn = h('button', { class: `btn ${variant}`, type: 'button' }, cfg.iconName ? icon(cfg.iconName) : null, h('span', { text: cfg.label }));
    btn.addEventListener('click', (event) => {
      event.preventDefault();
      cfg.onClick?.();
    });
    return btn;
  };
  if (primary || secondary) {
    const row = h('div', { class: 'stage__btns' });
    if (primary) {
      primaryBtn = makeButton(primary, 'btn--primary');
      row.appendChild(primaryBtn);
    }
    if (secondary) row.appendChild(makeButton(secondary, 'btn--ghost'));
    wrap.appendChild(row);
  }
  if (note) {
    if (note instanceof Node) wrap.appendChild(note);
    else wrap.appendChild(h('p', { class: 'stage__note', text: note }));
  }
  return primaryBtn;
}

function setStageRarity(rarity) {
  const stage = $('stage');
  if (rarity && RARITY[rarity]) {
    stage.dataset.rarity = rarity;
    const glow = stage.querySelector('.stage__glow');
    if (glow) glow.style.background = `radial-gradient(circle, rgba(${RARITY_RGB[rarity]}, 0.26), transparent 66%)`;
  } else {
    delete stage.dataset.rarity;
    const glow = stage.querySelector('.stage__glow');
    if (glow) glow.style.removeProperty('background');
  }
}

function startOpening() {
  if (!pack || opening.open) return;
  const wasOpened = isPackOpened(state, pack);
  const focusNow = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  clearOpeningTimers();
  if (opening.confettiCancel) {
    opening.confettiCancel();
    opening.confettiCancel = null;
  }
  opening.open = true;
  opening.phase = 'sealed';
  opening.index = 0;
  opening.revealed = false;
  opening.settled = false;
  opening.marked = false;
  opening.firstOpen = !wasOpened;
  opening.cards = pack.cards;
  opening.returnFocus = focusNow && focusNow !== document.body ? focusNow : $('heroOpenBtn');

  setStageRarity(null);
  $('stage').dataset.phase = 'sealed';

  const stagePack = $('stagePack');
  stagePack.hidden = false;
  stagePack.classList.remove('is-gone');
  clear(stagePack);
  const which = pack.sample ? 'the sample pack' : pack.date < utcDateStr() ? 'the latest pack' : "today's pack";
  const packBtn = h('button', { class: 'stage-pack-btn', type: 'button', 'aria-label': `Tear open ${which}` }, createPackArt(pack));
  packBtn.addEventListener('click', tearPack);
  stagePack.appendChild(packBtn);

  $('stageCard').hidden = true;
  const burst = $('stageBurst');
  burst.classList.remove('is-active');
  burst.removeAttribute('data-rarity');

  const flipBtn = $('flipCard');
  flipBtn.classList.add('no-transition');
  flipBtn.classList.remove('is-flipped', 'is-revealed');
  flipBtn.setAttribute('aria-label', 'Reveal card');
  clear($('flipFront'));
  void flipBtn.offsetWidth;
  flipBtn.classList.remove('no-transition');

  $('deckBacks').className = 'deck';
  clear($('stageTray'));
  buildPips(0, 'sealed');
  $('openingStep').textContent = wasOpened ? 'Replay · pack sealed' : 'Pack sealed';
  $('revealLive').textContent = '';

  setStageActions({
    primary: { label: 'Tear it open', iconName: 'spark', onClick: tearPack },
    note: '5 fresh repos inside · one Legendary',
  });

  $('opening').hidden = false;
  syncInert();
  const target = $('stageActions').querySelector('button') || packBtn;
  requestAnimationFrame(() => target?.focus({ preventScroll: true }));
}

function tearPack() {
  if (opening.phase !== 'sealed') return;
  opening.phase = 'tearing';

  // One pack per day per browser: record the open the moment the foil is torn.
  if (!isPackOpened(state, pack)) {
    openPack(state, pack, new Date());
    saveState(state, storage);
    opening.marked = true;
  }

  sound.tear();
  const packArt = $('stagePack').querySelector('.pack');
  if (packArt) packArt.classList.add('is-tearing');
  $('openingStep').textContent = 'Ripping the foil…';
  setStageActions({ note: 'Tearing the foil…' });

  later(() => {
    if (!opening.open) return;
    const stagePack = $('stagePack');
    stagePack.classList.add('is-gone');
    later(() => {
      if (!opening.open) return;
      beginRevealCard(0);
    }, reduced() ? 30 : 380);
  }, reduced() ? 120 : 760);
}

function beginRevealCard(index) {
  opening.phase = 'reveal';
  opening.index = index;
  opening.revealed = false;
  opening.settled = false;
  const cards = opening.cards;
  const count = cards.length;
  const card = cards[index];

  $('stagePack').hidden = true;
  $('stageCard').hidden = false;
  $('stage').dataset.phase = 'reveal';
  setStageRarity(null);

  const burst = $('stageBurst');
  burst.classList.remove('is-active');
  burst.removeAttribute('data-rarity');

  const flipBtn = $('flipCard');
  flipBtn.classList.add('no-transition');
  flipBtn.classList.remove('is-flipped', 'is-revealed');
  flipBtn.setAttribute('aria-label', `Flip card ${index + 1} of ${count}`);
  clear($('flipFront'));
  $('flipFront').appendChild(createCard(card, { decorative: true, tilt: false }));
  void flipBtn.offsetWidth;
  flipBtn.classList.remove('no-transition');

  const remaining = count - 1 - index;
  $('deckBacks').className = `deck${remaining === 0 ? ' is-empty' : remaining <= 2 ? ' is-thin' : ''}`;
  buildPips(index, 'reveal');
  $('openingStep').textContent = `Reveal ${index + 1} of ${count}`;
  setStageActions({
    primary: { label: `Flip card ${index + 1}`, iconName: 'spark', onClick: flipCurrentCard },
    note: `Card ${index + 1} of ${count} · tap the card to flip`,
  });

  requestAnimationFrame(() => flipBtn.focus({ preventScroll: true }));
}

function flipCurrentCard() {
  if (opening.phase !== 'reveal' || opening.revealed) return;
  opening.revealed = true;
  opening.settled = false;

  const index = opening.index;
  const cards = opening.cards;
  const count = cards.length;
  const card = cards[index];
  const rarity = RARITY[card.rarity] ? card.rarity : 'common';
  const label = RARITY[rarity].label;

  const flipBtn = $('flipCard');
  flipBtn.classList.add('is-flipped');
  flipBtn.setAttribute('aria-label', `Card ${index + 1} of ${count} revealed: ${label} ${card.repo}`);
  sound.flip();
  setStageActions({ note: 'Flipping…' });

  later(() => {
    if (!opening.open || opening.phase !== 'reveal' || opening.index !== index) return;
    sound.reveal(rarity);
    setStageRarity(rarity);

    const burst = $('stageBurst');
    burst.dataset.rarity = rarity;
    burst.classList.remove('is-active');
    void burst.offsetWidth;
    burst.classList.add('is-active');

    $('stageTray').appendChild(h('span', { class: `tray-chip tray-chip--${rarity}` },
      h('span', { class: 'tray-chip__dot', 'aria-hidden': 'true' }),
      h('span', { class: 'tray-chip__name', text: card.repo }),
    ));

    $('revealLive').textContent = `${label}: ${card.repo}, ${formatVelocity(card.starsPerDay)} stars per day.`;
    $('openingStep').textContent = `${label} · ${card.repo}`;
    if (rarity === 'legendary') {
      opening.confettiCancel = launchConfetti($('confetti'), { originY: 0.43 });
    }
  }, reduced() ? 40 : 360);

  later(() => {
    if (!opening.open || opening.phase !== 'reveal' || opening.index !== index) return;
    opening.settled = true;
    const last = index === count - 1;
    buildPips(last ? count : index + 1, last ? 'done' : 'reveal');
    const primary = setStageActions({
      primary: last
        ? { label: 'See my pull', iconName: 'arrow-right', onClick: finishOpening }
        : { label: 'Next card', iconName: 'arrow-right', onClick: advanceFromReveal },
      note: last
        ? `${label} secured — pack complete.`
        : `${label} · card ${index + 1} of ${count} revealed`,
    });
    primary?.focus({ preventScroll: true });
  }, reduced() ? 160 : 880);
}

function advanceFromReveal() {
  if (opening.phase !== 'reveal' || !opening.settled) return;
  if (opening.index < opening.cards.length - 1) beginRevealCard(opening.index + 1);
  else finishOpening();
}

function advanceOpening() {
  if (opening.phase === 'sealed') tearPack();
  else if (opening.phase === 'reveal') {
    if (!opening.revealed) flipCurrentCard();
    else if (opening.settled) advanceFromReveal();
  }
}

function closeOpening() {
  if (!opening.open) return;
  if (opening.phase === 'sealed') {
    clearOpeningTimers();
    opening.open = false;
    opening.phase = 'done';
    $('opening').hidden = true;
    syncInert();
    const back = opening.returnFocus && document.contains(opening.returnFocus) ? opening.returnFocus : $('heroOpenBtn');
    back?.focus({ preventScroll: true });
    return;
  }
  finishOpening();
}

function finishOpening() {
  if (!opening.open) return;
  clearOpeningTimers();
  if (opening.confettiCancel) {
    opening.confettiCancel();
    opening.confettiCancel = null;
  }
  opening.open = false;
  opening.phase = 'done';
  $('opening').hidden = true;
  $('revealLive').textContent = '';
  syncInert();

  if (activeView !== 'today') {
    history.replaceState(null, '', '#today');
    applyView({ scroll: false });
  }
  renderHero();
  renderBinder();
  renderChrome();

  const result = $('todayResult');
  requestAnimationFrame(() => {
    result.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' });
    const title = $('resultTitle');
    if (title) {
      title.setAttribute('tabindex', '-1');
      title.focus({ preventScroll: true });
    }
  });
}

/* ────────────────────────────── modals ────────────────────────────── */

let activeModal = null;
let modalReturnFocus = null;

function syncInert() {
  const dialogOpen = opening.open || Boolean(activeModal);
  for (const el of [$('topbar'), $('main'), document.querySelector('.site-foot'), $('devbar')]) {
    if (el) el.inert = dialogOpen;
  }
  for (const modal of document.querySelectorAll('.modal')) {
    modal.inert = activeModal ? modal !== activeModal : true;
  }
  $('opening').inert = false;
  document.body.classList.toggle('is-locked', dialogOpen);
}

function openModal(id) {
  const modal = $(id);
  if (!modal) return;
  const previous = activeModal;
  if (!previous) {
    modalReturnFocus = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
  }
  if (previous && previous !== modal) {
    previous.hidden = true;
    clearSharePreview(previous);
  }
  activeModal = modal;
  modal.hidden = false;
  syncInert();
  if (previous !== modal) {
    requestAnimationFrame(() => {
      const closeBtn = modal.querySelector('.modal__close');
      const first = closeBtn || getFocusable(modal)[0];
      first?.focus({ preventScroll: true });
    });
  }
}

function closeModal({ restoreFocus = true } = {}) {
  if (!activeModal) return;
  const closing = activeModal;
  activeModal = null;
  closing.hidden = true;
  if (closing.id === 'shareModal') clearSharePreview(closing);
  syncInert();
  if (restoreFocus) {
    const back = modalReturnFocus && document.contains(modalReturnFocus) ? modalReturnFocus : null;
    modalReturnFocus = null;
    back?.focus({ preventScroll: true });
  } else {
    modalReturnFocus = null;
  }
}

function openCardModal(card) {
  if (!card) return;
  const rarity = RARITY[card.rarity] ? card.rarity : 'common';
  const label = RARITY[rarity].label;

  const holder = clear($('cardModalCard'));
  holder.appendChild(createCard(card, { tilt: true }));

  $('cardModalKicker').textContent = `${label}${card.isChase ? ' · chase card' : ' · fresh repo'}`;
  $('cardModalTitle').textContent = String(card.repo ?? '');
  $('cardModalDesc').textContent = String(card.description ?? '').trim() || 'No description provided.';

  const created = String(card.createdAt ?? '');
  const createdLabel = isPackDate(created.slice(0, 10))
    ? `${formatPackDate(created.slice(0, 10))} · ${ageLabel(created, new Date())}`
    : ageLabel(created, new Date());
  const facts = [
    ['Star velocity', `${formatVelocity(card.starsPerDay)} stars / day`],
    ['Stars', formatNumber(card.stars)],
    ['Forks', formatNumber(card.forks)],
    ['Created', createdLabel],
    ['Language', formatLanguage(card.language)],
    ['Rarity', `${label}${card.isChase ? ' (chase card)' : ''}`],
  ];
  const dl = clear($('cardModalFacts'));
  for (const [term, value] of facts) {
    dl.appendChild(h('div', {}, h('dt', { text: term }), h('dd', { text: value })));
  }

  const openLink = $('cardModalOpen');
  openLink.href = safeGithubUrl(card.url, card.repo);
  const shareBtn = $('cardModalShare');
  shareBtn.onclick = () => {
    sound.click();
    openShareModal(card);
  };

  openModal('cardModal');
}

/* ────────────────────────────── share modal ────────────────────────────── */

let shareRun = 0;
let shareBlob = null;
let shareObjectUrl = null;
let shareCardRef = null;
let shareFilename = 'fresh-pack.png';

function clearSharePreview(modal) {
  shareRun += 1;
  if (modal && modal.id === 'shareModal') {
    if (shareObjectUrl) {
      URL.revokeObjectURL(shareObjectUrl);
      shareObjectUrl = null;
    }
    shareBlob = null;
    const img = $('shareImage');
    if (img) {
      img.hidden = true;
      img.removeAttribute('src');
    }
  }
}

async function openShareModal(card) {
  if (!card) return;
  shareCardRef = card;
  shareBlob = null;
  if (!activeModal) {
    modalReturnFocus = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
  } else if (activeModal.id !== 'shareModal') {
    activeModal.hidden = true;
  }
  activeModal = $('shareModal');
  $('shareModal').hidden = false;
  syncInert();

  const img = $('shareImage');
  img.hidden = true;
  img.removeAttribute('src');
  if (shareObjectUrl) {
    URL.revokeObjectURL(shareObjectUrl);
    shareObjectUrl = null;
  }
  const loading = $('shareLoading');
  loading.hidden = false;
  loading.textContent = 'Rendering your card…';
  $('shareDownloadBtn').disabled = true;
  $('shareCopyLabel').textContent = 'Copy brag text';

  const run = ++shareRun;
  requestAnimationFrame(() => $('shareModal').querySelector('.modal__close')?.focus({ preventScroll: true }));

  try {
    const canvas = await renderShareCard({ card, packDate: pack?.date ?? utcDateStr() });
    const blob = await canvasToBlob(canvas);
    if (run !== shareRun) return;
    shareBlob = blob;
    shareFilename = filenameForShare(card);
    shareObjectUrl = URL.createObjectURL(blob);
    img.src = shareObjectUrl;
    img.alt = `Share card: I pulled a ${RARITY[card.rarity]?.label ?? 'Common'} — ${card.repo}`;
    img.hidden = false;
    loading.hidden = true;
    $('shareDownloadBtn').disabled = false;
  } catch (err) {
    if (run !== shareRun) return;
    console.warn('[fresh-pack] share card render failed:', err);
    loading.hidden = false;
    loading.textContent = 'Could not render the PNG here. Use “Copy brag text” instead.';
  }
}

/* ────────────────────────────── binder ────────────────────────────── */

function renderBinder() {
  if (!pack) {
    // Keep the stats/filters readable even before the pack request resolves.
  }
  const stats = collectionStats(state);
  const streak = computeStreak(state);

  const statsHost = clear($('binderStats'));
  const statCells = [
    { label: 'Unique cards', value: stats.unique, cls: '' },
    { label: 'Legendary', value: stats.uniqueByRarity.legendary, cls: 'is-gold' },
    { label: 'Total pulls', value: stats.totalPulls, cls: '' },
    { label: 'Best streak', value: streak.best, cls: '' },
  ];
  for (const cell of statCells) {
    statsHost.appendChild(h('div', { class: cell.cls }, h('dt', { text: cell.label }), h('dd', { text: formatNumber(cell.value) })));
  }

  const filtersHost = clear($('binderFilters'));
  const filterDefs = [
    { key: 'all', label: 'All', count: stats.unique },
    ...RARITIES.map((rarity) => ({ key: rarity, label: RARITY[rarity].label, count: stats.uniqueByRarity[rarity] })),
  ];
  for (const def of filterDefs) {
    const active = binderFilter === def.key;
    const btn = h('button', {
      class: `filter${active ? ' is-active' : ''}`,
      type: 'button',
      'data-rarity': def.key,
      'aria-pressed': String(active),
    },
      def.key !== 'all' ? h('span', { class: 'filter__dot', 'aria-hidden': 'true' }) : null,
      h('span', { text: def.label }),
      h('span', { class: 'filter__count', text: String(def.count) }),
    );
    btn.addEventListener('click', () => {
      sound.click();
      binderFilter = def.key;
      renderBinder();
    });
    filtersHost.appendChild(btn);
  }

  const entries = Object.values(state.collection)
    .filter((entry) => entry && entry.card && (binderFilter === 'all' || entry.card.rarity === binderFilter))
    .sort((a, b) => (
      (RARITY_RANK[b.card.rarity] || 0) - (RARITY_RANK[a.card.rarity] || 0)
      || (Number(b.card.starsPerDay) || 0) - (Number(a.card.starsPerDay) || 0)
      || String(a.card.repo ?? '').localeCompare(String(b.card.repo ?? ''))
    ));

  const grid = clear($('binderGrid'));
  for (const entry of entries) {
    grid.appendChild(createCardSlot(entry.card, {
      duplicateCount: entry.count,
      onClick: (picked) => {
        sound.click();
        openCardModal(picked);
      },
      labelPrefix: entry.count > 1 ? `View card (×${entry.count})` : 'View card',
    }));
  }

  const filterLabel = binderFilter === 'all' ? 'cards' : `${RARITY[binderFilter].label} cards`;
  $('binderShowing').textContent = stats.unique === 0
    ? 'Nothing collected yet'
    : entries.length
      ? `Showing ${entries.length} of ${stats.unique} card${stats.unique === 1 ? '' : 's'}`
      : `No ${filterLabel}`;

  const empty = $('binderEmpty');
  if (entries.length === 0) {
    const emptyArt = h('div', { class: 'binder-empty__art', 'aria-hidden': 'true' },
      h('span', { class: 'back-sheet' }),
      h('span', { class: 'back-sheet' }),
      h('span', { class: 'back-sheet' }),
    );
    if (stats.unique === 0) {
      const openBtn = h('button', { class: 'btn btn--primary', type: 'button' }, icon('spark'), h('span', { text: "Open today's pack" }));
      openBtn.disabled = !pack;
      openBtn.addEventListener('click', () => {
        sound.click();
        if (activeView !== 'today') {
          history.pushState(null, '', '#today');
          applyView({ scroll: false });
        }
        startOpening();
      });
      empty.replaceChildren(
        emptyArt,
        h('h2', { text: 'Your binder is empty' }),
        h('p', { text: 'Open today’s pack to pull your first five cards. They live right here in this browser — no account, no cloud.' }),
        openBtn,
      );
    } else {
      const showAllBtn = h('button', { class: 'btn btn--primary', type: 'button' }, icon('arrow-right'), h('span', { text: 'Show all cards' }));
      showAllBtn.addEventListener('click', () => {
        sound.click();
        binderFilter = 'all';
        renderBinder();
      });
      empty.replaceChildren(
        emptyArt,
        h('h2', { text: `No ${RARITY[binderFilter]?.label ?? ''} cards yet` }),
        h('p', { text: 'Keep opening packs — every daily drop has five fresh cards, and exactly one of them is the Legendary chase card.' }),
        showAllBtn,
      );
    }
    empty.hidden = false;
  } else {
    empty.hidden = true;
    clear(empty);
  }
}

/* ────────────────────────────── views & routing ────────────────────────────── */

function applyView({ scroll = true } = {}) {
  activeView = location.hash === '#binder' ? 'binder' : 'today';
  $('view-today').hidden = activeView !== 'today';
  $('view-binder').hidden = activeView !== 'binder';
  for (const tab of document.querySelectorAll('.tab')) {
    const on = tab.dataset.view === activeView;
    tab.classList.toggle('is-active', on);
    if (on) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  if (activeView === 'binder') renderBinder();
  if (scroll) window.scrollTo({ top: 0, behavior: 'auto' });
}

function switchView(view) {
  const hash = view === 'binder' ? '#binder' : '#today';
  if (location.hash !== hash) history.pushState(null, '', hash);
  applyView();
}

function scrollToRarity() {
  const target = $('howRarity');
  const go = () => target.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' });
  if (activeView !== 'today') {
    history.pushState(null, '', '#today');
    applyView({ scroll: false });
    requestAnimationFrame(go);
  } else {
    go();
  }
}

/* ────────────────────────────── countdown & midnight refresh ────────────────────────────── */

function tickCountdown() {
  const now = new Date();
  const next = nextPackAt(now);
  if (next.getTime() !== boundary) {
    boundary = next.getTime();
    onPackBoundary();
  }
  const text = formatCountdown(next.getTime() - now.getTime());
  const countdown = $('countdown');
  if (countdown) countdown.textContent = text;
  const resultCountdown = $('resultCountdown');
  if (resultCountdown) resultCountdown.textContent = text;
}

function onPackBoundary() {
  if (FORCE_SAMPLE || !pack) return;
  refreshLivePack();
}

async function refreshLivePack() {
  if (refreshing || FORCE_SAMPLE || !pack) return;
  refreshing = true;
  let arrived = false;
  try {
    const data = await fetchJSON(`./data/pack.json?d=${utcDateStr()}`);
    if (validPack(data) && (data.date > pack.date || (pack.sample && !FORCE_SAMPLE))) {
      data.sample = false;
      pack = data;
      fallbackSample = false;
      waitingForFresh = false;
      clearTimeout(waitingTimer);
      waitingTimer = 0;
      arrived = true;
    }
  } catch {
    /* the Action may still be running — try again shortly */
  }
  refreshing = false;
  if (arrived) {
    renderHero();
    renderBinder();
    renderChrome();
    showToast("Today's fresh pack just dropped.", 3200);
    return;
  }
  if (!waitingForFresh) {
    waitingForFresh = true;
    renderHero();
    renderBinder();
  }
  if (!waitingTimer) {
    waitingTimer = setTimeout(() => {
      waitingTimer = 0;
      refreshLivePack();
    }, 30_000);
  }
}

/* ────────────────────────────── data loading ────────────────────────────── */

async function fetchJSON(url) {
  const res = await fetch(url, { cache: 'no-store', headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function validPack(data) {
  return Boolean(data && typeof data === 'object' && Array.isArray(data.cards) && data.cards.length > 0 && typeof data.date === 'string');
}

async function fetchInitialPack() {
  if (FORCE_SAMPLE) {
    const data = await fetchJSON('./data/sample-pack.json');
    if (!validPack(data)) throw new Error('sample pack is invalid');
    data.sample = true;
    fallbackSample = false;
    return data;
  }
  try {
    const data = await fetchJSON(`./data/pack.json?d=${utcDateStr()}`);
    if (!validPack(data)) throw new Error('live pack is invalid');
    data.sample = false;
    fallbackSample = false;
    return data;
  } catch (err) {
    console.warn('[fresh-pack] live pack unavailable, loading the bundled sample:', err.message);
    const data = await fetchJSON('./data/sample-pack.json');
    if (!validPack(data)) throw new Error('sample pack is invalid');
    data.sample = true;
    fallbackSample = true;
    return data;
  }
}

function renderLoadError() {
  $('heroOpenBtn').disabled = true;
  $('heroOpenLabel').textContent = 'Pack unavailable';
  $('packKickerText').textContent = 'Offline';
  $('heroLede').textContent = "Couldn't load today's pack. Check your connection and try again.";
  const art = clear($('heroArt'));
  const retry = h('button', { class: 'btn btn--primary', type: 'button' }, icon('replay'), h('span', { text: 'Retry' }));
  retry.addEventListener('click', () => location.reload());
  art.appendChild(h('div', { class: 'load-error' },
    h('div', { class: 'load-error__sheet back-sheet', 'aria-hidden': 'true' }),
    retry,
  ));
}

/* ────────────────────────────── events ────────────────────────────── */

function bindEvents() {
  $('soundToggle').addEventListener('click', () => {
    const next = !sound.muted;
    state.settings.muted = next;
    sound.setMuted(next);
    saveState(state, storage);
    renderChrome();
    if (!next) sound.click();
    showToast(next ? 'Sound off.' : 'Sound on.');
  });

  $('heroOpenBtn').addEventListener('click', () => {
    if (!pack) return;
    sound.click();
    startOpening();
  });
  $('heroHowBtn').addEventListener('click', () => {
    sound.click();
    scrollToRarity();
  });
  $('footHowBtn').addEventListener('click', () => {
    sound.click();
    scrollToRarity();
  });

  $('brandLink').addEventListener('click', (event) => {
    event.preventDefault();
    if (location.hash !== '#today') history.pushState(null, '', '#today');
    applyView();
    window.scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' });
  });

  for (const tab of document.querySelectorAll('.tab')) {
    tab.addEventListener('click', () => {
      sound.click();
      switchView(tab.dataset.view === 'binder' ? 'binder' : 'today');
    });
  }
  window.addEventListener('hashchange', () => applyView());
  window.addEventListener('popstate', () => applyView());

  $('openingClose').addEventListener('click', () => {
    sound.click();
    closeOpening();
  });

  $('flipCard').addEventListener('click', () => {
    flipCurrentCard();
  });

  for (const modal of document.querySelectorAll('.modal')) {
    modal.addEventListener('click', (event) => {
      if (event.target instanceof Element && event.target.closest('[data-close-modal]')) {
        sound.click();
        closeModal();
      }
    });
  }

  $('shareDownloadBtn').addEventListener('click', () => {
    if (!shareBlob || !shareCardRef) return;
    sound.click();
    downloadBlob(shareBlob, shareFilename);
    showToast('PNG saved — post it anywhere.');
  });

  $('shareCopyBtn').addEventListener('click', async () => {
    if (!shareCardRef) return;
    sound.click();
    const ok = await copyText(shareText(shareCardRef));
    const label = $('shareCopyLabel');
    label.textContent = ok ? 'Copied!' : 'Copy failed';
    showToast(ok ? 'Brag text copied to clipboard.' : 'Could not copy — try downloading the PNG.');
    if (ok) {
      setTimeout(() => {
        const current = $('shareCopyLabel');
        if (current) current.textContent = 'Copy brag text';
      }, 2200);
    }
  });

  $('devResetBtn').addEventListener('click', () => {
    try {
      storage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
    location.reload();
  });

  document.addEventListener('keydown', (event) => {
    if (opening.open) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeOpening();
        return;
      }
      if (event.key === 'Tab') {
        trapFocus($('opening'), event);
        return;
      }
      if ((event.key === ' ' || event.key === 'Enter') && !(event.target instanceof Element && event.target.closest('button, a, input, select, textarea'))) {
        event.preventDefault();
        advanceOpening();
      }
      return;
    }
    if (activeModal) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeModal();
        return;
      }
      if (event.key === 'Tab') trapFocus(activeModal, event);
    }
  });

  // Make sure audio is unlocked on the very first pointer gesture too.
  window.addEventListener('pointerdown', () => sound.unlock?.(), { once: true, passive: true });
}

/* ────────────────────────────── init ────────────────────────────── */

async function init() {
  bindEvents();
  syncInert();
  renderBinder();
  applyView({ scroll: false });
  tickCountdown();
  setInterval(tickCountdown, 1000);

  try {
    pack = await fetchInitialPack();
    renderHero();
    renderBinder();
    renderChrome();
    applyView({ scroll: false });
  } catch (err) {
    console.error('[fresh-pack] failed to load any pack:', err);
    renderChrome();
    renderLoadError();
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
else init();
