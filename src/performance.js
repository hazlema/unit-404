// Performance builder: text + seed + settings -> { audio, timeline }.
// Renderer-agnostic. The web stage and any future renderer (Godot, etc.) consume the same
// timeline; see docs/PERFORMANCE.md for the JSON format written by performanceToJSON().

import { SR as SAM_RATE, tokenize, visemes, renderWord, resample, fade as fadeEnds, fadeIn, fadeOut, rng } from './speech.js';
import { level } from './kokoro.js';

/** The camera never gets closer than this by itself; a zoom tag may. */
export const ZOOM_MAX = 1.1;
/** The voices come in at one loudness each, SAM's a little above the others. With this they are all as loud as each other, and
    about as loud as YouTube plays a video (-14 LUFS). The same for every line, so a whisper stays one, and so does a shout. */
const VOLUME = { sam: 1.1, neural: 1.4 };
/** What takes no time: it says where the camera or the host looks from here on. */
const silent = k => k.p === 'zoom' || k.p === 'read';
/** A host turns to the paper before reading and looks up right after, so a <read> moves to the front of the pause that the
    sentence itself has there. Not of a pause tag: that one is played the way it was written. */
function ahead(toks) {
  const out = [];
  for (const k of toks) {
    let at = out.length;
    if (k.p === 'read') while (at && ['rest', 'short', 'end', 'zoom'].includes(out[at - 1].p)) at--;
    if (at && out[at - 1].p === 'read') at = out.length; // closed and opened again: that pause is a glance at the camera
    out.splice(at, 0, k);
  }
  return out;
}

/**
 * @param {string} text   script with optional markup (see tokenize)
 * @param {number} seed   per-line seed: same seed + settings = same take
 * @param {object} S      { pitch, speed, throat, mouth, glitch(0..100) }
 * @param {object} counts { patterns, palettes } so background cuts can pick an index; `pattern`, when it is there, does the picking: 0..1 -> index
 * @param {object} speech the script already spoken by a neural voice (NeuralVoice.speak()); null = SAM speaks it here
 */
