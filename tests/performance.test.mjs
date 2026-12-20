import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPerformance, performanceToJSON, sampleViseme, wavBlob } from '../src/performance.js';

const SR = 24000;
const tone = (sec, f = 120) => Float32Array.from({ length: Math.round(sec * SR) }, (_, i) => Math.sin(i / SR * 2 * Math.PI * f) * .5);
const vis = [{ a: 0, b: .5, v: 'closed', ph: 'm' }, { a: .5, b: 1, v: 'open', ph: 'ə' }];
const speech = () => ({ sampleRate: SR, toks: [
  { p: 'rest', buf: new Float32Array(1200) },
  { w: 'hello', buf: tone(.4), vis }, { p: 'short', buf: new Float32Array(2400) },
  { w: 'there', buf: tone(.3), vis, emph: true }, { w: 'friend', buf: tone(.5), vis },
  { p: 'end', q: false, x: false, buf: new Float32Array(2400) }, { p: 'long' },
] });
const S = glitch => ({ voice: 'neural:REX', glitch });

test('a clean take keeps the sentence in one piece at the voice\'s own rate', () => {
  const p = buildPerformance('x', 1, S(0), undefined, speech());
  assert.equal(p.sampleRate, SR);
  assert.equal(p.words, 3);
  assert.deepEqual(p.segs.map(s => s.word), ['hello', 'there', 'friend']);
  assert.equal(p.segs[1].t1, p.segs[2].t0);                        // no gap inserted between words
  assert.ok(Math.abs(p.dur - p.audio.length / SR) < 1e-9);
  const at = p.segs[0].t0 + .3;
  assert.equal(sampleViseme(p, at).vis, 'open');
  assert.ok(sampleViseme(p, at).open > .5);
});

test('glitches never change the cached speech, and the same seed gives the same take', () => {
  const s = speech(), before = s.toks.map(t => t.buf && Array.from(t.buf));
  const a = buildPerformance('x', 7, S(100), undefined, s), b = buildPerformance('x', 7, S(100), undefined, s);
  assert.deepEqual(s.toks.map(t => t.buf && Array.from(t.buf)), before);
  assert.deepEqual(a.audio, b.audio);
  assert.deepEqual(performanceToJSON(a), performanceToJSON(b));
});

test('cuts do not click: every splice is faded (the chopped loop inside a buzz is meant to rasp)', () => {
  for (let seed = 0; seed < 60; seed++) {
    const p = buildPerformance('x', seed, S(100), undefined, speech());
    let jump = 0;
    const buzz = p.segs.filter(x => x.kind === 'buzz').map(x => [x.t0 * SR + 1, x.t1 * SR - 1]);
    for (let i = 1; i < p.audio.length; i++) if (!buzz.some(([a, b]) => i > a && i < b)) jump = Math.max(jump, Math.abs(p.audio[i] - p.audio[i - 1]));
    assert.ok(p.audio.every(Number.isFinite));
    assert.ok(jump < .2, `seed ${seed}: jump of ${jump}`);
  }
});

test('a forced stutter stutters at glitch level 0', () => {
  const s = speech();
  s.toks[1].force = true;
  assert.ok(buildPerformance('x', 3, S(0), undefined, s).segs.filter(x => x.kind === 'stutter').length >= 2);
});

test('exports carry the voice\'s rate', async () => {
  const p = buildPerformance('x', 1, S(0), undefined, speech());
  assert.equal(performanceToJSON(p).sampleRate, SR);
  assert.equal(new DataView(await wavBlob(p).arrayBuffer()).getUint32(24, true), SR);
});

test('nothing spoken has no words', () => {
  assert.equal(buildPerformance('🙂', 1, S(50), undefined, { sampleRate: SR, toks: [] }).words, 0);
});
