// Neural speech: tiny-voca (https://github.com/n4ze3m/tiny-voca) and Kokoro voices, run in the browser by voice-worker.js.
//
// SAM speaks word by word. A neural voice needs whole sentences, or it loses its melody. So the script is split into
// sentences, each is spoken in one go, and the model's phoneme durations tell where every word and mouth shape is
// in the audio. performance.js then cuts its glitches in at those word boundaries.
//
// The voices' files live in voice/ (see tools/setup_voice.sh and setup_kokoro.sh) and are not part of the repo.

import { readTags, cue, MARK, TAGS } from './inflect.js';

/** Emphasized words are spoken this many semitones higher. */
export const LIFT = 2.5;
export const NEURAL_DEFAULTS = { pitch: 0, tempo: 1, range: 1, robot: 33 };

/**
 * What can speak besides SAM, best first. `prefix`: of its voices' ids ("kokoro:am_michael"), `dir`: its folder in
 * voice/, `defaults`: its sliders, `first`: the voice to start with.
 */
export const ENGINES = [
  { prefix: 'kokoro:', label: 'Kokoro', dir: 'kokoro/', defaults: { ...NEURAL_DEFAULTS, robot: 0 }, first: 'am_michael' },
  { prefix: 'neural:', label: 'tiny-voca', dir: '', defaults: NEURAL_DEFAULTS },
];
/** The engine of a voice id, null for SAM's. */
export const engineOf = voice => ENGINES.find(e => voice.startsWith(e.prefix)) || null;

/* ---------------- script -> sentences ---------------- */

