/**
 * Fresh Pack — share card renderer (canvas, no server) + download/copy helpers.
 * Produces a 1200×630 PNG: "I pulled a LEGENDARY: owner/repo (+1,806 stars/day)".
 */
import { RARITY } from './rarity.js';
import {
  SITE_URL,
  ageLabel,
  formatLanguage,
  formatNumber,
  formatPackDate,
  formatVelocity,
} from './format.js';

export const SHARE_WIDTH = 1200;
export const SHARE_HEIGHT = 630;

const COLORS = {
  ink: '#0b0e0c',
  ink2: '#121613',
  paper: '#f3eddf',
  muted: '#a9ad9e',
  lime: '#d7ff3f',
  orange: '#ff5a1f',
  rarity: {
    common: '#a9b8ac',
    rare: '#5ac8ff',
    epic: '#ff64a6',
    legendary: '#ffc63f',
  },
};

const DISPLAY = '"Bricolage Grotesque", "Arial Black", sans-serif';
const SERIF = '"Instrument Serif", Georgia, serif';
const MONO = '"DM Mono", "Consolas", monospace';

function hexToRgba(hex, alpha) {
  const clean = String(hex).replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return `rgba(243,237,223,${alpha})`;
  return `rgba(${(num >> 16) & 255}, ${(num >> 8) & 255}, ${num & 255}, ${alpha})`;
}

