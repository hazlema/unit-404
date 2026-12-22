import test from 'node:test';
import assert from 'node:assert/strict';
import { toTokens, HUSH, perToken, emphasize, timing, settle, trim, level, LEAD, BEFORE, BEHIND } from '../src/kokoro.js';

// The phonemizer's symbols, and Kokoro's; ids are made up, only the names matter.
const names = ['<pad>', '<bos>', '<eos>', '<sp>', '<unk>', ',', '.', '?', "'", '"', '—', '…', '(', ')', 'm', 's', 't', 'h', 'w', 'ɹ', 'ɾ', 'ʔ', 'tʃ', 'dʒ', 'aɪ', 'eɪ', 'oʊ', 'ɔɪ', 'aʊ', 'iː', 'uː', 'ɑː', 'ɔː', 'ɜː', 'ɚ', 'ʊɹ', 'əl', 'n̩', 'ə', 'ɪ', 'ʌ', 'b', 'aɪɚ'];
const vocab = Object.fromEntries([...';:,.!?—…"()“” AIOWYTbdfhijklmnpstuvwzæðŋɑɐɔəɛɜɡɪɹʃʊʌʒʤʧθᵊᵻˈˌ'].map((c, i) => [c, i + 1]));
const chars = Object.fromEntries(Object.entries(vocab).map(([c, i]) => [i, c]));
/** 'm ˈaɪ <sp> t' -> { ids, stress } with <bos> and <eos> */
const piece = text => {
  const parts = ['<bos>', ...text.split(' '), '<eos>'];
  return { ids: parts.map(p => { const i = names.indexOf(p.replace(/^[ˈˌ]/, '')); assert.ok(i >= 0, p); return i; }), stress: parts.map(p => (p[0] === 'ˈ' ? 1 : p[0] === 'ˌ' ? 2 : 0)) };
};
const spell = text => toTokens(piece(text), names, vocab).tokens.slice(1, -1).map(t => chars[t]).join('');

test('phonemes are spelled the way Kokoro learned them', () => {
  assert.equal(spell('m ˈaɪ <sp> tʃ ˈɔɪ s .'), 'mˈI ʧˈYs.');
  assert.equal(spell('dʒ ˈoʊ <sp> s ˈeɪ <sp> h ˌaʊ'), 'ʤˈO sˈA hˌW');
  assert.equal(spell('t ˈiː <sp> t ˈuː <sp> t ˈɑː <sp> t ˈɔː'), 'tˈi tˈu tˈɑ tˈɔ');
  assert.equal(spell('b ˈʌ ɾ əl'), 'bˈʌTᵊl');
  assert.equal(spell('b ˈʌ ʔ n̩ <sp> ˈɪ s n̩'), 'bˈʌtn ˈɪsᵊn');
  assert.equal(spell('ˈaɪɚ'), 'ˈIəɹ');
});
test('"I" has a light stress, or Kokoro swallows it', () => {
  assert.equal(spell('aɪ <sp> s ˈeɪ <sp> aɪ m <sp> t'), 'ˌI sˈA ˌIm t');
  assert.equal(spell('m aɪ <sp> ˈaɪ s <sp> aɪ s ˈeɪ'), 'mI ˈIs IsˈA', 'not in other words, or where there is one');
});
test('one r is enough', () => {
  assert.equal(spell('w ˈɜː ɹ ɪ'), 'wˈɜɹɪ');
  assert.equal(spell('ˈaʊ ɚ ɹ'), 'ˈWəɹ');
  assert.equal(spell('ˈʊɹ ɹ əl'), 'ˈʊɹᵊl');
  assert.equal(spell('w ˈɜː s ɚ'), 'wˈɜɹsəɹ');
  assert.equal(spell('ɚ <sp> ɹ ˈiː'), 'əɹ ɹˈi', 'two words keep theirs');
});
test('a flap at the end of a word is a t', () => {
  assert.equal(spell('ə ɾ <sp> ə'), 'ət ə');
  assert.equal(spell('ə ɾ .'), 'ət.');
});
test('punctuation is followed by a space, but not by two, and not at the end', () => {
  assert.equal(spell('t ˈiː , t ˈiː .'), 'tˈi, tˈi.');
  assert.equal(spell('t ˈiː , <sp> t ˈiː'), 'tˈi, tˈi');
  assert.equal(spell('t ˈiː — t ˈiː … t ˈiː'), 'tˈi— tˈi… tˈi');
  assert.equal(spell("t ˈiː ' t ˈiː"), 'tˈi tˈi', 'a mark Kokoro has no sign for');
});
test('quotes and brackets hug what is in them', () => {
  assert.equal(spell('h ˈiː " t ˈiː " m ˈiː'), 'hˈi “tˈi” mˈi');
  assert.equal(spell('" t ˈiː , " m ˈiː .'), '“tˈi,” mˈi.');
  assert.equal(spell('h ˈiː ( t ˈiː ) m ˈiː'), 'hˈi (tˈi) mˈi');
  assert.equal(spell('t ˈiː . "'), 'tˈi.”', 'opened in the sentence before');
});
test('silence at both ends, and every token belongs to a phoneme', () => {
  const p = piece("' m ˈaɪ , <unk>"), { tokens, owner } = toTokens(p, names, vocab);
  assert.equal(tokens.length, owner.length);
  assert.deepEqual([tokens[0], tokens.at(-1), owner[0], owner.at(-1)], [0, 0, 0, p.ids.length - 1]);
  assert.ok(owner.every((o, i) => !i || o >= owner[i - 1]));
  assert.ok(tokens.every(Number.isInteger));
  for (const [i, id] of p.ids.entries()) if (/\p{L}/u.test(names[id]) || names[id] === '<unk>') assert.ok(owner.includes(i), `${names[id]} has no token`);
});