const ABBREVIATION = /^["'“‘([]*(?:mr|mrs|ms|dr|prof|sr|jr|st|vs|etc|inc|ltd|co|e\.g|i\.e|a\.m|p\.m)\.$/i;
const INITIAL = /^["'“‘([]*[A-HJ-Z]\.$/;
const MARKS = /^[.,;:!?"'“”‘’()[\]«»–—-]+$/;
const END = /[.!?]+["'”’)\]»]*$/;
const SAY = [
  [/(?<![\d.,$£€])404(?!\d|[.,]\d)/g, 'four oh four'], // it is a name here, not a number
  [/(\p{Ll})(\p{Lu}{2,})(?!\p{L})/gu, '$1 $2'], // OpenAI is "open eye" without the space
];

/**
 * Script -> [{ chunks: [{ w, say, emph, force, tags, before }], end, q, x, after }], one entry per sentence.
 * `w` is the word as written, `say` what the voice is given, `tags` its inflections [{ name, id }] (see inflect.js),
 * `before` and `after` the pauses, zooms and reads around it, ready as tokens. Markup as in speech.js tokenize(), but decimals, prices and abbreviations
 * stay whole: this voice can read them.
 */
export function parseScript(text) {
  const { text: plain, marks } = readTags(text), spans = new Map();
  let next = [], cues = []; // tags, and pauses, zooms and reads, waiting for a word
  const apply = c => {
    const m = marks[c.charCodeAt(0) - 0xE000];
    if (cue(m)) cues.push(cue(m));
    else if ('close' in m) spans.delete(m.close);
    else if (m.span) spans.set(m.id, { name: m.open, id: m.id });
    else next.push({ name: m.open, id: m.id });
  };
  const script = [], raws = plain.replace(/\.{3,}|…/g, ' ... ').split(/\s+/).filter(Boolean);
  let chunks = [], emph = false;
  const flush = end => {
    if (!chunks.length) return;
    const last = chunks[chunks.length - 1];
    if (!/[.!?…,;:]["'”’)\]»]*$/.test(last.say)) last.say += '.'; // without a mark the last word breaks off
    const mark = end ? (last.say.match(END) || [''])[0] : '';
    script.push({ chunks, end, q: mark.includes('?'), x: mark.includes('!'), after: [] });
    chunks = [];
  };
  raws.forEach((written, i) => {
    // Tags in front of the word or in it are for this word; what stands behind its first letter otherwise comes after it.
    const [, lead, body, tail] = written.match(/^([\uE000-\uF8FF]*)(.*?)([\uE000-\uF8FF]*)$/su);
    const inner = body.match(MARK) || [], start = body.search(/[\p{L}\p{N}]/u), raw = body.replace(MARK, '');
    const early = c => 'open' in marks[c.charCodeAt(0) - 0xE000] || body.indexOf(c) < start;
    for (const c of [...lead, ...inner.filter(early)]) apply(c);
    if (raw) word(raw, i);
    for (const c of [...inner.filter(c => !early(c)), ...tail]) apply(c);
  });
  function word(raw, i) {
    if (raw === '...') {
      if (chunks.length) { chunks[chunks.length - 1].say += '...'; flush(false); }
      if (!script.length) return;
      const { after } = script[script.length - 1];
      after.push(...cues); cues = [];
      if (!after.some(k => k.p === 'long')) after.push({ p: 'long' });
      return;
    }
    let say = raw.replace(/[*~]/g, '');
    if (!say) return;
    if (MARKS.test(say)) { // a mark standing on its own belongs to the word before it
      if (!chunks.length) return;
      chunks[chunks.length - 1].say += (/^[–—-]/.test(say) ? ' ' : '') + say;
    } else {
      let on = emph;
      for (const c of raw) { if (c === '*') emph = !emph; on = on || emph; }
      for (const [from, to] of SAY) say = say.replace(from, to);
      const last = chunks[chunks.length - 1];
      if (last && cues.some(k => k.p === 'gap') && !/[.!?…,;:—–-]["'”’)\]»]*$/.test(last.say)) last.say += ','; // a pause is phrased as a break
      const w = raw.replace(/[*~]/g, '').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
      chunks.push({ w: w || say, say, emph: on, force: /^[^\p{L}\p{N}]*~/u.test(raw), tags: [...spans.values(), ...next], before: cues });
      next = []; cues = [];
    }
    say = chunks[chunks.length - 1].say;
    const number = /^no\.$/i.test(say) && /^\d/.test(raws[i + 1] || '');
    if (END.test(say) && !ABBREVIATION.test(say) && !INITIAL.test(say) && !number) flush(true);
  }
  flush(true);
  if (script.length) script[script.length - 1].after.push(...cues);
  return script;
}

/* ---------------- phoneme durations -> words and mouth shapes ---------------- */

// Phoneme -> viseme; a glide between two shapes lists both.
const VIS = {};
for (const [v, list] of Object.entries({
  closed: 'm b p', fv: 'f v', teeth: 's z ʃ ʒ tʃ dʒ t d θ ð n ɾ n̩',
  round: 'w ʊ uː ɔ ɔː oː oʊ ɔːɹ oːɹ ʊɹ', wide: 'i iː ɪ ᵻ ɛ æ eɪ j ɪɹ ɛɹ', open: 'ɑː ʌ ə ɐ ɚ ɜː ɑːɹ', mid: 'k ɡ h ŋ l ɹ ʔ əl',
})) for (const ph of list.split(' ')) VIS[ph] = [v];
Object.assign(VIS, { aɪ: ['open', 'wide'], aʊ: ['open', 'round'], ɔɪ: ['round', 'wide'], iə: ['wide', 'open'], aɪɚ: ['open', 'wide', 'open'], aɪə: ['open', 'wide', 'open'] });

/** Phones [{ ph, from, to }] inside a word [from, to) -> the { a, b, v, ph } spans sampleViseme() reads. */
export function visemeSpans(phones, from, to) {
  const out = [], at = x => (x - from) / (to - from);
  phones.forEach((p, i) => {
    const a = i ? at(p.from) : 0, b = i + 1 < phones.length ? at(phones[i + 1].from) : 1, shapes = VIS[p.ph] || ['mid'];
    shapes.forEach((v, k) => out.push({ a: k ? a + (b - a) * k / shapes.length : a, b: k + 1 < shapes.length ? a + (b - a) * (k + 1) / shapes.length : b, v, ph: p.ph }));
  });
  return out;
}

/** Phoneme symbols by id. */
export const phoneNames = config => Object.entries(config.vocab).reduce((names, [s, id]) => { names[id] = s; return names; }, []);

/**
 * Which phonemes make up each written word: [{ chunks: [index, …], tokens: [index into ids, …] }]. The phonemizer says several words for some ("404") and runs others together ("have been"), so it counts the
 * spoken words up to each written one (`piece.ends`). Written words that add none share the stretch of the one before.
 */
export function phoneWords({ ids, ends }, names) {
  const groups = [], out = [];
  let open = null, done = 0, waiting = [];
  ids.forEach((id, i) => {
    if (/\p{L}/u.test(names[id]) && !/^<(?!unk)/.test(names[id])) {
      if (!open) groups.push(open = []);
      open.push(i);
    } else open = null;
  });
  ends.forEach((end, k) => {
    const g = k === ends.length - 1 ? groups.length : Math.min(groups.length, Math.max(done, end));
    if (g > done) {
      out.push({ chunks: [...waiting, k], tokens: groups.slice(done, g).flat() });
      done = g; waiting = [];
    } else if (out.length) out[out.length - 1].chunks.push(k);
    else waiting.push(k);
  });
  return out;
}

/** Where each written word is in a piece's audio: [{ chunks: [index, …], from, to, vis }], in samples. */
export function units(piece, config) {
  const names = phoneNames(config), at = [0];
  for (const d of piece.durations) at.push(at[at.length - 1] + d * config.hop);
  return phoneWords(piece, names).map(({ chunks, tokens }) => {
    const phones = tokens.map(i => ({ ph: names[piece.ids[i]], from: at[i], to: at[i + 1] }));
    const from = phones[0].from, to = phones[phones.length - 1].to;
    return { chunks, from, to, vis: visemeSpans(phones, from, to) };
  });
}

/* ---------------- robot ---------------- */

/** Voice in a tin can: ring modulation, a short metallic echo, and 8 kHz / few-level sampling. amount 0..1. */
export function robot(x, rate, amount) {
  if (!(amount > 0)) return x;
  const n = x.length, y = new Float32Array(n), out = new Float32Array(n), delay = Math.round(rate * .006), hold = Math.max(1, Math.round(rate / 8000));
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const s = Math.sin(2 * Math.PI * 55 * i / rate);
    y[i] = x[i] * (.6 + .4 * (s > 0 ? 1 : s < 0 ? -1 : 0));
  }
  const can = y.slice();
  for (let i = delay; i < n; i++) can[i] += .55 * y[i - delay];
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(can[i]));
  const step = peak / 40 || 1;
  for (let i = 0; i < n; i++) out[i] = x[i] * (1 - amount) + Math.round(can[i - i % hold] / step) * step * amount;
  return out;
}

/* ---------------- spoken pieces -> tokens for buildPerformance() ---------------- */

/** The middle of the quietest stretch of `size` samples in audio[from, to); `to` when there is no room for one. */
function quietest(audio, from, to, size) {
  let best = to, least = Infinity;
  for (let i = from; i + size <= to; i += size >> 1) {
    let sum = 0;
    for (let k = i; k < i + size; k++) sum += audio[k] * audio[k];
    if (sum < least) { least = sum; best = i + (size >> 1); }
  }
  return best;
}

/**
 * @param script  from parseScript()
 * @param pieces  from the worker: { u, first, ids, durations, ends, audio, lifted }, in order
 * @param amount  robot 0..1
 * @returns { sampleRate, toks }: words { w, emph, force, zoom, buf, vis } and pauses { p: rest|short|end|long, buf }.
 *   (or { p: 'gap', sec } for silence from a pause tag), { p: 'zoom', to } and { p: 'read', on }. The bufs of a sentence, one after another, are exactly the
 *   sentence as it was spoken.
 */
export function assemble(script, pieces, config, amount) {
  const toks = [], rate = config.sample_rate;
  script.forEach((line, u) => {
    const own = pieces.filter(p => p.u === u);
    own.forEach((piece, n) => {
      const words = units(piece, config).map(x => {
        const chunks = x.chunks.map(k => line.chunks[piece.first + k]);
        return { ...x, w: chunks.map(c => c.w).join(' '), emph: chunks.some(c => c.emph), force: chunks.some(c => c.force), say: chunks[chunks.length - 1].say, before: chunks.flatMap(c => c.before || []),
          zoom: chunks.flatMap(c => c.tags || []).map(t => TAGS[t.name].zoom).find(Boolean) || '' };
      });
      let audio = piece.audio;
      if (piece.lifted) { // same durations, so the higher take lines up sample for sample
        audio = audio.slice();
        for (const { from, to } of words.filter(w => w.emph)) {
          const edge = Math.min(96, (to - from) >> 2);
          for (let i = from; i < to; i++) {
            const g = Math.min(1, (i - from) / edge, (to - 1 - i) / edge);
            audio[i] = g === 1 ? piece.lifted[i] : audio[i] * (1 - g) + piece.lifted[i] * g;
          }
        }
      }
      audio = robot(audio, rate, amount);
      let pos = 0;
      const pause = (to, p) => { if (to > pos) toks.push({ p, buf: audio.subarray(pos, to) }); pos = to; };
      const kind = w => (w && /[,;:–—-]["'”’)\]»]*$/.test(w.say) ? 'short' : 'rest');
      words.forEach((w, i) => {
        // A word rings out a little, and the next one can start a moment before its time. Silence from a tag must not cut
        // into either: it goes to the quietest spot between them, or in front of the whole sentence.
        const first = w.before.findLastIndex(k => k.p === 'gap') + 1, after = pos;
        if (first && i) pause(quietest(audio, pos, w.from, config.hop), kind(words[i - 1]));
        toks.push(...w.before.slice(0, first));
        pause(w.from, pos > after ? 'rest' : kind(words[i - 1]));
        toks.push(...w.before.slice(first));
        toks.push({ w: w.w, emph: w.emph, force: w.force, zoom: w.zoom, buf: audio.subarray(w.from, w.to), vis: w.vis });
        pos = w.to;
      });
      if (n === own.length - 1 && line.end) toks.push({ p: 'end', q: line.q, x: line.x, buf: audio.subarray(pos) });
      else pause(audio.length, kind(words[words.length - 1]));
    });
    if (own.length) toks.push(...line.after);
  });
  return { sampleRate: rate, toks };
}

/* ---------------- the voice ---------------- */

export class NeuralVoice {
  /** The voices of an engine, or null when it is not installed. */
  static async find({ dir } = { dir: '' }, base = 'voice/') {
    const json = async name => { const r = await fetch(base + name); if (!r.ok) throw new Error(name); return r.json(); };
    try {
      const config = await json('assets/config.json');
      // Kokoro reads what tiny-voca's phonemizer writes, so its words and mouth shapes are in that one's symbols.
      return new NeuralVoice(dir ? { ...await json(dir + 'config.json'), vocab: config.vocab } : config, new URL(base, location.href).href, dir);
    } catch (e) { return null; }
  }

  constructor(config, base, dir = '') {
    this.config = config; this.base = base; this.dir = dir;
    this.names = config.voices;   // e.g. ['REX']
    this.inflects = false;        // once loaded: does the model take inflections?
    this.onstatus = () => {};
    this.loading = null; this.calls = new Map(); this.next = 1; this.cache = new Map();
  }

  /** Start the worker; resolves when it can speak. Safe to call again, also after a failure. */
  load() {
    return this.loading ||= new Promise((resolve, reject) => {
      // A new address every time: browsers may take a worker from their cache even on a hard reload, and after an
      // update the new page then talks to an old worker, which ignores what it does not know.
      const worker = this.worker = new Worker(new URL(`./voice-worker.js?fresh=${Date.now()}`, import.meta.url));
      const fail = message => {
        const e = new Error(message);
        worker.terminate(); this.loading = null; reject(e);
        for (const c of this.calls.values()) c.reject(e);
        this.calls.clear();
      };
      worker.onerror = e => { e.preventDefault(); fail(e.message || 'the voice worker did not start'); };
      worker.onmessage = ({ data: m }) => {
        if (m.type === 'status') this.onstatus(m.text);
        else if (m.type === 'ready') { this.inflects = m.inflects; resolve(); }
        else if (m.type === 'failed') fail(m.message);
        else {
          const call = this.calls.get(m.id);
          this.calls.delete(m.id);
          if (m.type === 'spoken') call.resolve(m.pieces); else call.reject(new Error(m.message));
        }
      };
      worker.postMessage({ type: 'load', base: this.base, model: this.dir });
    });
  }

  /** Script text -> { sampleRate, toks } for buildPerformance(). The last few are kept, so a replay is instant. */
  async speak(text, name, { pitch, tempo, range, robot: amount }) {
    const key = JSON.stringify([text, name, pitch, tempo, range, amount]);
    let speech = this.cache.get(key);
    if (speech) this.cache.delete(key); // put back below as the newest
    else {
      const script = parseScript(text), r = amount / 100;
      let pieces = [];
      if (script.length) {
        await this.load();
        pieces = await new Promise((resolve, reject) => {
          const id = this.next++;
          this.calls.set(id, { resolve, reject });
          this.worker.postMessage({
            type: 'speak', id, voice: Math.max(0, this.names.indexOf(name)), speed: tempo,
            shift: pitch * Math.LN2 / 12, lift: LIFT * Math.LN2 / 12, range: range * (1 - .85 * r), // log F0; a robot is monotone
            lines: script.map(l => ({ says: l.chunks.map(c => c.say), emph: l.chunks.map(c => c.emph), tags: l.chunks.map(c => c.tags) })),
          });
        });
      }
      speech = assemble(script, pieces, this.config, r);
    }
    this.cache.set(key, speech);
    if (this.cache.size > 6) this.cache.delete(this.cache.keys().next().value);
    return speech;
  }
}
