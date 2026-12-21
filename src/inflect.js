// Inflection tags: how a word is said, written into the script. The README lists them for people.
//
//   <rise>Really? You checked it <slow>twice</slow>, and <whisper>nobody told me</whisper>. <long pause> Well.
//
// A tag works on the next word; closed, it works on everything up to the closing tag. Pauses, <zoom:1> .. <zoom:5>
// and <read> stand where they are written and have nothing to do with the voice, so SAM does them as well. readTags() finds them,
// neural.js parseScript() hangs them on the words, and shape() turns them into settings for each phoneme, which a
// model exported by tools/export_voice.py understands.

/**
 * What a tag does to the phonemes of its word(s):
 *   bend     semitones up or down, as a contour from the start to the end of the tagged words
 *   each     the contour starts over at every word
 *   melody   how much of the sentence's own pitch movement is left (1 = all, 0 = flat)
 *   stretch  length; `hold` is length too, but of the stressed vowel only
 *   gain     loudness, in dB
 *   bright   0 .. 0.8: how far the highs stand out, as in a raised voice
 *   breath   0 = voice, 1 = whisper
 *   zoom     what the camera does meanwhile: 'punch' in, or 'creep' closer (see performance.js)
 * `does` is the description in the app.
 */
export const TAGS = {
  rise:    { does: 'slides up: a question, disbelief', bend: [-2, 1, 9], melody: .3, stretch: 1.15 },
  fall:    { does: 'slides down: final, disappointed', bend: [5, 0, -6], melody: .3, stretch: 1.15 },
  high:    { does: 'higher', bend: [5, 5] },
  low:     { does: 'lower', bend: [-5, -5] },
  flat:    { does: 'no melody, deadpan', bend: [0, 0], melody: 0 },
  bounce:  { does: 'up and down on every word, sing-song', bend: [-2, 6, -2], melody: .3, stretch: 1.1, each: true },
  slow:    { does: 'slower', stretch: 1.5 },
  fast:    { does: 'faster', stretch: .65 },
  stretch: { does: 'holds the vowel: sooo', hold: 3 },
  loud:    { does: 'louder, pushed', bend: [2, 2], gain: 5, bright: .5, zoom: 'punch' },
  soft:    { does: 'quieter, gentle', gain: -5, breath: .3 },
  whisper: { does: 'whispered', breath: 1, stretch: 1.1, gain: 3, bright: .7, zoom: 'creep' },
};
/** Silence, in seconds. These stand on their own. */
export const PAUSES = {
  'short pause': { does: 'a beat', sec: .35 },
  'long pause':  { does: 'a dramatic one', sec: 1 },
};
/** The camera: <zoom:1> is all the way out, <zoom:5> a close-up. It stays there until the next one. */
export const ZOOMS = { 1: 1, 2: 1.2, 3: 1.4, 4: 1.7, 5: 2.1 };
/** The host looks down, as if at a sheet of paper, until </read> or the end of the line. */
export const READ = { does: 'looks down and reads from the paper, until </read>' };
/** Other spellings, as used by other voices' tags. */
export const ALIASES = {
  pause: 'short pause', whispers: 'whisper', whispering: 'whisper', slowly: 'slow', quickly: 'fast',
};

/* ---------------- text -> marks ---------------- */

const TAG = /<\s*(\/?)\s*([a-z]+(?:[ _-][a-z]+)?)(?:\s*[:=]?\s*(\d+))?\s*\/?>/gi;
// While the script is cut into words, each tag is one character from Unicode's private area: it sticks to its place.
const FIRST = 0xE000, MOST = 0x1900;
export const MARK = /[\uE000-\uF8FF]/g;

/**
 * Script -> { text, marks, unknown }. In `text` every tag is one private character c; marks[c.charCodeAt(0) - 0xE000]
 * says which: { open: name, id, span } (`span`: it is closed further on), { close: id }, { pause: seconds }, { zoom: how close } or { read: true or false }.
 * Tags nobody knows are left out of the text, and listed in `unknown` by name.
 */
export function readTags(script) {
  const marks = [], unknown = new Set(), zooms = [ZOOMS[1]];
  let reading = false;
  const text = script.replace(MARK, '').replace(TAG, (_, slash, written, number) => {
    const plain = written.toLowerCase().replace(/[_-]/, ' '), name = ALIASES[plain] || plain;
    const put = mark => (marks.length < MOST ? String.fromCharCode(FIRST + marks.push(mark) - 1) : '');
    if (name === 'zoom' && (slash || ZOOMS[number])) { // closed, it goes back to the one before
      if (!slash) zooms.push(ZOOMS[number]); else if (zooms.length > 1) zooms.pop(); else return '';
      return put({ zoom: zooms[zooms.length - 1] });
    }
    if (number) { unknown.add(`${plain}:${number}`); return ''; }
    if (name === 'read') return reading === !slash ? '' : put({ read: reading = !slash });
    if (Object.hasOwn(PAUSES, name)) return slash ? '' : ` ${put({ pause: PAUSES[name].sec })} `;
    if (!Object.hasOwn(TAGS, name)) { unknown.add(plain); return ''; }
    if (!slash) return put({ open: name, id: marks.length, span: false });
    const start = marks.findLast(m => m.open === name && !m.span); // the nearest one still open
    if (!start) return '';
    start.span = true;
    return put({ close: start.id });
  });
  return { text, marks, unknown: [...unknown] };
}

/* ---------------- the marks without angle brackets ---------------- */

