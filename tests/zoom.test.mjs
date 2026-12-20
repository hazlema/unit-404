import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPerformance, performanceToJSON, sampleZoom, ZOOM_MAX } from '../src/performance.js';
import { parseScript, assemble } from '../src/neural.js';

const SR = 24000, vis = [{ a: 0, b: 1, v: 'open', ph: 'ə' }];
const tone = sec => Float32Array.from({ length: Math.round(sec * SR) }, (_, i) => Math.sin(i / 30) * .5);
const word = (w, more = {}) => ({ w, buf: tone(.4), vis, ...more });
const end = { p: 'end', q: false, x: false, buf: new Float32Array(2400) };
const take = (toks, glitch = 0, seed = 1) => buildPerformance('x', seed, { voice: 'neural:REX', glitch }, undefined, { sampleRate: SR, toks });
const at = (p, w) => p.segs.find(s => s.word === w);
const cutAfter = (p, t) => p.events.find(e => e.type === 'bg' && e.t > t).t;

test('a plain sentence on a healthy set has no zoom at all', () => {
  for (let seed = 0; seed < 50; seed++) assert.deepEqual(take([word('a'), word('b'), word('c'), end], 0, seed).zooms, []);
});

test('emphasis and shouting punch in, in two or three hard steps, and hold until the cut', () => {
  for (const loud of [{ emph: true }, { zoom: 'punch' }]) for (let seed = 0; seed < 20; seed++) {
    const p = take([word('a'), word('b', loud), word('c'), end, word('d'), end], 0, seed), b = at(p, 'b'), cut = cutAfter(p, b.t0);
    assert.equal(sampleZoom(p, b.t0 - .001), 1);
    const steps = p.zooms.filter(k => k.t < cut);
    assert.ok(steps.length === 2 || steps.length === 3);
    steps.forEach((k, i) => assert.ok(k.z > (i ? steps[i - 1].z : 1)));
    assert.ok(Math.abs(sampleZoom(p, b.t1) - 1.08) < .001);
    assert.equal(sampleZoom(p, cut - .001), sampleZoom(p, b.t1));
    assert.equal(sampleZoom(p, cut), 1);
  }
});

test('a shouted phrase is one punch, a shout after it is a new one', () => {
  const count = toks => take([...toks, end]).zooms.filter(k => k.z === 1).length; // how often it is all the way out
  const loud = w => word(w, { zoom: 'punch' });
  assert.equal(count([loud('a'), loud('b'), loud('c')]), 1);
  assert.equal(count([loud('a'), word('b'), loud('c')]), 2);
});

test('a whisper creeps closer in many small jerks', () => {
  const p = take([word('a'), ...['b', 'c', 'd'].map(w => word(w, { zoom: 'creep' })), end]), b = at(p, 'b'), cut = cutAfter(p, b.t0);
  const steps = p.zooms.filter(k => k.t < cut);
  assert.ok(steps.length >= 4 && steps[0].t >= b.t0);
  let z = 1;
  for (const k of steps) { assert.ok(k.z > z && k.z - z < .015, `${z} -> ${k.z}`); z = k.z; }
  assert.ok(z > 1.03);
  assert.equal(sampleZoom(p, cut), 1);
});

test('a broken set misfires now and then: in, and straight back out', () => {
  const toks = [...Array.from({ length: 12 }, (_, i) => word('w' + i)), end];
  const misfires = g => { let n = 0; for (let seed = 0; seed < 60; seed++) {
    const { zooms } = take(toks, g, seed);
    for (let i = 0; i < zooms.length; i += 2) { assert.ok(zooms[i].z > 1 && zooms[i + 1].z === 1 && zooms[i + 1].t - zooms[i].t < .2); n++; }
  } return n / 60; };
  const [some, many] = [misfires(45), misfires(100)];
  assert.ok(some > .2 && some < 1.5 && many > some, `${some} and ${many} in twelve words`);
});

