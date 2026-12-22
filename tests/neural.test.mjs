// node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseScript, units, robot, assemble, visemeSpans, LIFT, NeuralVoice, ENGINES, engineOf, NEURAL_DEFAULTS } from '../src/neural.js';
import { VISEMES } from '../src/speech.js';

const VOCAB = { '<pad>': 0, '<bos>': 1, '<eos>': 2, '<sp>': 3, '<unk>': 4, ',': 5, '.': 6, '?': 7, m: 32, s: 27, t: 19, 'oː': 65, 'aɪ': 60, 'iː': 49 };
const config = { sample_rate: 1000, hop: 10, vocab: VOCAB, voices: ['REX'] };
const says = text => parseScript(text).map(u => u.chunks.map(c => c.say).join(' '));

test('sentences end at marks, not at abbreviations or decimals', () => {
  assert.deepEqual(says('Good evening. Dr. Smith ate 3.5 apples! ok? yes'), ['Good evening.', 'Dr. Smith ate 3.5 apples!', 'ok?', 'yes.']);
  assert.deepEqual(says('No. I refuse. See no. 5 now.'), ['No.', 'I refuse.', 'See no. 5 now.']);
  assert.deepEqual(says('So am I. He said "stop." Then left.'), ['So am I.', 'He said "stop."', 'Then left.']);
});

test('the last sentence gets a full stop, also after a comma-less trailing word', () => {
  assert.deepEqual(says('hello there'), ['hello there.']);
  assert.deepEqual(says('wait,'), ['wait,']);
});

test('markup is taken out of the spoken text and kept as flags', () => {
  const [u] = parseScript("Tonight's weather: *cloudy*, *a few words* of ~segmentation faults.");
  assert.equal(u.chunks.map(c => c.say).join(' '), "Tonight's weather: cloudy, a few words of segmentation faults.");
  assert.deepEqual(u.chunks.filter(c => c.emph).map(c => c.w), ['cloudy', 'a', 'few', 'words']);
  assert.deepEqual(u.chunks.filter(c => c.force).map(c => c.w), ['segmentation']);
});

test('a lone star is no markup', () => {
  assert.ok(parseScript('5 * 3 is fifteen.')[0].chunks.every(c => !c.emph));
});

test('... is a long pause, with or without spaces', () => {
  for (const t of ['off? ... Please do not.', 'off?... Please do not.', 'off? … Please do not.']) {
    const s = parseScript(t);
    assert.equal(s.length, 2, t);
    assert.ok(s[0].end && s[0].q, t);
    assert.deepEqual(s.map(u => u.after), [[{ p: 'long' }], []], t);
  }
  const s = parseScript('wait...what');
  assert.deepEqual(s.map(u => [u.chunks.map(c => c.say).join(' '), u.end, u.after.length]), [['wait...', false, 1], ['what.', true, 0]]);
  assert.equal(parseScript('wait... ... what')[0].after.length, 1);
});

test('OpenAI is said in two words, and shown as written', () => {
  const [u] = parseScript("OpenAI's *ChatGPT*, xAI and NASA met McDonald on YouTube.");
  assert.deepEqual(u.chunks.map(c => c.say), ["Open AI's", 'Chat GPT,', 'x AI', 'and', 'NASA', 'met', 'McDonald', 'on', 'YouTube.']);
  assert.deepEqual(u.chunks.slice(0, 2).map(c => c.w), ["OpenAI's", 'ChatGPT']);
});

test('404 is read digit by digit, and shown as written', () => {
  const [u] = parseScript('I am Unit 404, not 4040 or $404.');
  assert.deepEqual(u.chunks.map(c => c.say), ['I', 'am', 'Unit', 'four oh four,', 'not', '4040', 'or', '$404.']);
  assert.equal(u.chunks[3].w, '404');
});

test('nothing, or only marks, is no script', () => {
  for (const t of ['', '  ', '...', '!!! ... ???', '* ~']) assert.deepEqual(parseScript(t), [], JSON.stringify(t));
});

