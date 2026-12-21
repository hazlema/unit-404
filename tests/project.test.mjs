import test from 'node:test';
import assert from 'node:assert/strict';
import { lookOf, insert, move, drop, patch, same, Shelf, newClip, readProject, writeProject } from '../src/project.js';

const SAM = { voice: 'Rusty', pitch: 88, speed: 84, throat: 100, mouth: 110 };
const S = { ...SAM, neural: { pitch: -3, tempo: .9, range: 1.4, robot: 33 }, saved: 'x', glitch: 45, stepped: true, zoom: false, pattern: '9', palette: 'auto', glsl: 'vec3 bg() {}', avatar: 'santa-404.svg' };
const rex = { ...S, voice: 'neural:REX' };
const clips = (...ids) => ids.map(id => ({ id, text: id, seed: 1, look: lookOf(S), dur: 1, thumb: '' }));
const ids = list => list.map(c => c.id).join('');

test('a look is everything that makes the take, and only that', () => {
  assert.deepEqual(lookOf(S), { ...SAM, glitch: 45, stepped: true, zoom: false, pattern: '9', palette: 'auto', avatar: 'santa-404.svg' });
  assert.deepEqual(lookOf(rex).neural, S.neural);
  assert.equal(lookOf(rex).throat, undefined);
  assert.notEqual(lookOf(rex).neural, rex.neural);                                   // a copy: the sliders move on
});

test('a custom drawing and a custom shader go along, but only when they are used', () => {
  const l = lookOf({ ...S, pattern: 'custom', avatar: '__custom' }, '<svg/>');
  assert.deepEqual([l.svg, l.glsl], ['<svg/>', S.glsl]);
  assert.deepEqual([lookOf(S, '<svg/>').svg, lookOf(S, '<svg/>').glsl], [undefined, undefined]);
});

test('inserting, dropping, patching', () => {
  const abc = clips('a', 'b', 'c'), [x] = clips('x');
  assert.equal(ids(insert(abc, x)), 'abcx');
  assert.equal(ids(insert(abc, x, 0)), 'xabc');
  assert.equal(ids(insert(abc, x, 2)), 'abxc');
  assert.equal(ids(insert(abc, x, 99)), 'abcx');
  assert.equal(ids(drop(abc, 'b')), 'ac');
  assert.deepEqual(patch(abc, 'b', { text: 'B' }).map(c => c.text), ['a', 'B', 'c']);
  assert.equal(ids(abc), 'abc');
});

test('moving goes to a gap, counted before the clip is taken out', () => {
  const abcd = clips('a', 'b', 'c', 'd');
  assert.equal(ids(move(abcd, 'a', 2)), 'bacd');
  assert.equal(ids(move(abcd, 'a', 4)), 'bcda');
  assert.equal(ids(move(abcd, 'd', 0)), 'dabc');
  assert.equal(ids(move(abcd, 'c', 1)), 'acbd');
  for (const gap of [1, 2]) assert.equal(move(abcd, 'b', gap), abcd, 'next to itself is no move');
  for (const gap of [-1, 5]) assert.equal(move(abcd, 'b', gap), abcd, 'and neither is off the end');
});

test('same: text and look, whatever the order of the settings', () => {
  const [a] = clips('a'), flipped = { ...a, id: 'z', look: Object.fromEntries(Object.entries(a.look).reverse()) };
  assert.ok(same(a, flipped));
  assert.ok(same({ ...a, text: ' a ' }, a));
  assert.ok(!same({ ...a, text: 'b' }, a));
  assert.ok(!same({ ...a, look: { ...a.look, glitch: 46 } }, a));
});

const shelf = () => { const log = [], s = new Shelf([{ id: 'p', name: 'One', clips: clips('a', 'b') }], 'p', (changed, gone) => log.push([changed.map(p => p.id).join(), gone.join()])); return { s, log }; };

test('every edit is saved and can be undone, in order', () => {
  const { s, log } = shelf();
  s.edit(drop(s.clips, 'a')); s.rename('Two');
  assert.deepEqual([ids(s.clips), s.project.name, log.length], ['b', 'Two', 2]);
  s.undo(); assert.deepEqual([ids(s.clips), s.project.name], ['b', 'One']);
  s.undo(); assert.deepEqual([ids(s.clips), s.canUndo, log.length], ['ab', false, 4]);
  s.undo(); assert.equal(ids(s.clips), 'ab');
});

test('an edit that changes nothing is no step', () => {
  const { s, log } = shelf();
  s.edit(move(s.clips, 'a', 1)); s.rename('One'); s.rename('  ');
  assert.deepEqual([s.canUndo, log.length, s.project.name], [false, 0, 'One']);
});

