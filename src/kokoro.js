// Kokoro (https://github.com/hexgrad/kokoro) behind tiny-voca's phonemizer: phonemes in Kokoro's spelling, and Kokoro's
// timing back in phonemes. With that, everything in neural.js and inflect.js works for both. voice-worker.js runs it.
//
// Kokoro reads one token per character: a diphthong has a letter of its own, a stress mark is a token, and so is the
// space between words. `owner` says for every token which phoneme it came from.

const SPELL = {
  eɪ: 'A', aɪ: 'I', ɔɪ: 'Y', oʊ: 'O', aʊ: 'W', tʃ: 'ʧ', dʒ: 'ʤ', iː: 'i', uː: 'u', ɑː: 'ɑ', ɔː: 'ɔ', oː: 'ɔ', ɜː: 'ɜɹ', ɚ: 'əɹ',
  ɑːɹ: 'ɑɹ', ɔːɹ: 'ɔɹ', oːɹ: 'ɔɹ', aɪɚ: 'Iəɹ', aɪə: 'Iə', əl: 'ᵊl', 'n̩': 'ᵊn', ɾ: 'T', ʔ: 't', '<unk>': 'ə',
};
const STRESS = ['', 'ˈ', 'ˌ'];
const isSound = name => /\p{L}/u.test(name) && !/^<(?!unk)/.test(name);

/** Half-frames of 300 samples. Kokoro reports its sounds this much late (its own code takes off the same). */
export const LEAD = 6;
/** The silence left around a sentence, in half-frames. Kokoro's own is long: fine for one sentence, not between them. */
export const BEFORE = 4, BEHIND = 26;

/**
 * @param piece { ids, stress } from the phonemizer, <bos> and <eos> included
 * @param names phoneme symbols by id
 * @param vocab Kokoro's characters -> token
 * @returns { tokens, owner }, one owner (an index into ids) per token; the owners never go back
 */
export function toTokens({ ids, stress }, names, vocab) {
  const name = i => names[ids[i]] || '', last = ids.length - 1, tokens = [0], owner = [0];
  let apart = true, quoted = false; // apart: nothing said yet, or a space since the last word
  const put = (text, i) => { for (const c of text) if (vocab[c]) { tokens.push(vocab[c]); owner.push(i); } };
  // "I", "I'm", "I'll": Kokoro learned them with a light stress, and swallows them at the start of a sentence without it.
  const faint = i => {
    if (name(i) !== 'aɪ' || isSound(name(i - 1))) return false;
    for (let k = i; isSound(name(k)); k++) if (stress[k]) return false;
    return true;
  };
  const space = i => { if (!apart) put(' ', i); apart = true; };
  for (let i = 1; i < last; i++) {
    const ph = name(i), next = name(i + 1);
    if (isSound(ph)) {
      if (!isSound(name(i - 1))) space(i - 1); // a mark parts two words without a <sp>
      let text = SPELL[ph] || ph;
      if (ph === 'ɾ' && !isSound(next)) text = 't';
      if (ph === 'n̩' && name(i - 1) === 'ʔ') text = 'n';
      if (next === 'ɹ' && text.length > 1) text = text.replace(/ɹ$/, '');
      put(STRESS[stress[i] || (faint(i) ? 2 : 0)] + text, i);
      apart = false;
    } else if (ph === '<sp>') space(i);
    else if (ph === '"' || ph === '(') {
      const opens = ph === '(' || (!quoted && isSound(next));
      if (opens) space(i);
      put(ph === '(' ? ph : opens ? '“' : '”', i);
      if (ph === '"') quoted = opens;
    } else put(ph, i);
  }
  tokens.push(0); owner.push(last);
  return { tokens, owner };
}

/** Kokoro's whisper is hiss, and louder than its voice. This much less (natural log, 7 dB) makes it a whisper again. */
export const HUSH = 7 * Math.LN10 / 20;

/** The settings from inflect.js shape(), one value per phoneme (three for `bend`) -> the same per token. */
export function perToken(settings, owner) {
  const count = new Map(), nth = owner.map(o => { const k = count.get(o) || 0; count.set(o, k + 1); return k; });
  return Object.fromEntries(Object.entries(settings).map(([key, own]) => {
    if (key === 'gain') return [key, Float32Array.from(owner, o => own[o] - (settings.breath?.[o] >= .5 ? HUSH : 0))];
    if (key !== 'bend') return [key, Float32Array.from(owner, o => own[o])];
    const at = (o, x) => (x < .5 ? own[3 * o] + (own[3 * o + 1] - own[3 * o]) * 2 * x : own[3 * o + 1] + (own[3 * o + 2] - own[3 * o + 1]) * (2 * x - 1));
    return [key, Float32Array.from(owner.flatMap((o, i) => [0, .5, 1].map(k => at(o, (nth[i] + k) / count.get(o)))))];
  }));
}