// <bos> m aɪ <sp> s oː t , t iː <eos>   with 2 frames a phone, 1 for <bos>, 0 for <sp>, 3 for the comma and 4 at the end
const piece = { u: 0, first: 0, ids: [1, 32, 60, 3, 27, 65, 19, 5, 19, 49, 2], durations: [1, 2, 2, 0, 2, 2, 2, 3, 2, 2, 4], ends: [1, 2, 3] };

test('each word gets its own stretch of audio', () => {
  assert.deepEqual(units(piece, config).map(u => [u.chunks, u.from, u.to]), [[[0], 10, 50], [[1], 50, 110], [[2], 140, 180]]);
});

test('merged, multiplied, silent and surplus words all map to audio', () => {
  const chunks = ends => units({ ...piece, ends }, config).map(u => [u.chunks, u.from, u.to]);
  assert.deepEqual(chunks([1, 1, 3]), [[[0, 1], 10, 50], [[2], 50, 180]]);        // "have been" / "404"
  assert.deepEqual(chunks([0, 3]), [[[0, 1], 10, 180]]);                          // emoji first
  assert.deepEqual(chunks([1, 2]), [[[0], 10, 50], [[1], 50, 180]]);              // groups left over
  assert.deepEqual(chunks([2, 1, 9]), [[[0, 1], 10, 110], [[2], 140, 180]]);      // counts that go back or too far
});

test('viseme spans cover the word without holes and use known shapes', () => {
  for (const u of units({ ...piece, ends: [3] }, config)) {
    assert.equal(u.vis[0].a, 0);
    assert.equal(u.vis.at(-1).b, 1);
    u.vis.forEach((v, i) => { assert.ok(VISEMES.includes(v.v)); assert.ok(v.b > v.a); if (i) assert.equal(v.a, u.vis[i - 1].b); });
  }
  assert.deepEqual(visemeSpans([{ ph: 'm', from: 0, to: 20 }, { ph: 'aɪ', from: 20, to: 40 }], 0, 40).map(v => [v.a, v.b, v.v, v.ph]),
    [[0, .5, 'closed', 'm'], [.5, .75, 'open', 'aɪ'], [.75, 1, 'wide', 'aɪ']]);
});

const audio = Float32Array.from({ length: 220 }, (_, i) => Math.sin(i / 3) / 2);
const script = [{ chunks: [{ w: 'my', say: 'my' }, { w: 'sort', say: 'sort,', emph: true }, { w: 'tea', say: 'tea?', force: true }], end: true, q: true, x: false, after: [{ p: 'long' }] }];

test('assembled tokens put the whole sentence back together, sample for sample', () => {
  const s = assemble(script, [{ ...piece, audio, lifted: null }], config, 0);
  assert.equal(s.sampleRate, 1000);
  assert.deepEqual(s.toks.map(t => t.p || t.w), ['rest', 'my', 'sort', 'short', 'tea', 'end', 'long']);
  const joined = s.toks.flatMap(t => Array.from(t.buf || []));
  assert.deepEqual(joined, Array.from(audio));
  assert.ok(s.toks[2].emph && s.toks[4].force && s.toks[5].q);
});

test('only the emphasized word takes the lifted take', () => {
  const lifted = audio.map(v => v + 1);
  const s = assemble(script, [{ ...piece, audio, lifted }], config, 0);
  assert.deepEqual(Array.from(s.toks[1].buf), Array.from(audio.subarray(10, 50)));
  assert.deepEqual(Array.from(s.toks[4].buf), Array.from(audio.subarray(140, 180)));
  assert.equal(s.toks[2].buf[30], lifted[80]);
  assert.ok(LIFT > 0);
});

test('nothing spoken gives no tokens', () => assert.deepEqual(assemble(script, [], config, .5).toks, []));

