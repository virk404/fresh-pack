/**
 * Fresh Pack — canvas confetti for Legendary pulls. No dependencies, no images.
 * Returns a cancel function; skips entirely when the user prefers reduced motion.
 */
const DEFAULT_COLORS = ['#ffc63f', '#f3eddf', '#d7ff3f', '#ff64a6', '#5ac8ff', '#ff5a1f'];

export function launchConfetti(canvas, { count = 150, duration = 2900, colors = DEFAULT_COLORS, originY = 0.46 } = {}) {
  if (!canvas) return () => {};
  const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce) return () => {};

  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const width = window.innerWidth;
  const height = window.innerHeight;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  canvas.hidden = false;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const random = (min, max) => min + Math.random() * (max - min);
  const particles = Array.from({ length: count }, () => {
    const angle = random(-Math.PI * 0.82, -Math.PI * 0.18); // mostly upward fan
    const speed = random(520, 1500);
    return {
      x: width * random(0.32, 0.68),
      y: height * originY + random(-30, 30),
      vx: Math.cos(angle) * speed + random(-160, 160),
      vy: Math.sin(angle) * speed,
      w: random(6, 13),
      h: random(8, 20),
      color: colors[Math.floor(Math.random() * colors.length)],
      rotation: random(0, Math.PI * 2),
      spin: random(-9, 9),
      shape: Math.random() < 0.24 ? 'circle' : Math.random() < 0.2 ? 'ribbon' : 'rect',
      wobble: random(0, Math.PI * 2),
      wobbleSpeed: random(3, 8),
    };
  });

  const gravity = 1350;
  const drag = 0.992;
  let started = null;
  let previous = null;
  let raf = 0;
  let cancelled = false;

  function frame(time) {
    if (cancelled) return;
    if (started === null) {
      started = time;
      previous = time;
    }
    const dt = Math.min(0.034, (time - previous) / 1000);
    previous = time;
    const elapsed = time - started;
    const fade = elapsed > duration - 600 ? Math.max(0, (duration - elapsed) / 600) : 1;

    ctx.clearRect(0, 0, width, height);
    for (const p of particles) {
      p.vx *= drag;
      p.vy = p.vy * drag + gravity * dt;
      p.wobble += p.wobbleSpeed * dt;
      p.x += (p.vx + Math.sin(p.wobble) * 55) * dt;
      p.y += p.vy * dt;
      p.rotation += p.spin * dt;

      ctx.save();
      ctx.globalAlpha = fade;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.fillStyle = p.color;
      if (p.shape === 'circle') {
        ctx.beginPath();
        ctx.arc(0, 0, p.w * 0.55, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.shape === 'ribbon') {
        const squash = Math.max(0.25, Math.abs(Math.cos(p.wobble)));
        ctx.fillRect(-p.w, -p.h * 0.35, p.w * 2, p.h * 0.7 * squash);
      } else {
        const squash = Math.abs(Math.cos(p.wobble * 0.8 + p.rotation));
        ctx.fillRect(-p.w / 2, (-p.h * Math.max(0.3, squash)) / 2, p.w, p.h * Math.max(0.3, squash));
      }
      ctx.restore();
    }

    if (elapsed < duration) {
      raf = requestAnimationFrame(frame);
    } else {
      ctx.clearRect(0, 0, width, height);
      canvas.hidden = true;
    }
  }

  raf = requestAnimationFrame(frame);
  return () => {
    cancelled = true;
    cancelAnimationFrame(raf);
    ctx.clearRect(0, 0, width, height);
    canvas.hidden = true;
  };
}