function roundRectPath(ctx, x, y, w, hgt, r) {
  const radius = Math.min(r, w / 2, hgt / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + hgt, radius);
  ctx.arcTo(x + w, y + hgt, x, y + hgt, radius);
  ctx.arcTo(x, y + hgt, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function setFont(ctx, weight, size, family, style = '') {
  ctx.font = `${style ? `${style} ` : ''}${weight} ${size}px ${family}`.trim();
}

function letterSpacing(ctx, value) {
  try {
    ctx.letterSpacing = value;
  } catch {
    /* older canvas implementations simply ignore it */
  }
}

function fitText(ctx, text, maxWidth, weight, family, startSize, minSize = 18) {
  let size = startSize;
  for (;;) {
    setFont(ctx, weight, size, family);
    if (ctx.measureText(text).width <= maxWidth || size <= minSize) return size;
    size -= 2;
  }
}

function wrapLines(ctx, text, maxWidth, maxLines) {
  const words = String(text).trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines = [];
  let current = '';
  let index = 0;
  while (index < words.length) {
    const candidate = current ? `${current} ${words[index]}` : words[index];
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
      index += 1;
    } else if (!current) {
      // A single word wider than the line: hard-truncate it.
      let word = words[index];
      while (word.length > 1 && ctx.measureText(`${word}…`).width > maxWidth) word = word.slice(0, -1);
      lines.push(`${word}…`);
      return lines.slice(0, maxLines);
    } else {
      lines.push(current);
      current = '';
      if (lines.length === maxLines) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  const consumedAll = lines.join(' ') === words.join(' ');
  if (!consumedAll && lines.length) {
    let last = lines[lines.length - 1];
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1);
    lines[lines.length - 1] = `${last.replace(/[.,;:\s]+$/, '')}…`;
  }
  return lines.slice(0, maxLines);
}

function drawStar(ctx, cx, cy, outer, inner, points = 5) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = (Math.PI / points) * i - Math.PI / 2;
    const x = cx + Math.cos(angle) * radius;
    const y = cy + Math.sin(angle) * radius;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawBackground(ctx, rarityColor) {
  ctx.fillStyle = COLORS.ink;
  ctx.fillRect(0, 0, SHARE_WIDTH, SHARE_HEIGHT);

  // Rarity glow behind the card + lime corner glow.
  const glow = ctx.createRadialGradient(980, 210, 40, 980, 210, 560);
  glow.addColorStop(0, hexToRgba(rarityColor, 0.3));
  glow.addColorStop(0.55, hexToRgba(rarityColor, 0.08));
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, SHARE_WIDTH, SHARE_HEIGHT);

  const limeGlow = ctx.createRadialGradient(40, 640, 20, 40, 640, 420);
  limeGlow.addColorStop(0, 'rgba(215,255,63,0.1)');
  limeGlow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = limeGlow;
  ctx.fillRect(0, 0, SHARE_WIDTH, SHARE_HEIGHT);

  // Halftone dot grid.
  ctx.fillStyle = 'rgba(243,237,223,0.09)';
  for (let y = 40; y < SHARE_HEIGHT; y += 26) {
    for (let x = 40; x < SHARE_WIDTH; x += 26) {
      ctx.beginPath();
      ctx.arc(x, y, 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Thin framed border with corner ticks.
  roundRectPath(ctx, 22, 22, SHARE_WIDTH - 44, SHARE_HEIGHT - 44, 20);
  ctx.strokeStyle = 'rgba(243,237,223,0.2)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.strokeStyle = COLORS.lime;
  ctx.lineWidth = 3;
  const tick = 22;
  const corner = 46;
  for (const [cx, cy, dx, dy] of [[corner, corner, 1, 1], [SHARE_WIDTH - corner, corner, -1, 1], [corner, SHARE_HEIGHT - corner, 1, -1], [SHARE_WIDTH - corner, SHARE_HEIGHT - corner, -1, -1]]) {
    ctx.beginPath();
    ctx.moveTo(cx + dx * tick, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy + dy * tick);
    ctx.stroke();
  }
}

function drawBrand(ctx) {
  // Little pack mark.
  ctx.save();
  ctx.translate(64, 52);
  roundRectPath(ctx, 0, 5, 30, 32, 5);
  ctx.fillStyle = COLORS.lime;
  ctx.fill();
  ctx.fillStyle = COLORS.ink;
  ctx.beginPath();
  ctx.moveTo(0, 12);
  ctx.lineTo(7.5, 6);
  ctx.lineTo(15, 12);
  ctx.lineTo(22.5, 6);
  ctx.lineTo(30, 12);
  ctx.lineTo(30, 10);
  ctx.lineTo(22.5, 4);
  ctx.lineTo(15, 10);
  ctx.lineTo(7.5, 4);
  ctx.lineTo(0, 10);
  ctx.closePath();
  ctx.fill();
  setFont(ctx, 800, 15, DISPLAY);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('FP', 15, 25);
  ctx.restore();

  setFont(ctx, 800, 25, DISPLAY);
  ctx.fillStyle = COLORS.paper;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  letterSpacing(ctx, '-0.5px');
  ctx.fillText('FRESH PACK', 106, 79);
  letterSpacing(ctx, '0px');
}

function drawCard(ctx, card, avatar, x, y, w, hgt) {
  const rarity = RARITY[card.rarity] ? card.rarity : 'common';
  const rarityColor = COLORS.rarity[rarity];
  const pad = 22;
  const radius = 20;

  // Drop shadow.
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 44;
  ctx.shadowOffsetY = 22;
  roundRectPath(ctx, x, y, w, hgt, radius);
  ctx.fillStyle = COLORS.ink2;
  ctx.fill();
  ctx.restore();

  // Card body + clip.
  ctx.save();
  roundRectPath(ctx, x, y, w, hgt, radius);
  ctx.clip();

  ctx.fillStyle = COLORS.ink2;
  ctx.fillRect(x, y, w, hgt);

  const tint = ctx.createLinearGradient(x, y, x + w, y + hgt);
  tint.addColorStop(0, hexToRgba(rarityColor, rarity === 'common' ? 0.12 : 0.2));
  tint.addColorStop(0.45, 'rgba(0,0,0,0)');
  tint.addColorStop(1, hexToRgba(rarityColor, rarity === 'legendary' ? 0.2 : 0.08));
  ctx.fillStyle = tint;
  ctx.fillRect(x, y, w, hgt);

  // Soft diagonal holo sheen on Epic / Legendary.
  if (rarity === 'epic' || rarity === 'legendary') {
    const sheen = ctx.createLinearGradient(x, y + hgt, x + w, y);
    sheen.addColorStop(0, 'rgba(0,0,0,0)');
    sheen.addColorStop(0.22, hexToRgba(rarityColor, 0.1));
    sheen.addColorStop(0.4, 'rgba(255,255,255,0.11)');
    sheen.addColorStop(0.5, 'rgba(90,200,255,0.1)');
    sheen.addColorStop(0.6, 'rgba(255,255,255,0.04)');
    sheen.addColorStop(0.78, hexToRgba(rarity === 'legendary' ? '#ff64a6' : '#ffc63f', 0.08));
    sheen.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = sheen;
    ctx.fillRect(x, y, w, hgt);
    ctx.restore();
  }

  // Halftone dots inside the card.
  ctx.fillStyle = 'rgba(243,237,223,0.07)';
  for (let dy = 14; dy < hgt; dy += 18) {
    for (let dx = 14; dx < w; dx += 18) {
      ctx.beginPath();
      ctx.arc(x + dx, y + dy, 0.9, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Inner frame line.
  roundRectPath(ctx, x + 7, y + 7, w - 14, hgt - 14, radius - 6);
  ctx.strokeStyle = hexToRgba(rarityColor, 0.5);
  ctx.lineWidth = 1;
  ctx.stroke();

  // Header: set label + rarity pill.
  setFont(ctx, 500, 11, MONO);
  letterSpacing(ctx, '1.6px');
  ctx.fillStyle = 'rgba(243,237,223,0.62)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('FRESH PACK', x + pad, y + 36);
  letterSpacing(ctx, '0px');

  setFont(ctx, 500, 11, MONO);
  const label = RARITY[rarity].label.toUpperCase();
  letterSpacing(ctx, '1.4px');
  const badgeW = ctx.measureText(label).width + 36;
  const badgeH = 24;
  const badgeX = x + w - pad - badgeW;
  const badgeY = y + 19;
  roundRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 12);
  ctx.fillStyle = rarityColor;
  ctx.fill();
  ctx.fillStyle = '#101310';
  drawStar(ctx, badgeX + 14, badgeY + badgeH / 2, 5.5, 2.5);
  ctx.fill();
  ctx.fillText(label, badgeX + 24, badgeY + 16.5);
  letterSpacing(ctx, '0px');

  // Identity: avatar + @owner + repo name.
  const avatarCx = x + pad + 22;
  const avatarCy = y + 82;
  ctx.save();
  ctx.beginPath();
  ctx.arc(avatarCx, avatarCy, 22, 0, Math.PI * 2);
  ctx.closePath();
  ctx.fillStyle = hexToRgba(rarityColor, 0.25);
  ctx.fill();
  ctx.clip();
  if (avatar) {
    ctx.drawImage(avatar, avatarCx - 22, avatarCy - 22, 44, 44);
  } else {
    ctx.fillStyle = rarityColor;
    setFont(ctx, 800, 20, DISPLAY);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(card.owner || '?').replace(/^[^a-z0-9]+/i, '').slice(0, 1).toUpperCase() || '?', avatarCx, avatarCy + 1);
  }
  ctx.restore();
  ctx.strokeStyle = rarityColor;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(avatarCx, avatarCy, 22, 0, Math.PI * 2);
  ctx.stroke();

  const nameX = x + pad + 58;
  const nameMaxW = w - pad - 58 - pad;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  setFont(ctx, 400, 12.5, MONO);
  ctx.fillStyle = 'rgba(243,237,223,0.62)';
  ctx.fillText(`@${String(card.owner ?? '').replace(/^@/, '')}`.slice(0, 30), nameX, y + 77);
  const nameSize = fitText(ctx, String(card.name ?? ''), nameMaxW, 800, DISPLAY, 29, 15);
  setFont(ctx, 800, nameSize, DISPLAY);
  ctx.fillStyle = COLORS.paper;
  ctx.fillText(String(card.name ?? ''), nameX, y + 104);

  // Description, up to 3 lines.
  setFont(ctx, 500, 15, DISPLAY);
  ctx.fillStyle = 'rgba(243,237,223,0.84)';
  const descLines = wrapLines(ctx, card.description || 'No description provided.', w - pad * 2, 3);
  descLines.forEach((line, index) => {
    ctx.fillText(line, x + pad, y + 146 + index * 20);
  });

  // Bottom stats block.
  const footLineY = y + hgt - 48;
  ctx.strokeStyle = 'rgba(243,237,223,0.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + pad, footLineY);
  ctx.lineTo(x + w - pad, footLineY);
  ctx.stroke();

  // Velocity.
  const velSize = fitText(ctx, formatVelocity(card.starsPerDay), 190, 800, DISPLAY, 46, 28);
  setFont(ctx, 800, velSize, DISPLAY);
  letterSpacing(ctx, '-1px');
  ctx.fillStyle = rarity === 'legendary' ? rarityColor : COLORS.paper;
  ctx.fillText(formatVelocity(card.starsPerDay), x + pad, y + hgt - 134);
  letterSpacing(ctx, '0px');
  setFont(ctx, 500, 10.5, MONO);
  letterSpacing(ctx, '1.6px');
  ctx.fillStyle = 'rgba(243,237,223,0.58)';
  ctx.fillText('STARS / DAY', x + pad, y + hgt - 114);
  letterSpacing(ctx, '0px');

  // Right-aligned mini stats.
  ctx.textAlign = 'right';
  setFont(ctx, 600, 15, DISPLAY);
  ctx.fillStyle = COLORS.paper;
  ctx.fillText(`${formatNumber(card.stars)} stars`, x + w - pad, y + hgt - 154);
  ctx.fillText(`${formatNumber(card.forks)} forks`, x + w - pad, y + hgt - 134);
  setFont(ctx, 400, 11.5, MONO);
  ctx.fillStyle = 'rgba(243,237,223,0.6)';
  ctx.fillText(`created ${ageLabel(card.createdAt, new Date())}`, x + w - pad, y + hgt - 114);

  // Footer: language dot + name.
  ctx.textAlign = 'left';
  const langColor = /^#[0-9a-f]{6}$/i.test(String(card.languageColor)) ? card.languageColor : '#8b949e';
  ctx.fillStyle = langColor;
  ctx.beginPath();
  ctx.arc(x + pad + 5, y + hgt - 27, 5, 0, Math.PI * 2);
  ctx.fill();
  setFont(ctx, 500, 12.5, MONO);
  ctx.fillStyle = 'rgba(243,237,223,0.86)';
  ctx.fillText(formatLanguage(card.language), x + pad + 18, y + hgt - 23);
  ctx.restore();

  // Card border (drawn outside the clip for a crisp edge).
  roundRectPath(ctx, x + 1.5, y + 1.5, w - 3, hgt - 3, radius - 1);
  ctx.strokeStyle = rarityColor;
  ctx.lineWidth = 3;
  ctx.stroke();

  // Chase ribbon for the Legendary.
  if (card.isChase && rarity === 'legendary') {
    ctx.save();
    ctx.translate(x + w / 2, y - 2);
    ctx.rotate(-0.035);
    setFont(ctx, 500, 12, MONO);
    letterSpacing(ctx, '1.6px');
    const text = 'CHASE CARD';
    const ribbonW = ctx.measureText(text).width + 44;
    roundRectPath(ctx, -ribbonW / 2, -13, ribbonW, 27, 7);
    ctx.fillStyle = COLORS.rarity.legendary;
    ctx.fill();
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#1a1200';
    drawStar(ctx, -ribbonW / 2 + 17, 0.5, 6, 2.7);
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, -ribbonW / 2 + 29, 1);
    ctx.restore();
  }
}

function drawLeftCopy(ctx, card, packDate) {
  const rarity = RARITY[card.rarity] ? card.rarity : 'common';
  const rarityColor = COLORS.rarity[rarity];
  const label = RARITY[rarity].label.toUpperCase();
  const x = 64;
  const maxW = 660;

  // Date top-right.
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  setFont(ctx, 500, 14, MONO);
  letterSpacing(ctx, '1.8px');
  ctx.fillStyle = 'rgba(243,237,223,0.6)';
  ctx.fillText(`DAILY DROP · ${formatPackDate(packDate).toUpperCase()}`, SHARE_WIDTH - 64, 76);
  letterSpacing(ctx, '0px');

  // Kicker.
  ctx.textAlign = 'left';
  setFont(ctx, 500, 16, MONO);
  letterSpacing(ctx, '2.6px');
  ctx.fillStyle = COLORS.lime;
  ctx.fillText("TODAY'S BEST PULL", x, 148);
  letterSpacing(ctx, '0px');

  // "I pulled a" + rarity.
  setFont(ctx, 600, 38, DISPLAY);
  ctx.fillStyle = COLORS.paper;
  ctx.fillText('I pulled a', x, 204);

  const labelSize = fitText(ctx, label, maxW, 800, DISPLAY, 108, 52);
  setFont(ctx, 800, labelSize, DISPLAY);
  letterSpacing(ctx, '-2px');
  ctx.save();
  ctx.shadowColor = hexToRgba(rarityColor, 0.45);
  ctx.shadowBlur = rarity === 'legendary' || rarity === 'epic' ? 26 : 0;
  ctx.fillStyle = rarityColor;
  ctx.fillText(label, x - 4, 304);
  ctx.restore();
  letterSpacing(ctx, '0px');

  // Repo name.
  const repoSize = fitText(ctx, card.repo, maxW, 700, DISPLAY, 34, 20);
  setFont(ctx, 700, repoSize, DISPLAY);
  ctx.fillStyle = COLORS.paper;
  ctx.fillText(card.repo, x, 352);

  // Velocity line.
  const vel = formatVelocity(card.starsPerDay);
  setFont(ctx, 800, 66, DISPLAY);
  letterSpacing(ctx, '-1.5px');
  ctx.fillStyle = COLORS.paper;
  ctx.fillText(vel, x, 438);
  letterSpacing(ctx, '0px');
  const velWidth = ctx.measureText(vel).width;
  setFont(ctx, 600, 22, DISPLAY);
  ctx.fillStyle = COLORS.muted;
  ctx.fillText('stars / day', x + velWidth + 16, 436);

  // Meta line.
  setFont(ctx, 400, 16, MONO);
  ctx.fillStyle = 'rgba(243,237,223,0.72)';
  const meta = `${formatNumber(card.stars)} stars · ${formatNumber(card.forks)} forks · ${formatLanguage(card.language)} · created ${ageLabel(card.createdAt, new Date())}`;
  ctx.fillText(meta, x, 476);

  // Footer call to action.
  ctx.strokeStyle = 'rgba(243,237,223,0.16)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x, 548);
  ctx.lineTo(x + maxW, 548);
  ctx.stroke();

  roundRectPath(ctx, x, 562, 30, 30, 7);
  ctx.fillStyle = COLORS.lime;
  ctx.fill();
  ctx.fillStyle = COLORS.ink;
  setFont(ctx, 800, 13, DISPLAY);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('FP', x + 15, 578);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  setFont(ctx, 600, 15, MONO);
  ctx.fillStyle = COLORS.paper;
  ctx.fillText('Open today\'s pack', x + 42, 582);
  setFont(ctx, 400, 14, MONO);
  ctx.fillStyle = COLORS.muted;
  ctx.fillText(SITE_URL.replace(/^https?:\/\//, '').replace(/\/$/, ''), x + 222, 582);
}

async function loadImage(url) {
  if (!url || !/^https:\/\/avatars\.githubusercontent\.com\//i.test(String(url))) return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.decoding = 'async';
    const timer = setTimeout(() => resolve(null), 2800);
    img.onload = () => { clearTimeout(timer); resolve(img); };
    img.onerror = () => { clearTimeout(timer); resolve(null); };
    img.src = url;
  });
}

async function ensureFonts() {
  if (!document.fonts) return;
  const jobs = [
    document.fonts.load('800 64px "Bricolage Grotesque"'),
    document.fonts.load('600 24px "Bricolage Grotesque"'),
    document.fonts.load('500 16px "DM Mono"'),
    document.fonts.load('400 16px "DM Mono"'),
  ];
  try {
    await Promise.all(jobs);
    await document.fonts.ready;
  } catch {
    /* fall back to system fonts */
  }
}

/** Render the 1200×630 share card and return the canvas. */
export async function renderShareCard({ card, packDate }) {
  await ensureFonts();
  const avatar = await loadImage(card.avatarUrl).catch(() => null);
  const canvas = document.createElement('canvas');
  canvas.width = SHARE_WIDTH;
  canvas.height = SHARE_HEIGHT;
  const ctx = canvas.getContext('2d');
  const rarityColor = COLORS.rarity[RARITY[card.rarity] ? card.rarity : 'common'];
  drawBackground(ctx, rarityColor);
  drawBrand(ctx);
  drawLeftCopy(ctx, card, packDate);
  drawCard(ctx, card, avatar, 768, 62, 372, 520);
  return canvas;
}

export function canvasToBlob(canvas, type = 'image/png') {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not create PNG'))), type);
  });
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function filenameForShare(card) {
  return `fresh-pack-${String(card.repo).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')}.png`;
}

/** Copy text with a fallback for browsers without the async clipboard API. */
export async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the textarea fallback */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}
