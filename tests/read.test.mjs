import test from 'node:test';
import assert from 'node:assert/strict';
import { readTags, untag } from '../src/inflect.js';
import { tokenize } from '../src/speech.js';
import { parseScript } from '../src/neural.js';
import { buildPerformance, performanceToJSON, sampleRead } from '../src/performance.js';

const SR = 24000, vis = [{ a: 0, b: 1, v: 'open', ph: 'ə' }];
const tone = sec => Float32Array.from({ length: Math.round(sec * SR) }, (_, i) => Math.sin(i / 30) * .5);
const word = (w, more = {}) => ({ w, buf: tone(.4), vis, ...more });
const end = { p: 'end', q: false, x: false, buf: new Float32Array(2400) }, gap = { p: 'gap', sec: 1 }, comma = { p: 'short', buf: new Float32Array(4800) };
const on = { p: 'read', on: true }, off = { p: 'read', on: false };
const take = (toks, glitch = 0, seed = 1) => buildPerformance('x', seed, { voice: 'neural:REX', glitch }, undefined, { sampleRate: SR, toks });
const at = (p, w) => p.segs.find(s => s.word === w);
const near = (a, b) => assert.ok(Math.abs(a - b) < .002, `${a} is not ${b}`);

test('<read> is on until it is closed; a second one, or a close too many, does nothing', () => {
  const reads = s => readTags(s).marks.map(m => m.read);
  assert.deepEqual(reads('a <read>b c</read> d'), [true, false]);
  assert.deepEqual(reads('</read>a <read>b <read>c</read> d</read>'), [true, false]);
  assert.deepEqual(readTags('<READ >a</ read>').unknown, []);
  assert.deepEqual(readTags('<read:2>a').unknown, ['read:2']);
  assert.equal(untag('He wrote: <read>hello</read>. Hm.'), 'He wrote: hello. Hm.');
});

test('both kinds of voices get it where it is written, and say the same words as without', () => {
  const line = 'He wrote: <read>hello there.</read> Well.', plain = untag(line);
  const sam = tokenize(line);
  assert.deepEqual(sam.map(k => k.w || k.p), ['He', 'wrote', 'short', 'read', 'hello', 'there', 'end', 'read', 'Well', 'end']);
  assert.deepEqual(sam.filter(k => k.p !== 'read'), tokenize(plain));
  const cues = parseScript(line).flatMap(s => [...s.chunks.flatMap(c => [...c.before.map(k => k.on), c.w]), ...s.after.map(k => k.on)]);
  assert.deepEqual(cues, ['He', 'wrote', true, 'hello', 'there', false, 'Well']);
  const says = s => parseScript(s).map(x => x.chunks.map(c => c.say).join(' '));
  assert.deepEqual(says(line), says(plain));
});

test('the host looks down in the pause before the words, and up in the pause after them', () => {
  const p = take([word('a'), comma, on, word('b'), word('c'), end, off, word('d'), end]);
  assert.equal(p.reads.length, 1);
  near(p.reads[0].t0, at(p, 'a').t1); near(p.reads[0].t1, at(p, 'c').t1);
  assert.equal(sampleRead(p, at(p, 'a').t1 - .01), 0);
  assert.equal(sampleRead(p, at(p, 'c').t1 - .01), 1);
  assert.equal(sampleRead(p, at(p, 'd').t0), 0);
});

test('a pause tag before <read> is still played to the camera', () => {
  const p = take([word('a'), end, gap, on, word('b'), end]);
  near(p.reads[0].t0, at(p, 'b').t0);
});

test('without pauses it is from word to word', () => {
  const p = take([word('a'), on, word('b'), off, word('c'), end]);
  near(p.reads[0].t0, at(p, 'b').t0); near(p.reads[0].t1, at(p, 'c').t0);
});

test('at the start of a line the host is reading already; left open, to the very end', () => {
  const p = take([{ p: 'rest', buf: new Float32Array(100) }, on, word('a'), end]);
  assert.deepEqual(p.reads, [{ t0: 0, t1: p.dur }]);
  assert.equal(sampleRead(p, 0), 1);
  assert.equal(sampleRead(p, p.dur + .1), 1);
});

test('closed and opened again between two sentences: a glance at the camera', () => {
  const p = take([on, word('a'), end, off, on, word('b'), end, off]), [first, second] = p.reads;
  near(first.t1, at(p, 'a').t1); near(second.t0, at(p, 'b').t0);
  let least = 1; for (let t = first.t1; t < second.t0; t += .01) least = Math.min(least, sampleRead(p, t));
  assert.equal(least, 0);
});

test('nothing between the tags, nothing read', () => {
  assert.deepEqual(take([word('a'), on, off, word('b'), end]).reads, []);
  assert.deepEqual(take([word('a'), end]).reads, []);
});

test('sampleRead goes smoothly from 0 to 1 and back', () => {
  const p = take([word('a'), on, word('b'), word('c'), off, word('d'), end]);
  let last = 0; for (let t = 0; t < p.dur; t += 1 / 60) { const r = sampleRead(p, t); assert.ok(r >= 0 && r <= 1 && Math.abs(r - last) < .2); last = r; }
});

test('it changes neither the sound nor anything else about the take', () => {
  const strip = ({ reads, ...p }) => p;
  for (let seed = 0; seed < 20; seed++) {
    assert.deepEqual(strip(take([word('a'), comma, on, word('b', { emph: true }), off, word('c'), end], 60, seed)), strip(take([word('a'), comma, word('b', { emph: true }), word('c'), end], 60, seed)));
    const zoom = { p: 'zoom', to: 1.4 }; // and a zoom next to it is still how the take starts
    assert.deepEqual(take([on, zoom, word('a'), end], 0, seed).zooms, [{ t: 0, z: 1.4 }]);
    assert.deepEqual(take([zoom, on, word('a'), end], 0, seed).reads[0].t0, 0);
  }
});

test('the timeline export has it', () => {
  const { reads } = performanceToJSON(take([word('a'), on, word('b'), off, word('c'), end]));
  assert.equal(reads.length, 1); assert.deepEqual(Object.keys(reads[0]), ['t0', 't1']);
});
