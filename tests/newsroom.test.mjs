import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { serve, skip } from './server.mjs';
import { FILE, facts } from '../tools/facts.mjs';
import { TAGS, PAUSES, readTags } from '../src/inflect.js';
import { cleanName, readProject } from '../src/project.js';
import { parseScript } from '../src/neural.js';

let server, url;
const put = (path, data) => { const file = join(server.app, path); mkdirSync(join(file, '..'), { recursive: true }); writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data)); };
test.before(async () => {
  if (skip) return;
  server = await serve(); url = `http://localhost:${server.port}`;
  put('avatars/index.json', [{ file: 'anna.svg', name: 'Anna (female news)' }, { file: 'anna-paper.svg', name: 'Anna with paper', as: 'anna.svg' }, { file: 'rex.svg', name: 'Rex (Grok)' }, { file: 'zorp-unrigged.svg', name: 'Zorp (alien)' }]);
  put('backgrounds/Dial-Tone.glsl', ''); put('backgrounds/Rings.glsl', '// Rings   /   unit 404\n// Rings running outward,\n// over slow spokes.\nvec3 bg(\n// not this');
  put('voice/assets/config.json', { voices: ['REX'] }); put('voice/kokoro/config.json', { voices: ['af_jessica', 'am_liam'] });
});
test.after(() => server?.stop());
test.beforeEach(() => { if (!skip) rmSync(server.folder, { recursive: true, force: true }); });
const send = async (show, headers = {}) => { const r = await fetch(`${url}/api/shows`, { method: 'POST', headers, body: typeof show === 'string' ? show : JSON.stringify(show) }); return { status: r.status, ...await r.json() }; };
const one = (clip, more = {}) => ({ name: 'News', clips: [{ host: 'Anna', voice: 'Jessica', text: 'Hello', ...clip }], ...more });
const saved = name => readProject(readFileSync(join(server.folder, `${name}.u404.json`), 'utf8'));
const problems = async show => { const r = await send(show); assert.equal(r.status, 400, JSON.stringify(r)); return r.problems.join('\n'); };

test('facts.json is what the app has now (else: node tools/facts.mjs)', () => assert.equal(readFileSync(FILE, 'utf8'), facts()));

test('the guide names every host, voice, background and tag, and its own example works', { skip }, async () => {
  const r = await fetch(`${url}/api/guide`), text = await r.text();
  assert.match(r.headers.get('content-type'), /markdown/);
  for (const name of ['Anna with paper', 'Rex', 'Zorp', 'Jessica', 'Liam', 'Little robot', 'Dial-Tone', 'Rings', 'Newsprint', ...Object.keys(TAGS).map(t => `<${t}>`), ...Object.keys(PAUSES).map(t => `<${t}>`), '<read>', '<zoom:5>', `${url}/api/shows`]) assert.ok(text.includes(name), name);
  assert.match(text, /^- \*\*Dial-Tone\*\*$/m); assert.match(text, /^- \*\*Rings\*\*: Rings running outward, over slow spokes\.$/m);
  const example = /```json\n(.*?)\n```/s.exec(text)[1], sent = await send(example);
  assert.deepEqual([sent.status, sent.name, sent.clips, sent.notes], [201, 'AI News 1', 2, []]);
  const words = +/about (\d+) words make a minute/.exec(text)[1], clips = Array(8).fill({ host: 'Anna', voice: 'Jessica', text: `${'word '.repeat(words / 8)}<long pause> <short pause> ` });
  const { seconds } = await send({ name: 'A minute', clips }); assert.ok(seconds > 54 && seconds < 66, `what it calls a minute is ${seconds} seconds`);
});

test('a show in the simple form becomes a project that the app reads', { skip }, async () => {
  const r = await send({ name: 'AI News 1', background: 'dial tone', glitch: 12, clips: [
    { host: 'anna with paper', voice: 'jessica', text: ' <read>Hi</read> <long pause> Well ' }, { host: 'REX', voice: 'REX', text: 'Back to you', background: 'auto', palette: 'newsprint', glitch: 40 }, { host: 'Zorp', voice: 'Little robot', text: 'Zorp' }] });
  assert.deepEqual([r.status, r.name, r.open, r.clips], [201, 'AI News 1', `${url}/?show=AI%20News%201`, 3]);
  assert.ok(r.seconds >= 4 && r.seconds < 12, `${r.seconds}`);
  const { clips } = saved('AI News 1'), looks = clips.map(c => c.look);
  assert.deepEqual(clips.map(c => c.text), ['<read>Hi</read> <long pause> Well', 'Back to you', 'Zorp']);
  assert.deepEqual(looks.map(l => [l.avatar, l.voice, l.pattern, l.palette, l.glitch]), [['anna-paper.svg', 'kokoro:af_jessica', 'Dial-Tone.glsl', 'auto', 12], ['rex.svg', 'neural:REX', 'auto', '7', 40], ['zorp-unrigged.svg', 'Little robot', 'Dial-Tone.glsl', 'auto', 12]]);
  assert.deepEqual([looks[0].neural, looks[2].pitch], [{ pitch: 0, tempo: 1, range: 1, robot: 0 }, 60]);
  assert.equal(new Set(clips.map(c => c.seed)).size, 3);
});