test('projects: new, switch, delete, and back', () => {
  const { s, log } = shelf();
  s.create('Show', clips('x'));
  assert.deepEqual([s.project.name, ids(s.clips), s.projects.length], ['Show', 'x', 2]);
  s.open('p'); assert.equal(s.project.name, 'One');
  s.open('nope'); assert.equal(s.project.name, 'One');
  s.remove(); assert.deepEqual([s.project.name, s.projects.length, log.at(-1)], ['Show', 1, ['', 'p']]);
  s.undo(); assert.deepEqual([s.project.name, s.projects.length, log.at(-1)], ['One', 2, ['p', '']]);
  s.remove(); s.remove();
  assert.deepEqual([s.projects.length, s.clips.length], [1, 0]);                     // there is always one to work in
});

test('a fresh length or picture is saved, but is no step to undo', () => {
  const { s, log } = shelf();
  s.refresh('b', { dur: 9 });
  assert.deepEqual([s.clips[1].dur, s.canUndo, log.length], [9, false, 1]);
  s.refresh('b', { dur: 9 }); s.refresh('gone', { dur: 9 });
  assert.equal(log.length, 1);
});

test('a project file comes back as it was, with ids of its own', () => {
  const p = { id: 'p', name: 'Ho & ho', clips: [newClip('<rise>Hi', 7, lookOf(rex), { dur: 2.5, thumb: 'data:image/jpeg;base64,AAA=' }), newClip('x', 8, lookOf({ ...S, pattern: 'custom', avatar: '__custom' }, '<svg/>'))] };
  const back = readProject(writeProject(p)), bare = l => l.map(({ id, ...c }) => c);
  assert.equal(back.name, p.name);
  assert.deepEqual(bare(back.clips), bare(p.clips));
  assert.ok(back.clips.every(c => c.id && !p.clips.some(o => o.id === c.id)));
});

test('a project file is not trusted', () => {
  const good = JSON.parse(writeProject({ name: 'x', clips: [newClip('hi', 1, lookOf(S))] }));
  const file = (change, clip = {}) => readProject(JSON.stringify({ ...good, ...change, clips: change.clips || [{ ...good.clips[0], ...clip }] }));
  for (const text of ['', 'nope', '[]', 'null', '{}', '{"format":"unit404-performance"}', JSON.stringify({ ...good, clips: 'x' })]) assert.throws(() => readProject(text), /not a Unit 404 project/, text);
  assert.throws(() => readProject(JSON.stringify({ ...good, version: 2 })), /newer version/);
  assert.equal(file({ clips: [null, 3, {}, { text: 5 }, { text: 'no look' }, good.clips[0]] }).clips.length, 1);
  assert.equal(file({ name: { a: 1 } }).name, 'Untitled show');
  assert.equal(file({ name: 'n'.repeat(500) }).name.length, 60);
  for (const thumb of ['javascript:alert(1)', 'x" onerror="alert(1)', 'data:text/html;base64,AAA=', 'https://example.com/x.png', 5]) assert.equal(file({}, { thumb }).clips[0].thumb, '');
  for (const avatar of ['../../secret.svg', 'https://example.com/x.svg', 'a/b.svg', 5]) assert.equal(file({}, { look: { ...S, avatar } }).clips[0].look.avatar, 'unit-404.svg');
  const { look, seed, dur, text } = file({}, { seed: 'x', dur: -4, text: 'y'.repeat(9999), look: { ...S, pitch: 'loud', glitch: 1e9, stepped: 'yes', zoom: undefined, pattern: '"><b>', palette: {}, voice: 5 } }).clips[0];
  assert.deepEqual([look.glitch, look.stepped, look.zoom, look.pattern, look.palette, seed, dur, text.length], [100, true, true, 'auto', 'auto', 0, 0, 2000]);
  assert.ok(Number.isFinite(look.pitch) && typeof look.voice === 'string');
  assert.equal(file({}, { look: { ...S, avatar: '__custom', svg: 5 } }).clips[0].look.avatar, 'unit-404.svg');   // no drawing in there
});

test('a clip keeps its Kokoro voice, in a project file too', () => {
  const clip = newClip('Hello.', 3, lookOf({ ...S, voice: 'kokoro:am_michael', neural: { pitch: 1, tempo: 1, range: 1, robot: 0 } }));
  const back = readProject(writeProject({ name: 'Show', clips: [clip] })).clips[0];
  assert.deepEqual([back.look.voice, back.look.neural], ['kokoro:am_michael', { pitch: 1, tempo: 1, range: 1, robot: 0 }]);
  assert.ok(same(back, clip));
});
