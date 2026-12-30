/**
 * Fresh Pack — tiny Web Audio synth. No audio files, no network.
 * Every sound is generated from oscillators and filtered noise, created lazily on first gesture.
 */
export function createSound(initialMuted = false) {
  let muted = Boolean(initialMuted);
  let ctx = null;
  let master = null;
  let noiseBuffer = null;

  function ensure() {
    if (muted || typeof window === 'undefined') return null;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!ctx) {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.55;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  function getNoise(c) {
    if (noiseBuffer) return noiseBuffer;
    const length = Math.floor(c.sampleRate * 1.4);
    const buffer = c.createBuffer(1, length, c.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
    noiseBuffer = buffer;
    return buffer;
  }

  function tone({ freq, to = null, type = 'sine', start = 0, dur = 0.3, gain = 0.1, partials = [] }) {
    const c = ensure();
    if (!c) return;
    scheduleTone(c, { freq, to, type, start, dur, gain });
    for (const partial of partials) {
      scheduleTone(c, {
        freq: freq * partial.ratio,
        type: 'sine',
        start,
        dur: dur * (partial.dur ?? 1),
        gain: gain * (partial.gain ?? 0.3),
      });
    }
  }

  function scheduleTone(c, { freq, to = null, type = 'sine', start = 0, dur = 0.3, gain = 0.1 }) {
    const t0 = c.currentTime + start;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t0);
    if (to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.06);
  }

  function noise({ start = 0, dur = 0.3, gain = 0.14, type = 'bandpass', from = 1200, to = 500, q = 0.9 }) {
    const c = ensure();
    if (!c) return;
    const t0 = c.currentTime + start;
    const src = c.createBufferSource();
    src.buffer = getNoise(c);
    const filter = c.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(40, from), t0);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, to), t0 + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + Math.min(0.03, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(master);
    src.start(t0, Math.random() * 0.4);
    src.stop(t0 + dur + 0.05);
  }

  return {
    get muted() {
      return muted;
    },
    /** Create/resume the AudioContext from a user gesture so later sounds are never blocked. */
    unlock() {
      ensure();
    },
    setMuted(value) {
      muted = Boolean(value);
      if (!muted) {
        // Warm up the context on the user's click and play a tiny confirmation tick.
        if (ensure()) tone({ freq: 880, dur: 0.12, gain: 0.05 });
      }
    },
    click() {
      tone({ freq: 620, to: 460, type: 'triangle', dur: 0.055, gain: 0.045 });
    },
    tear() {
      noise({ dur: 0.5, gain: 0.3, type: 'bandpass', from: 3200, to: 700, q: 0.6 });
      noise({ start: 0.06, dur: 0.24, gain: 0.12, type: 'highpass', from: 2400, to: 900, q: 0.5 });
      tone({ start: 0.44, freq: 150, to: 68, dur: 0.26, gain: 0.14 });
    },
    flip() {
      noise({ dur: 0.22, gain: 0.15, type: 'bandpass', from: 520, to: 2600, q: 1.1 });
      tone({ start: 0.22, freq: 175, to: 72, dur: 0.13, gain: 0.16 });
    },
    reveal(rarity) {
      if (rarity === 'legendary') {
        noise({ start: 0.02, dur: 0.95, gain: 0.05, type: 'highpass', from: 5200, to: 3200, q: 0.4 });
        tone({ start: 0.02, freq: 110, to: 55, dur: 0.5, gain: 0.2 });
        const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
        notes.forEach((freq, index) => {
          tone({
            start: 0.05 + index * 0.09,
            freq,
            dur: 0.95,
            gain: 0.13,
            partials: [
              { ratio: 2.01, gain: 0.34, dur: 0.7 },
              { ratio: 3.0, gain: 0.16, dur: 0.5 },
              { ratio: 4.2, gain: 0.08, dur: 0.35 },
            ],
          });
        });
      } else if (rarity === 'epic') {
        noise({ dur: 0.5, gain: 0.045, type: 'highpass', from: 4600, to: 3000, q: 0.5 });
        [659.25, 880, 1108.73, 1318.51].forEach((freq, index) => {
          tone({ start: index * 0.06, freq, type: 'triangle', dur: 0.46, gain: 0.07 });
          tone({ start: index * 0.06, freq: freq * 2, dur: 0.3, gain: 0.022 });
        });
      } else if (rarity === 'rare') {
        [523.25, 659.25, 783.99].forEach((freq, index) => {
          tone({ start: index * 0.07, freq, type: 'triangle', dur: 0.36, gain: 0.07 });
        });
        noise({ dur: 0.35, gain: 0.03, type: 'highpass', from: 3600, to: 2800, q: 0.5 });
      } else {
        tone({ freq: 392, type: 'triangle', dur: 0.26, gain: 0.075 });
        tone({ start: 0.05, freq: 587.33, dur: 0.3, gain: 0.045 });
      }
    },
  };
}