export function buildPerformance(text, seed, S, counts = { patterns: 8, palettes: 8 }, speech = null) {
  const R = rng(seed), toks = ahead(speech ? speech.toks : tokenize(text)), g = S.glitch / 100;
  const SR = speech ? speech.sampleRate : SAM_RATE, fade = (a, ms) => fadeEnds(a, ms, SR);
  const parts = [], segs = [], kf = [], events = [], reads = [];
  let t = 0, fadeNext = false;
  const push = arr => {
    if (fadeNext && arr.length) { arr = fadeIn(arr.slice(), 3, SR); fadeNext = false; }
    parts.push(arr); const d = arr.length / SR; t += d; return d;
  };
  // Neural speech runs on through word boundaries, so where a glitch cuts in, both sides need a short fade (on
  // copies: the speech is kept for replays). SAM's words start and end in silence and stay as they are.
  const splice = () => {
    if (!speech) return;
    if (parts.length) parts.push(fadeOut(parts.pop().slice(), 3, SR));
    fadeNext = true;
  };
  const gap = sec => push(new Float32Array(Math.round(sec * SR)));
  const pose = (dur, yaw, pitch, roll) => kf.push({ t, dur, yaw, pitch, roll });
  const cut = () => events.push({ t, type: 'bg', pattern: (counts.pattern || (r => Math.floor(r * counts.patterns)))(R()), palette: Math.floor(R() * counts.palettes) });

  // The camera moves in hard steps, never in a glide: from t on, it is z times closer. Shouts and *stars* punch in and
  // stay until the cut at the end of the sentence, whispers creep closer, and a broken set jumps in and out by itself.
  // With a zoom tag in the script, only the tags move it. It rolls its own dice, so a take sounds and moves as it
  // did before there was a camera.
  const Z = rng(seed ^ 0x2004), zooms = [];
  const alone = S.zoom !== false && !toks.some(k => k.p === 'zoom');
  let z = 1, shot = '', creepAt = 0;
  const zoom = (at, to) => {
    while (zooms.length && zooms[zooms.length - 1].t >= at) zooms.pop();
    z = to; zooms.push({ t: at, z });
  };
  const wide = () => { if (alone && z !== 1) zoom(t, 1); shot = ''; };
  const zoomTo = (to, opening) => {
    if (opening) zoom(0, to); // how the take starts, not a move
    else if (to !== z) for (let from = z, k = 1, n = 2 + Math.round(Z()); k <= n; k++) zoom(t + .07 * (k - 1), k === n ? to : from + (to - from) * k / n);
  };
  const camera = (next, hard) => { // at the start of every word
    if (!alone) return;
    if (!next) { if (z === 1 && Z() < g * .15) { zoom(t, 1.05 + Z() * .04); zoom(t + .08 + Z() * .07, 1); } }
    else if (next !== shot) {
      const back = z > 1.03; // close already: out first, or it would not show
      if (back) zoom(t, 1);
      if (next === 'punch') for (let k = 1, n = 2 + Math.round(Z()); k <= n; k++) zoom(t + .07 * (k - !back), 1 + (hard ? .1 : .08) * k / n);
      creepAt = t + .1;
    }
    shot = next;
  };
  const creep = () => { for (; creepAt < t && z < ZOOM_MAX; creepAt += .12 + Z() * .16) zoom(creepAt, Math.min(ZOOM_MAX, z + .005 + Z() * .008)); };

  gap(0.15); // lead-in
  cut();
  let words = 0;
  for (let i = 0; i < toks.length; i++) {
    const tk = toks[i], opening = silent(tk) && toks.slice(0, i).every(k => k.p === 'rest' || silent(k));
    if (tk.p === 'zoom') { zoomTo(tk.to, opening); continue; }
    if (tk.p === 'read') { if (tk.on) reads.push({ t0: opening ? 0 : t, t1: Infinity }); else if (reads.length) reads[reads.length - 1].t1 = t; continue; }
    if (tk.p === 'rest') { push(tk.buf); continue; }
    if (tk.p === 'short') { pose(0.2, (R() - .5) * .1, .02, (R() - .5) * .08); if (tk.buf) push(tk.buf); else gap(0.17); continue; }
    if (tk.p === 'long') { pose(0.4, (R() - .5) * .3, -.05, (R() - .5) * .2); events.push({ t, type: 'glitch', amp: .35 }); gap(0.5); continue; }
    if (tk.p === 'gap') { pose(0.3, (R() - .5) * .2, .03, (R() - .5) * .16); splice(); gap(tk.sec); splice(); continue; }
    if (tk.p === 'end') { pose(0.25, 0, tk.q ? -.06 : .05, tk.q ? .16 : 0); gap(Math.max(0, (tk.x ? 0.3 : 0.34) - (tk.buf ? push(tk.buf) : 0))); cut(); wide(); continue; }

    let buf = tk.buf;
    if (!buf) {
      // intonation: per-word drift, sentence-final contour, emphasis lift (lower SAM pitch = higher voice)
      const next = toks.slice(i + 1).find(k => !silent(k)), last = next && next.p === 'end', q = last && next.q;
      const p = { ...S };
      p.pitch = S.pitch + (R() - .5) * 8 * (0.4 + g) + (last ? (q ? -12 : 8) : 0) + (tk.emph ? -10 : 0);
      p.speed = S.speed + (tk.emph ? 10 : 0);
      buf = renderWord(tk.w, p);
    }
    if (!buf) continue;
    words++;
    const vis = tk.vis || visemes(tk.w), wd = buf.length / SR, word = tk.w;
    const big = tk.emph ? 2.4 : 1;
    pose(0.12, (R() - .5) * .34 * big, (R() - .5) * .14 * big - (tk.emph ? .1 : 0), (R() - .5) * .14 * big);
    if (tk.emph) { cut(); events.push({ t, type: 'glitch', amp: .5 }); events.push({ t, type: 'emphasis', dur: wd }); }

    camera(tk.emph || tk.zoom === 'punch' ? 'punch' : tk.zoom || '', tk.emph && tk.zoom === 'punch');

    // choose a malfunction: 0 = clean, ~50 = every few words, 100 = nearly every word
    const roll = R();
    const chance = tk.force ? 1 : (g ** 1.25) * (0.35 + Math.min(1, wd / 0.5) * 0.6);
    let kind = 'none';
    if (tk.force || roll < chance) {
      const r2 = R();
      kind = tk.force ? 'stutter' : (r2 < 0.72 - g * 0.25 ? 'stutter' : r2 < 0.93 - g * 0.08 ? 'buzz' : 'dive');
    }

    if (kind === 'stutter') {
      splice();
      const cl = Math.min(buf.length, Math.round(SR * Math.max(0.08, Math.min(0.17, wd * 0.33))));
      const chunk = buf.slice(0, cl), reps = 2 + Math.floor(R() * (1 + g * 5));
      for (let k = 0; k < reps; k++) {
        const c = fade(resample(chunk, 1 + 0.07 * k * (R() < .5 ? 1 : -.6)));
        const s0 = t;
        events.push({ t, type: 'glitch', amp: .55 + .2 * g });
        if (k === 0 && R() < .4) events.push({ t, type: 'spark' });
        pose(0.03, (k % 2 ? .12 : -.12) * (0.6 + g), (k % 2 ? -.05 : .04), (k % 2 ? .1 : -.1));
        const d = push(c);
        segs.push({ t0: s0, t1: s0 + d, kind: 'stutter', word, vis, a: 0, b: cl / buf.length });
        gap(0.018);
      }
      pose(0.05, (R() - .5) * .2, 0, (R() - .5) * .1);
      splice();
      const s0 = t, d = push(buf);
      segs.push({ t0: s0, t1: s0 + d, kind: 'word', word, vis, a: 0, b: 1, emph: tk.emph });
    } else if (kind === 'buzz') {
      const mid = Math.floor(buf.length * (0.3 + R() * 0.3)), gl = Math.round(SR * 0.028);
      const grain = fade(buf.slice(mid, mid + gl), 2), loops = 6 + Math.floor(R() * (6 + g * 14));
      let s0 = t, d = push(buf.slice(0, mid));
      segs.push({ t0: s0, t1: s0 + d, kind: 'word', word, vis, a: 0, b: mid / buf.length });
      splice();
      s0 = t;
      events.push({ t, type: 'spark' }); events.push({ t, type: 'buzz' });
      const loopBuf = new Float32Array(gl * loops);
      for (let k = 0; k < loops; k++) { const r = resample(grain, 1 - k * 0.012); loopBuf.set(r.subarray(0, Math.min(r.length, gl)), k * gl); }
      d = push(loopBuf);
      segs.push({ t0: s0, t1: s0 + d, kind: 'buzz', word, vis, a: mid / buf.length, b: mid / buf.length });
      kf.push({ t: s0, dur: 0.02, yaw: (R() - .5) * .3, pitch: .06, roll: (R() - .5) * .35, shake: true, until: s0 + d });
      splice();
      s0 = t; d = push(buf.slice(mid));
      segs.push({ t0: s0, t1: s0 + d, kind: 'word', word, vis, a: mid / buf.length, b: 1 });
      pose(0.04, 0, 0, 0);
    } else if (kind === 'dive') {
      const half = Math.floor(buf.length * 0.45), tail = buf.slice(half), out = [];
      let pos = 0, rate = 1;
      while (pos < tail.length - 1) { out.push(tail[pos | 0]); pos += rate; rate = Math.max(0.45, rate - 0.00012); }
      const s0 = t; let d = push(buf.slice(0, half));
      segs.push({ t0: s0, t1: s0 + d, kind: 'word', word, vis, a: 0, b: .45 });
      splice();
      const s1 = t;
      events.push({ t, type: 'dive' });
      kf.push({ t: s1, dur: out.length / SR, yaw: .05, pitch: .34, roll: .22 });
      d = push(fade(Float32Array.from(out)));
      segs.push({ t0: s1, t1: s1 + d, kind: 'dive', word, vis, a: .45, b: 1 });
      gap(0.12);
      splice();
      events.push({ t, type: 'glitch', amp: 1 }); events.push({ t, type: 'spark' });
      pose(0.03, (R() - .5) * .2, -.04, 0);
    } else {
      const s0 = t, d = push(buf);
      segs.push({ t0: s0, t1: s0 + d, kind: 'word', word, vis, a: 0, b: 1, emph: tk.emph });
    }
    if (shot === 'creep') creep();
    if (!speech) gap(0.035 + R() * 0.03);
  }
  pose(0.3, 0, 0, 0);
  wide();
  gap(0.35);

  // stitch, and set the volume
  const n = parts.reduce((a, p) => a + p.length, 0), raw = new Float32Array(n);
  let o = 0; for (const p of parts) { raw.set(p, o); o += p.length; }
  const audio = level(raw, speech ? VOLUME.neural : VOLUME.sam);

  // 60 Hz loudness envelope (normalized to the 95th percentile) drives mouth openness
  const hop = SR / 60, env = new Float32Array(Math.ceil(n / hop));
  for (let f = 0; f < env.length; f++) {
    let s = 0, c = 0;
    for (let i = Math.floor(f * hop); i < Math.min(n, (f + 1) * hop); i++) { s += audio[i] * audio[i]; c++; }
    env[f] = Math.sqrt(s / (c || 1));
  }
  const sorted = Array.from(env).sort((a, b) => a - b), ref = sorted[Math.floor(sorted.length * 0.95)] || 1;
  for (let f = 0; f < env.length; f++) env[f] = Math.min(1, env[f] / ref);

  events.sort((a, b) => a.t - b.t);
  const dur = n / SR, read = reads.filter(r => r.t1 > r.t0).map(r => ({ t0: r.t0, t1: Math.min(r.t1, dur) }));
  return { text, seed, settings: { ...S }, sampleRate: SR, audio, dur, segs, kf, zooms, reads: read, events, env, words };
}