test('settings go to every token of a phoneme, and a bend runs on over them', () => {
  const settings = { bend: Float32Array.of(0, 0, 0, 0, 2, 4, 1, 1, 1), stretch: Float32Array.of(1, 1.5, 1) };
  const out = perToken(settings, [0, 1, 1, 2]);
  assert.deepEqual([...out.stretch], [1, 1.5, 1.5, 1]);
  assert.deepEqual([...out.bend], [0, 0, 0, 0, 1, 2, 2, 3, 4, 1, 1, 1]);
});
test('whispers are turned down: Kokoro makes them louder than its voice', () => {
  const flat = v => Float32Array.of(v, v, v), set = { bend: new Float32Array(9), melody: flat(1), stretch: flat(1), gain: flat(.5), bright: flat(0), breath: Float32Array.of(0, .3, 1) };
  const { gain } = perToken(set, [0, 1, 2, 2]);
  assert.deepEqual([...gain], [.5, .5, ...Float32Array.of(.5 - HUSH, .5 - HUSH)]); // <soft>, .3, is still voice
  assert.deepEqual([...set.gain], [.5, .5, .5], 'the input stays');
});
test('emphasis lifts the emphasized words only, on top of their tags', () => {
  const words = [{ chunks: [0], tokens: [1, 2] }, { chunks: [1, 2], tokens: [4] }];
  assert.equal(emphasize(null, words, [false, false, false], .5, 6), null);
  const plain = emphasize(null, words, [false, false, true], .5, 6);
  assert.deepEqual([...plain.bend], [...Array(12).fill(0), .5, .5, .5, 0, 0, 0]);
  assert.deepEqual([[...plain.melody], [...plain.stretch], [...plain.gain], [...plain.breath], [...plain.bright]], [1, 1, 0, 0, 0].map(v => Array(6).fill(v)));
  const tagged = { ...plain, bend: new Float32Array(18).fill(1), stretch: new Float32Array(6).fill(2) };
  const both = emphasize(tagged, words, [true, false, false], .5, 6);
  assert.deepEqual([...both.bend.subarray(0, 12)], [1, 1, 1, 1.5, 1.5, 1.5, 1.5, 1.5, 1.5, 1, 1, 1]);
  assert.equal(both.stretch[0], 2);
});