/**
 * Emphasized words, `by` higher (natural log). REX speaks a second take for this; Kokoro can bend the words in place.
 * @param settings from shape(), or null: nothing tagged
 * @param words from neural.js phoneWords()
 * @param emph per written word
 * @param n number of phonemes
 * @returns the settings, null when there is still nothing to set
 */
export function emphasize(settings, words, emph, by, n) {
  const lifted = words.filter(w => w.chunks.some(k => emph[k]));
  if (!lifted.length) return settings;
  const out = { ...(settings || neutral(n)) };
  out.bend = out.bend.slice();
  for (const { tokens } of lifted) for (const i of tokens) for (const k of [0, 1, 2]) out.bend[3 * i + k] += by;
  return out;
}
/** Settings that change nothing, for n phonemes. */
export function neutral(n) {
  const fill = v => new Float32Array(n).fill(v);
  return { bend: new Float32Array(3 * n), melody: fill(1), stretch: fill(1), gain: fill(0), bright: fill(0), breath: fill(0) };
}

/** Frames per token -> half-frames per phoneme. A space goes to the sounds on either side, as Kokoro's own code does. */
export function timing(frames, owner, ids, names) {
  const out = new Array(ids.length).fill(0), last = ids.length - 1;
  owner.forEach((o, i) => { out[o] += 2 * frames[i]; });
  ids.forEach((id, i) => {
    if (names[id] !== '<sp>') return;
    out[i - 1] += out[i] / 2; out[i + 1] += out[i] / 2; out[i] = 0;
  });
  const lead = Math.min(LEAD, out[0]);
  out[0] -= lead; out[last] += lead;
  return out;
}

/**
 * In front of a comma or at the end of a sentence, Kokoro counts much of the pause as part of the last sound. Give what
 * is quiet there to the mark, or the word would seem to last that much longer.
 */
export function settle(audio, durations, ids, names, hop) {
  const loud = [];
  for (let i = 0; i + hop <= audio.length; i += hop) {
    let sum = 0;
    for (let k = i; k < i + hop; k++) sum += audio[k] * audio[k];
    loud.push(Math.sqrt(sum / hop));
  }
  const floor = .02 * loud.reduce((a, b) => Math.max(a, b), 0), out = durations.slice(), rest = 2; // a word may ring out a little
  let end = 0;
  durations.forEach((d, i) => {
    end += d;
    if (!floor || !isSound(names[ids[i]]) || i + 1 >= ids.length || isSound(names[ids[i + 1]]) || names[ids[i + 1]] === '<sp>') return;
    let quiet = 0;
    while (quiet < d && loud[end - 1 - quiet] < floor) quiet++;
    const over = Math.min(d - 1, quiet - rest);
    if (over > 0) { out[i] -= over; out[i + 1] += over; }
  });
  return out;
}

/** Shorten the silence in front of the first sound and behind the last one. `hop`: samples per half-frame. */
export function trim(audio, durations, ids, names, hop) {
  const sounds = ids.flatMap((id, i) => (isSound(names[id]) ? [i] : []));
  if (!sounds.length) return { audio, durations };
  const out = durations.slice();
  const cut = (order, keep) => { // from the outside in; returns how much went
    let over = Math.max(0, order.reduce((sum, i) => sum + out[i], 0) - keep);
    const all = over;
    for (const i of order) { const d = Math.min(over, out[i]); out[i] -= d; over -= d; }
    return all;
  };
  const span = (from, to) => Array.from({ length: to - from }, (_, k) => from + k);
  const front = cut(span(0, sounds[0]), BEFORE), back = cut(span(sounds.at(-1) + 1, ids.length).reverse(), BEHIND);
  return { audio: front || back ? audio.subarray(front * hop, audio.length - back * hop) : audio, durations: out };
}

/** Louder by a factor (tools/export_kokoro.py finds one for every voice). What would clip bends towards 1 instead. */
export const level = (audio, factor) => audio.map(v => {
  const x = v * factor, size = Math.abs(x);
  return size <= .8 ? x : Math.sign(x) * (.8 + .2 * Math.tanh((size - .8) / .2));
});