/** Sample the timeline at time t (seconds). Pure; any renderer can use it. */
export function sampleViseme(perf, t) {
  const seg = perf.segs.find(s => t >= s.t0 && t < s.t1);
  if (!seg) return { seg: null, vis: 'closed', open: 0 };
  const frac = seg.kind === 'buzz' ? seg.a : seg.a + (seg.b - seg.a) * ((t - seg.t0) / (seg.t1 - seg.t0));
  const v = seg.vis.find(x => frac >= x.a && frac < x.b) || seg.vis[seg.vis.length - 1];
  return { seg, vis: v.v, open: perf.env[Math.floor(Math.max(0, t) * 60)] || 0 };
}

/** How close the camera is at time t: 1 = all the way out. It jumps from one value to the next. */
export function sampleZoom(perf, t) {
  let z = 1;
  for (let i = 0; i < perf.zooms.length && perf.zooms[i].t <= t; i++) z = perf.zooms[i].z;
  return z;
}

/** How far down at the paper the host looks at time t: 0 = at the camera, 1 = reading. */
export function sampleRead(perf, t) {
  let most = 0;
  for (const { t0, t1 } of perf.reads) {
    if (t < t0) break;
    const down = at => (t0 ? Math.min(1, (at - t0) / .25) : 1), up = t < t1 || t1 >= perf.dur ? 0 : (t - t1) / .2;
    most = Math.max(most, down(Math.min(t, t1)) - up);
  }
  return most * most * (3 - 2 * most);
}

