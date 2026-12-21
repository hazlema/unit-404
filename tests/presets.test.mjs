import test from 'node:test';
import assert from 'node:assert/strict';
import { readVoices, writeVoices, putVoice, dropVoice, capture, settingsOf } from '../src/presets.js';

const store = (init = {}) => ({ data: { ...init }, getItem(k) { return k in this.data ? this.data[k] : null; }, setItem(k, v) { this.data[k] = v; } });
const rex = { voice: 'neural:REX', neural: { pitch: -3, tempo: .9, range: 1.4, robot: 33 }, pitch: 60, speed: 92, throat: 190, mouth: 190, glitch: 45, avatar: 'x.svg' };
const sam = { voice: 'Rusty', pitch: 88, speed: 84, throat: 100, mouth: 110, neural: rex.neural, glitch: 5 };

test('a saved voice comes back as it was, and only the voice', () => {
  const s = store();
  assert.ok(writeVoices(s, putVoice(putVoice([], capture('Santa', rex)), capture('Old tin', sam))));
  const list = readVoices(s);
  assert.deepEqual(list.map(v => v.name), ['Old tin', 'Santa']);
  assert.deepEqual(settingsOf(list[1]), { voice: 'neural:REX', neural: rex.neural });
  assert.deepEqual(settingsOf(list[0]), { voice: 'Rusty', pitch: 88, speed: 84, throat: 100, mouth: 110 });
});

test('a saved voice does not follow the sliders afterwards', () => {
  const live = { ...rex, neural: { ...rex.neural } }, v = capture('Santa', live);
  live.neural.pitch = 8;
  assert.equal(v.neural.pitch, -3);
  settingsOf(v).neural.pitch = 5;
  assert.equal(v.neural.pitch, -3);
});

test('saving under a name that exists replaces it, whatever the capitals', () => {
  const list = putVoice(putVoice([], capture('Santa', rex)), capture(' santa ', sam));
  assert.deepEqual(list.map(v => [v.name, v.voice]), [['santa', 'Rusty']]);
  assert.deepEqual(dropVoice(list, 'SANTA'), []);
});

test('a name is needed, and odd names are just names', () => {
  assert.equal(capture('   ', rex), null);
  const list = putVoice([], capture('__proto__', rex));
  assert.equal(list[0].name, '__proto__');
  assert.equal(capture('x'.repeat(99), rex).name.length, 40);
});

test('damaged or blocked storage gives an empty list, not a crash', () => {
  for (const bad of ['{', 'null', '7', '{"a":1}', '[null, 3, {"name":4}, {"name":"x"}]']) assert.deepEqual(readVoices(store({ 'u404-voices': bad })), [], bad);
  const blocked = { getItem() { throw new Error('no'); }, setItem() { throw new Error('full'); } };
  assert.deepEqual(readVoices(blocked), []);
  assert.equal(writeVoices(blocked, []), false);
  assert.equal(writeVoices(null, []), false);
});

test('missing or wrong numbers fall back to the defaults', () => {
  const [v] = readVoices(store({ 'u404-voices': JSON.stringify([{ name: 'Half', voice: 'neural:REX', neural: { pitch: -2, tempo: 'fast' } }]) }));
  assert.deepEqual(settingsOf(v), { voice: 'neural:REX', neural: { pitch: -2, tempo: 1, range: 1, robot: 33 } });
});

test('a Kokoro voice is saved with its sliders, and starts without robot', () => {
  const v = capture('Anchor', { ...sam, voice: 'kokoro:am_michael', neural: { pitch: -1, tempo: 1.1, range: 1.2, robot: 5 } });
  assert.deepEqual(settingsOf(v), { voice: 'kokoro:am_michael', neural: { pitch: -1, tempo: 1.1, range: 1.2, robot: 5 } });
  assert.deepEqual(settingsOf({ voice: 'kokoro:af_heart' }), { voice: 'kokoro:af_heart', neural: { pitch: 0, tempo: 1, range: 1, robot: 0 } });
});