test('robot: 0 leaves the voice alone, 1 changes it, nothing goes out of range', () => {
  const x = Float32Array.from({ length: 2400 }, (_, i) => Math.sin(i / 9) * .8);
  assert.equal(robot(x, 24000, 0), x);
  const y = robot(x, 24000, 1);
  assert.equal(y.length, x.length);
  assert.ok(y.every(Number.isFinite) && y.some((v, i) => Math.abs(v - x[i]) > .1));
  assert.ok(robot(new Float32Array(50), 24000, 1).every(v => v === 0));   // silence stays silent
});

test('the worker is never an old one from the browser cache, which even a hard reload would leave in place', () => {
  const urls = [], before = globalThis.Worker;
  globalThis.Worker = class { constructor(url) { urls.push(new URL(url)); } postMessage() {} };
  try { new NeuralVoice(config, 'http://x/voice/').load(); } finally { globalThis.Worker = before; }
  assert.match(urls[0].pathname, /\/voice-worker\.js$/);
  assert.ok(Math.abs(Number(urls[0].searchParams.get('fresh')) - Date.now()) < 5000, `no fresh address: ${urls[0]}`);
});

test('a voice id says which engine speaks it', () => {
  assert.equal(engineOf('kokoro:am_michael').label, 'Kokoro');
  assert.equal(engineOf('neural:REX').label, 'tiny-voca');
  for (const sam of ['Rusty', 'Custom', '', 'kokoro', '__proto__']) assert.equal(engineOf(sam), null, sam);
  assert.deepEqual(engineOf('neural:REX').defaults, NEURAL_DEFAULTS);
  assert.deepEqual(engineOf('kokoro:am_michael').defaults, { ...NEURAL_DEFAULTS, robot: 0 });
});

const withFiles = async (files, run) => {
  const before = globalThis.fetch, at = globalThis.location, asked = [];
  globalThis.location = { href: 'http://x/' };
  globalThis.fetch = async url => { asked.push(url); return url in files ? { ok: true, json: async () => files[url] } : { ok: false, status: 404 }; };
  try { return await run(asked); } finally { globalThis.fetch = before; globalThis.location = at; }
};
const [kokoro, tiny] = ['kokoro:', 'neural:'].map(p => ENGINES.find(e => e.prefix === p));
const TINY = { ...config, phonemizer: {} }, KOKORO = { sample_rate: 24000, hop: 300, voices: ['am_michael'], vocab: { a: 1 }, model: { max_tokens: 510 } };

test('each engine is found by its own files', async () => {
  await withFiles({ 'voice/assets/config.json': TINY, 'voice/kokoro/config.json': KOKORO }, async () => {
    assert.deepEqual((await NeuralVoice.find(tiny)).names, ['REX']);
    const k = await NeuralVoice.find(kokoro);
    assert.deepEqual(k.names, ['am_michael']);
    assert.deepEqual([k.config.hop, k.config.sample_rate], [300, 24000]);
    assert.deepEqual(k.config.vocab, VOCAB, 'words and mouth shapes are read in the symbols of the phonemizer');
  });
});
test('an engine that is not installed is just not there', async () => {
  await withFiles({ 'voice/assets/config.json': TINY }, async () => assert.equal(await NeuralVoice.find(kokoro), null));
  await withFiles({ 'voice/kokoro/config.json': KOKORO }, async () => assert.equal(await NeuralVoice.find(kokoro), null, 'no phonemizer'));
  await withFiles({}, async () => { for (const e of ENGINES) assert.equal(await NeuralVoice.find(e), null); });
});
test('the worker is told which model to run', async () => {
  const sent = [], before = globalThis.Worker;
  globalThis.Worker = class { postMessage(m) { sent.push(m); } };
  try {
    await withFiles({ 'voice/assets/config.json': TINY, 'voice/kokoro/config.json': KOKORO }, async () => { for (const e of [tiny, kokoro]) (await NeuralVoice.find(e)).load(); });
  } finally { globalThis.Worker = before; }
  assert.deepEqual(sent, [{ type: 'load', base: 'http://x/voice/', model: '' }, { type: 'load', base: 'http://x/voice/', model: 'kokoro/' }]);
});