/** Eased snap-and-hold head pose from keyframes. */
export function samplePose(perf, t) {
  let cur = { yaw: 0, pitch: 0, roll: 0 };
  for (let i = 0; i < perf.kf.length && perf.kf[i].t <= t; i++) {
    const k = perf.kf[i];
    const f = Math.min(1, (t - k.t) / Math.max(0.001, k.dur));
    const e = f < .5 ? 2 * f * f : 1 - ((-2 * f + 2) ** 2) / 2;
    cur = { yaw: cur.yaw + (k.yaw - cur.yaw) * e, pitch: cur.pitch + (k.pitch - cur.pitch) * e, roll: cur.roll + (k.roll - cur.roll) * e };
    if (k.shake && t < k.until) { cur.yaw += Math.sin(t * 90) * .04; cur.roll += Math.cos(t * 77) * .05; }
  }
  return cur;
}

/** Timeline as plain JSON (no audio). Format documented in docs/PERFORMANCE.md. */
export function performanceToJSON(p) {
  const r = x => Math.round(x * 10000) / 10000;
  return {
    format: 'unit404-performance', version: 1,
    text: p.text, seed: p.seed, settings: p.settings,
    sampleRate: p.sampleRate, duration: r(p.dur),
    segments: p.segs.map(s => ({
      t0: r(s.t0), t1: r(s.t1), kind: s.kind, word: s.word, emphasis: !!s.emph,
      span: [r(s.a), r(s.b)], visemes: s.vis.map(v => ({ from: r(v.a), to: r(v.b), viseme: v.v, phoneme: v.ph })),
    })),
    poses: p.kf.map(k => ({ t: r(k.t), dur: r(k.dur), yaw: r(k.yaw), pitch: r(k.pitch), roll: r(k.roll), ...(k.shake ? { shakeUntil: r(k.until) } : {}) })),
    zooms: p.zooms.map(k => ({ t: r(k.t), z: r(k.z) })),
    reads: p.reads.map(k => ({ t0: r(k.t0), t1: r(k.t1) })),
    events: p.events.map(e => ({ ...e, t: r(e.t), ...(e.dur ? { dur: r(e.dur) } : {}) })),
    envelope: { rate: 60, values: Array.from(p.env, v => Math.round(v * 1000) / 1000) },
  };
}

/** 16-bit mono WAV of the performance audio. */
export function wavBlob(p) {
  const n = p.audio.length, SR = p.sampleRate, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, SR, true); v.setUint32(28, SR * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, p.audio[i])) * 32767, true);
  return new Blob([buf], { type: 'audio/wav' });
}