const LETTER = /[A-Za-z0-9']/;
/**
 * The Mark buttons of the script box: stars for emphasis, a tilde for a stutter, dots for a long pause.
 * What a button puts where: { from, to, text, pick }. Stars and tildes go on the selected words, or on the word the
 * cursor is in; words that have them lose them. `pick`: the part of `text` to select afterwards, so that a second click
 * undoes the first. With no word there, a stand-in is put in, ready to be typed over.
 */
export function markText(value, from, to, mark) {
  if (mark === 'dots') { // after the selection, with a space on either side
    const before = to > 0 && !/\s/.test(value[to - 1]), after = to < value.length && !/\s/.test(value[to]);
    return { from: to, to, text: `${before ? ' ' : ''}...${after ? ' ' : ''}` };
  }
  if (from === to) { while (from > 0 && LETTER.test(value[from - 1])) from--; while (to < value.length && LETTER.test(value[to])) to++; }
  if (from === to) return { from, to, text: mark === 'emphasis' ? '*word*' : '~word', pick: [1, 5] };
  if (mark === 'emphasis') {
    if (value[from - 1] === '*' && value[to] === '*') { from--; to++; } // the stars around it count
    const words = value.slice(from, to), bare = words.replace(/^\*|\*$/g, '');
    return /^\*.*\*$/s.test(words) ? { from, to, text: bare, pick: [0, bare.length] } : { from, to, text: `*${words}*`, pick: [1, 1 + words.length] };
  }
  if (value[from - 1] === '~') from--;
  const words = value.slice(from, to);
  const text = words.split(/\s+/).every(w => w.startsWith('~')) ? words.replace(/(^|\s)~/g, '$1') : words.replace(/(^|\s)(?=[A-Za-z0-9'*])/g, '$1~');
  return { from, to, text, pick: [0, text.length] };
}

/** A pause, a zoom or a <read> as a token of the script, null for any other mark. */
export const cue = m => (m.pause ? { p: 'gap', sec: m.pause } : m.zoom ? { p: 'zoom', to: m.zoom } : 'read' in m ? { p: 'read', on: m.read } : null);

/** The script without its tags. */
export const untag = script => readTags(script).text.replace(MARK, '').replace(/ {2,}/g, ' ').trim();

/* ---------------- marks -> phoneme settings ---------------- */

const VOWEL = /^[aeiouæɐɑɔəɚɛɜɪʊʌᵻ]/;
const VOICELESS = /^[ptkfθsʃhʔ]/; // no pitch to hear in these
const SEMITONE = Math.LN2 / 12, DB = Math.LN10 / 20; // the model counts pitch and loudness in natural logs

/** The height at x (0..1) of a line through evenly spaced points. */
function contour(points, x) {
  const at = x * (points.length - 1), i = Math.min(points.length - 2, Math.floor(at));
  return points[i] + (points[i + 1] - points[i]) * (at - i);
}

/**
 * @param piece { ids, stress } from the phonemizer
 * @param words from neural.js phoneWords(): [{ chunks: [written word, …], tokens: [index into ids, …] }]
 * @param tags  for each written word the tags on it: [[{ name, id }, …], …]; the same id on several words is one span
 * @param names phoneme symbols by id
 * @returns the extra inputs of the model, one value per phoneme (three for `bend`), or null when nothing is tagged
 */
export function shape({ ids, stress }, words, tags, names) {
  const spans = new Map(); // id -> { name, words: [[token, …], …] }
  for (const w of words) for (const t of w.chunks.flatMap(k => tags[k] || [])) {
    const span = spans.get(t.id) || { name: t.name, words: [] };
    if (!span.words.includes(w.tokens)) span.words.push(w.tokens);
    spans.set(t.id, span);
  }
  if (!spans.size) return null;
  const n = ids.length, fill = v => new Float32Array(n).fill(v), vowel = i => VOWEL.test(names[ids[i]]);
  const out = { bend: new Float32Array(3 * n), melody: fill(1), stretch: fill(1), gain: fill(0), bright: fill(0), breath: fill(0) };
  for (const { name, words: own } of spans.values()) {
    const tag = TAGS[name];
    // One contour over the whole span, or one per word, laid out along the sounds that have a pitch; a vowel lasts
    // longer. What lies between the words (a comma) goes along with it.
    for (const part of tag.each ? own : [own.flat()]) {
      const from = part[0], to = part[part.length - 1], size = i => (vowel(i) ? 2.2 : VOICELESS.test(names[ids[i]]) ? 0 : 1) * out.stretch[i];
      let total = 0, done = 0;
      for (let i = from; i <= to; i++) total += size(i);
      for (let i = from; i <= to; i++) {
        if (tag.bend) for (const k of [0, 1, 2]) out.bend[3 * i + k] += SEMITONE * contour(tag.bend, Math.min(1, (done + size(i) * k / 2) / (total || 1)));
        done += size(i);
      }
      for (let i = from; i <= to; i++) {
        out.melody[i] *= tag.melody ?? 1;
        out.stretch[i] *= tag.stretch ?? 1;
        out.gain[i] += DB * (tag.gain ?? 0);
        for (const k of ['bright', 'breath']) out[k][i] = Math.max(out[k][i], tag[k] ?? 0);
      }
    }
    if (tag.hold) for (const word of own) {
      const vowels = word.filter(vowel), held = [1, 2].map(s => vowels.filter(i => stress[i] === s)).find(v => v.length) || vowels;
      for (const i of held) out.stretch[i] *= tag.hold;
    }
  }
  return out;
}