test('whatever the script: in order, between all the way out and the limit, and out again at the end', () => {
  const kinds = [{}, { emph: true }, { zoom: 'punch' }, { zoom: 'creep' }, { emph: true, zoom: 'punch' }, { emph: true, zoom: 'creep' }, { force: true, zoom: 'punch' }];
  for (let seed = 0; seed < 80; seed++) {
    const p = take(Array.from({ length: 15 }, (_, i) => (i % 5 === 4 && seed % 2 ? end : word('w' + i, kinds[(i * 7 + seed * 3) % kinds.length]))), seed % 101, seed);
    p.zooms.forEach((k, i) => { assert.ok(k.z >= 1 && k.z <= ZOOM_MAX); if (i) assert.ok(k.t > p.zooms[i - 1].t); });
    assert.equal(sampleZoom(p, p.dur), 1);
  }
});

test('the zoom has its own dice: sound, poses and events are the same with and without it', () => {
  const toks = more => [word('a'), word('b', more), word('c'), end];
  const { zooms: _, ...a } = take(toks({}), 60, 5), { zooms, ...b } = take(toks({ zoom: 'punch' }), 60, 5);
  assert.ok(zooms.length);
  assert.deepEqual(a, b);
});

test('tags reach the camera, and the timeline export has the zooms', () => {
  const config = { sample_rate: 1000, hop: 10, vocab: { '<bos>': 0, '<sp>': 1, t: 2, 'iː': 3 } };
  const piece = { u: 0, first: 0, ids: [0, 2, 3, 1, 2, 3, 1, 2, 3], durations: Array(9).fill(20), ends: [1, 2, 3], audio: new Float32Array(1800).fill(.1), lifted: null };
  const { toks } = assemble(parseScript('tea <whisper>tea</whisper> <loud>tea'), [piece], config, 0);
  assert.deepEqual(toks.filter(t => t.w).map(t => t.zoom), ['', 'creep', 'punch']);
  const p = take([word('a', { emph: true }), end]);
  assert.deepEqual(performanceToJSON(p).zooms.map(k => Object.keys(k)), p.zooms.map(() => ['t', 'z']));
});

const z = to => ({ p: 'zoom', to });

test('zoom tags: there in two or three hard steps, held through cuts and to the end', () => {
  for (let seed = 0; seed < 20; seed++) {
    const p = take([word('a'), z(1.7), word('b'), end, word('c'), end], 100, seed), b = p.segs.find(s => s.word === 'b'), steps = p.zooms;
    assert.ok(steps.length === 2 || steps.length === 3);
    assert.ok(Math.abs(steps[0].t - b.t0) < .001 && steps.at(-1).t - steps[0].t < .2);
    steps.forEach((k, i) => assert.ok(k.z > (i ? steps[i - 1].z : 1)));
    assert.equal(sampleZoom(p, p.dur), 1.7);
  }
  const out = take([word('a'), z(2), word('b'), z(1), word('c'), end]);
  assert.equal(sampleZoom(out, out.dur), 1);
});

test('a zoom before the first word is how the take starts', () => {
  const p = take([{ p: 'rest', buf: new Float32Array(100) }, z(1.4), word('a'), end]);
  assert.deepEqual(p.zooms, [{ t: 0, z: 1.4 }]);
});

test('a line with a zoom tag is all yours: no punches, creeping or misfires of its own', () => {
  for (let seed = 0; seed < 40; seed++) assert.deepEqual(take([z(1), word('a', { emph: true }), word('b', { zoom: 'creep' }), word('c', { zoom: 'punch' }), ...'defgh'.split('').map(w => word(w)), end], 100, seed).zooms, [{ t: 0, z: 1 }]);
});

test('Jerky zoom off silences the camera\'s own ideas, not the tags', () => {
  const off = toks => buildPerformance('x', 1, { voice: 'neural:REX', glitch: 100, zoom: false }, undefined, { sampleRate: SR, toks }).zooms;
  assert.deepEqual(off([word('a', { emph: true }), word('b', { zoom: 'creep' }), end]), []);
  assert.ok(off([word('a'), z(1.7), word('b'), end]).length >= 2);
});

test('zooming changes neither sound nor poses', () => {
  const strip = ({ zooms, ...p }) => p;
  assert.deepEqual(strip(take([word('a'), z(2), word('b'), z(1), word('c'), z(1.4), end], 60, 5)), strip(take([word('a'), word('b'), word('c'), end], 60, 5)));
});
