// Speech: SAM wrapper, text tokenizer, phoneme -> viseme mapping.
// SAM (Software Automatic Mouth, 1982) is loaded as a global `SamJs` from index.html.

import { readTags, MARK } from './inflect.js';

export const SR = 22050; // SAM's native sample rate

// SAM parameter presets. Note SAM's own scales: lower pitch = higher voice, lower speed = faster.
export const VOICES = {
  'Stock SAM':    { pitch: 64, speed: 72,  throat: 128, mouth: 128 },
  'Little robot': { pitch: 60, speed: 92,  throat: 190, mouth: 190 },
  'Rusty':        { pitch: 88, speed: 84,  throat: 100, mouth: 110 },
  'Overclocked':  { pitch: 44, speed: 52,  throat: 150, mouth: 170 },
  'Alien anchor': { pitch: 64, speed: 100, throat: 150, mouth: 200 },
};

/**
 * Split a script into word and punctuation tokens.
 * Markup: *word* (or *several words*) = emphasis, ~word = forced stutter,
 * "..." = long pause, , ; : = short pause, . ! ? = sentence end. Of the inflection tags only the pauses work here.
 */
export function tokenize(text) {
  const out = [];
  const tags = readTags(text), pause = c => tags.marks[c.charCodeAt(0) - 0xE000].pause;
  text = tags.text.replace(MARK, c => (pause(c) ? c : ''));
  const re = /\.\.\.|…|[.!?]+|[,;:]|[\uE000-\uF8FF]|[~*]*[A-Za-z0-9']+\*?/g;
  let m, emph = false;
  while ((m = re.exec(text))) {
    const s = m[0];
    if (s === '...' || s === '…') out.push({ p: 'long' });
    else if (/^[.!?]+$/.test(s)) out.push({ p: 'end', q: s.includes('?'), x: s.includes('!') });
    else if (/^[,;:]$/.test(s)) out.push({ p: 'short' });
    else if (s >= '\uE000') out.push({ p: 'gap', sec: pause(s) });
    else {
      let w = s, force = false;
      while (w[0] === '~' || w[0] === '*') { if (w[0] === '~') force = true; else emph = true; w = w.slice(1); }
      const closes = w.endsWith('*');
      w = w.replace(/\*/g, '');
      if (w) out.push({ w, force, emph });
      if (closes) emph = false;
    }
  }
  return out;
}

// SAM phoneme codes, longest first matters only for the 2-char ones.
const PH = ['IY','IH','EH','AE','AA','AH','AO','UH','AX','IX','ER','UX','OH','RX','LX','WX','YX','WH','NX','DX','SH','TH','/H','/X','ZH','DH','CH','EY','AY','OY','AW','OW','UW','R','L','W','Y','M','N','Q','S','F','Z','V','J','B','D','G','P','T','K'];

/** The 7 viseme categories every renderer understands. */
export const VISEMES = ['closed', 'mid', 'wide', 'round', 'open', 'teeth', 'fv'];

const VIS = {
  M: 'closed', B: 'closed', P: 'closed', F: 'fv', V: 'fv',
  OW: 'round', UW: 'round', UH: 'round', OY: 'round', AW: 'round', W: 'round', WX: 'round', WH: 'round', OH: 'round', UX: 'round', AO: 'round',
  IY: 'wide', IH: 'wide', EY: 'wide', EH: 'wide', AE: 'wide', YX: 'wide', Y: 'wide', IX: 'wide', AY: 'wide',
  AA: 'open', AH: 'open', AX: 'open', ER: 'open', RX: 'open',
  S: 'teeth', Z: 'teeth', SH: 'teeth', ZH: 'teeth', CH: 'teeth', J: 'teeth', T: 'teeth', D: 'teeth', TH: 'teeth', DH: 'teeth', N: 'teeth', DX: 'teeth',
};
const VOWEL = new Set(['IY','IH','EH','AE','AA','AH','AO','UH','AX','IX','ER','UX','OH','EY','AY','OY','AW','OW','UW']);

/**
 * Word -> list of {a, b, v}: viseme v covers fraction [a, b) of the word's duration.
 * Vowels get 1.7x the time of consonants, which is close enough for lip flap.
 */
export function visemes(word) {
  let ph = '';
  try { ph = String(SamJs.convert(word) || ''); } catch (e) { /* unknown word */ }
  ph = ph.replace(/[0-9\s]/g, '');
  const list = [];
  for (let i = 0; i < ph.length;) {
    const two = ph.slice(i, i + 2);
    if (PH.includes(two)) { list.push(two); i += 2; } else { list.push(ph[i]); i += 1; }
  }
  if (!list.length) list.push('AH');
  const w = list.map(p => (VOWEL.has(p) ? 1.7 : 1));
  const tot = w.reduce((a, b) => a + b, 0);
  let acc = 0;
  return list.map((p, i) => { const a = acc / tot; acc += w[i]; return { a, b: acc / tot, v: VIS[p] || 'mid', ph: p }; });
}

const samCache = new Map();
function sam(p) {
  const k = [p.pitch, p.speed, p.throat, p.mouth].map(Math.round).join(',');
  if (!samCache.has(k)) {
    samCache.set(k, new SamJs({ pitch: Math.round(p.pitch), speed: Math.round(p.speed), throat: Math.round(p.throat), mouth: Math.round(p.mouth) }));
  }
  return samCache.get(k);
}

/** Render one word to a Float32Array at SR. DC-blocked, click-fixed, silence-trimmed. */
export function renderWord(word, p) {
  let b;
  try { b = sam(p).buf32(word); } catch (e) { b = null; }
  if (!b || !b.length) return null;
  const x = new Float32Array(b.length);
  let prev = 0, y = 0;
  for (let i = 0; i < b.length; i++) {
    const v = b[i] === -0.5 ? 0 : b[i]; // SAM emits stray -0.5 samples at buffer starts
    y = v - prev + 0.995 * y; prev = v; x[i] = y; // one-pole DC blocker
  }
  const win = 220;
  const loud = i => { let m = 0; for (let j = i; j < Math.min(i + win, x.length); j++) m = Math.max(m, Math.abs(x[j])); return m > 0.04; };
  let s = 0, e = x.length;
  while (s < x.length - win && !loud(s)) s += win;
  while (e > s + win && !loud(e - win)) e -= win;
  return x.subarray(Math.max(0, s - 110), Math.min(x.length, e + 110));
}

/** Linear-interpolation resample; rate > 1 = shorter and higher. */
export function resample(src, rate) {
  const n = Math.max(1, Math.floor(src.length / rate)), out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const f = i * rate, k = f | 0, t = f - k;
    out[i] = (src[k] || 0) * (1 - t) + (src[k + 1] || 0) * t;
  }
  return out;
}

/** Short linear fade at one end, in place. */
export function fadeIn(a, ms, rate) {
  const n = Math.min(a.length >> 1, Math.round(rate * ms / 1000));
  for (let i = 0; i < n; i++) a[i] *= i / n;
  return a;
}
export function fadeOut(a, ms, rate) {
  const n = Math.min(a.length >> 1, Math.round(rate * ms / 1000));
  for (let i = 0; i < n; i++) a[a.length - 1 - i] *= i / n;
  return a;
}

/** Short linear fade in/out to avoid clicks at splice points. */
export function fade(a, ms = 4, rate = SR) {
  const n = Math.min(a.length >> 1, Math.round(rate * ms / 1000));
  for (let i = 0; i < n; i++) { const g = i / n; a[i] *= g; a[a.length - 1 - i] *= g; }
  return a;
}

/** Tiny seeded PRNG (mulberry32) so a line replays identically. */
export function rng(seed) {
  return () => {
    seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