test('timing: frames come back per phoneme, spaces are shared, and all of it adds up', () => {
  const p = piece('t ˈiː <sp> t , t .'), { tokens, owner } = toTokens(p, names, vocab);
  //          0   t  ˈ  i  _  t  ,  _  t  .  0
  const frames = [16, 2, 1, 4, 3, 2, 5, 2, 3, 6, 20];
  assert.equal(tokens.length, frames.length);
  const h = timing(frames, owner, p.ids, names);
  assert.deepEqual(h, [32 - LEAD, 4, 10 + 3, 0, 4 + 3, 14, 6, 12, 40 + LEAD]);
  assert.equal(h.reduce((a, b) => a + b), 2 * frames.reduce((a, b) => a + b));
});
test('timing: hardly any silence in front is no problem', () => {
  const p = piece('t'), h = timing([1, 2, 1], toTokens(p, names, vocab).owner, p.ids, names);
  assert.deepEqual(h, [0, 4, 4]);
});

test('settle: the quiet end of a word belongs to the mark after it', () => {
  const p = piece('t ˈiː <sp> t , t .'), h = [2, 4, 10, 0, 12, 6, 14, 3, 5], hop = 300;
  const audio = Float32Array.from({ length: h.reduce((a, b) => a + b) * hop }, (_, i) => Math.sin(i) * .5);
  const quiet = (from, to) => audio.fill(.0001, from * hop, to * hop);
  quiet(12, 16);  // the end of iː, in the middle of the sentence
  quiet(20, 34);  // the last 8 of t, and the comma
  quiet(39, 56);  // the last 9 of t, the full stop and the end
  assert.deepEqual(settle(audio, h, p.ids, names, hop), [2, 4, 10, 0, 6, 12, 7, 10, 5]);
  assert.deepEqual(h, [2, 4, 10, 0, 12, 6, 14, 3, 5], 'the input stays');
  assert.deepEqual(settle(new Float32Array(audio.length), h, p.ids, names, hop), h, 'nothing but silence: left alone');
});

test('trim: long silences are cut on both sides, audio and timing alike', () => {
  const p = piece('" t ˈiː , t . "'), h = [30, 2, 4, 10, 14, 6, 12, 2, 46], hop = 300, total = h.reduce((a, b) => a + b);
  const audio = Float32Array.from({ length: total * hop }, (_, i) => i);
  const t = trim(audio, h, p.ids, names, hop);
  assert.deepEqual(t.durations.slice(2, 6), [4, 10, 14, 6], 'the words and the comma between them stay');
  assert.equal(t.durations[0] + t.durations[1], BEFORE);
  assert.equal(t.durations.slice(6).reduce((a, b) => a + b), BEHIND);
  assert.equal(t.audio.length, t.durations.reduce((a, b) => a + b) * hop);
  assert.equal(t.audio[0], (32 - BEFORE) * hop, 'cut in front, not shifted');
  assert.ok(t.durations.every(d => d >= 0));
});
test('trim: short silences stay as they are', () => {
  const p = piece('t .'), h = [2, 8, 3, 4], audio = new Float32Array(17 * 300);
  assert.deepEqual(trim(audio, h, p.ids, names, 300), { audio, durations: h });
});

test('level: louder by a factor, but peaks bend instead of clipping', () => {
  const x = Float32Array.of(0, .1, -.2, .39, .6, -5), y = level(x, 2);
  assert.deepEqual([...y.slice(0, 4)], [...Float32Array.of(0, .2, -.4, .78)], 'below the bend: exactly the factor');
  assert.ok(y[4] > .8 && y[4] < 1 && y[5] >= -1 && y[5] < -.99);
  assert.equal(x[1], Math.fround(.1), 'the input stays');
  assert.deepEqual([...level(x.slice(0, 5), 1)], [...x.slice(0, 5)]);
});