test('without a voice: the profile\'s, or that of the same character, or the one it had last', { skip }, async () => {
  assert.match(await problems(one({ voice: undefined })), /Anna has not spoken before, so say with which voice/);
  put('projects/profiles.json', { format: 'unit404-profiles', version: 1, profiles: [{ id: '1', name: 'The Anchor', avatar: 'anna.svg', voice: 'kokoro:af_jessica', neural: { pitch: 1, tempo: .9, range: 1.2, robot: 5 } },
    { id: '2', name: 'Blob', avatar: '__custom', svg: '<svg/>', voice: 'Custom', pitch: 1, speed: 2, throat: 3, mouth: 4 }] });
  const { name } = await send({ name: 'News', clips: [{ host: 'the anchor', text: 'a' }, { host: 'Anna with paper', text: 'b' }, { host: 'Blob', text: 'c' }, { host: 'Rex', voice: 'Liam', text: 'd' }, { host: 'Anna', voice: 'Liam', text: 'e' }] });
  const looks = saved(name).clips.map(c => c.look), tuned = { pitch: 1, tempo: .9, range: 1.2, robot: 5 };
  assert.deepEqual(looks.slice(0, 2).map(l => [l.avatar, l.voice, l.neural]), [['anna.svg', 'kokoro:af_jessica', tuned], ['anna-paper.svg', 'kokoro:af_jessica', tuned]]);
  assert.deepEqual([looks[2].svg, looks[2].voice, looks[2].mouth], ['<svg/>', 'Custom', 4]);
  assert.deepEqual([looks[4].voice, looks[4].neural.tempo], ['kokoro:am_liam', 1], 'another voice does not get the sliders of the usual one');
  const next = await send({ name: 'Later', clips: [{ host: 'Rex', text: 'as last time' }] });
  assert.equal(saved(next.name).clips[0].look.voice, 'kokoro:am_liam');
  assert.match(await (await fetch(`${url}/api/guide`)).text(), /\| The Anchor \| Jessica \|/);
});

test('everything that is wrong is said at once, and nothing is saved', { skip }, async () => {
  const text = await problems({ name: 'News', backgroud: 'x', clips: [{ host: 'Ana', voice: 'Jesica', text: 'Hi <shout>you</shout> <break time="1s"/>' }, { host: 'Rex', voice: 'Liam', text: '<zoom:9> *so', glitch: 101 }, { text: '<short pause>' }, 7, { host: 'Rex', voice: 'Liam', text: 5 }] });
  for (const what of [/'backgroud'\. Did you mean 'background'/, /clip 1: there is no host 'Ana'\. Did you mean 'Anna'/, /clip 1: there is no voice 'Jesica'\. Did you mean 'Jessica'/, /clip 1: there is no <shout>\. Did you mean <loud>/, /clip 1: '<break time="1s"\/>' is no tag/,
    /clip 2: <zoom:9> is no zoom/, /clip 2: there is a \* without/, /clip 2: 'glitch' goes from 0 to 100/, /clip 3: there is nothing to say/, /clip 3: who says it/, /clip 4: it has to look like/, /clip 5: 'text' has to be a text/]) assert.match(text, what);
  for (const [show, what] of [['{', /JSON|Expecting/], [[], /a show looks like/], [{ clips: [] }, /needs a name.*\n.*needs clips/], [{ name: 'x', clips: 'y' }, /'clips' has to be a list/], [one({ text: 'x'.repeat(2001) }), /2001 characters/], [one({ text: '</read>' }), /not open/],
    [one({}, { clips: Array(201).fill({}) }), /201 clips/]]) assert.match(await problems(show), what);
  assert.throws(() => readdirSync(server.folder), 'not even the folder');
});

test('a tag that passes is one that the app knows, and the other way round', { skip }, async () => {
  for (const tag of [...Object.keys(TAGS), ...Object.keys(PAUSES), 'pause', 'Whispers', 'short_pause', 'zoom:3', 'zoom 3', 'read', 'zoom', 'zoom:0', 'loud:2', 'laugh', 'long  pause']) {
    const text = `Say <${tag}> it`, known = !readTags(text).unknown.length && parseScript(text).flatMap(l => l.chunks).every(c => !/[<>]/.test(c.say));
    assert.equal((await send(one({ text }))).status, known ? 201 : 400, tag);
  }
});

test('a show never takes the place of another one, and gets a name that can be a file', { skip }, async () => {
  assert.deepEqual([(await send(one())).name, (await send(one())).name, (await send(one({}, { name: 'NEWS' }))).name], ['News', 'News 2', 'NEWS 3']);
  for (const name of ['AI: the news', '../../x', ' ..a/b\\c?.. ', 'What? "No" <way>', 'é'.repeat(70), '???']) assert.equal((await send(one({}, { name }))).name, cleanName(name), name);
});

test('SAM knows few tags: that is a note, not a mistake', { skip }, async () => {
  const r = await send(one({ voice: 'Rusty', text: '<whisper>hello</whisper> <long pause> <loud>you</loud>' }));
  assert.equal(r.status, 201);
  assert.match(r.notes.join(), /<whisper> <loud> will do nothing/);
});

test('only for this computer, and nothing else can be done there', { skip }, async () => {
  assert.equal((await send(one(), { Origin: 'https://example.com' })).status, 403);
  assert.equal((await fetch(`${url}/api/guide`, { headers: { Origin: 'https://example.com' } })).status, 403);
  for (const [method, path] of [['PUT', 'guide'], ['DELETE', 'shows'], ['POST', 'guide'], ['POST', 'projects'], ['DELETE', 'profiles'], ['POST', 'profiles'], ['POST', 'projects/x'], ['GET', 'shows']]) assert.ok((await fetch(`${url}/api/${path}`, { method, body: ['GET', 'DELETE'].includes(method) ? undefined : '{}' })).status >= 400, `${method} ${path}`);
  assert.equal((await fetch(`${url}/projects/profiles.json`)).status, 404);
});
