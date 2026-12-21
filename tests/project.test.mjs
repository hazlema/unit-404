import test from 'node:test';
import assert from 'node:assert/strict';
import { lookOf, insert, move, drop, patch, same, isEmpty, emptyClip, Shelf, newClip, readProject, writeProject, cleanName, freeName, byName, upgradeProject } from '../src/project.js';

const SAM = { voice: 'Rusty', pitch: 88, speed: 84, throat: 100, mouth: 110 };
const S = { ...SAM, neural: { pitch: -3, tempo: .9, range: 1.4, robot: 33 }, saved: 'x', glitch: 45, stepped: true, zoom: false, pattern: 'Aurora-Lake.glsl', palette: 'auto', glsl: 'vec3 bg() {}', avatar: 'santa-404.svg' };
const rex = { ...S, voice: 'neural:REX' };
const clips = (...ids) => ids.map(id => ({ id, text: id, seed: 1, look: lookOf(S), dur: 1, thumb: '' }));
const ids = list => list.map(c => c.id).join('');

test('a look is everything that makes the take, and only that', () => {
  assert.deepEqual(lookOf(S), { ...SAM, glitch: 45, stepped: true, zoom: false, pattern: 'Aurora-Lake.glsl', palette: 'auto', avatar: 'santa-404.svg' });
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

test('an empty clip goes to the chosen gap, else after the selected clip, else to the end', () => {
  const abc = clips('a', 'b', 'c'), at = where => emptyClip(abc, { seed: 5, ...where }).at;
  assert.deepEqual([at({}), at({ selected: 'a' }), at({ selected: 'c' }), at({ selected: 'gone' })], [3, 1, 3, 3]);
  assert.deepEqual([at({ gap: 0, selected: 'b' }), at({ gap: 2, selected: 'a' }), at({ gap: 3 })], [0, 2, 3]);
  assert.equal(emptyClip([], { seed: 5, look: lookOf(S) }).at, 0);
});

test('an empty clip looks like the clip in front of it, and has nothing else of it', () => {
  const list = [12, 34, 56].map(glitch => ({ ...newClip('x', 1, lookOf({ ...rex, glitch }), { dur: 2, thumb: 'data:,' }), id: `c${glitch}` }));
  const make = where => emptyClip(list, { seed: 5, look: lookOf(S), ...where }).clip;
  assert.deepEqual([make({}), make({ gap: 1 }), make({ selected: 'c34' })].map(c => c.look.glitch), [56, 12, 34]);
  assert.equal(make({ gap: 0 }).look.glitch, 12);                                    // nothing in front: the one after it
  const { id, look, ...rest } = make({ gap: 1 });
  assert.deepEqual(rest, { text: '', seed: 5, dur: 0, thumb: '' });
  assert.ok(id && id !== 'c12');
  assert.deepEqual(look, list[0].look);
  assert.ok(look !== list[0].look && look.neural !== list[0].look.neural);           // a copy, all the way down
  const own = lookOf(S), first = emptyClip([], { seed: 5, look: own }).clip;
  assert.deepEqual(first.look, own); assert.notEqual(first.look, own);
});

test('empty: no line, whatever the settings; it survives a project file', () => {
  const clip = emptyClip([], { seed: 5, look: lookOf(rex) }).clip, [a] = clips('a');
  assert.deepEqual([clip, { ...a, text: ' \n' }, a].map(isEmpty), [true, true, false]);
  const back = readProject(writeProject({ name: 'Show', clips: [a, clip, a] })).clips;
  assert.deepEqual(back.map(isEmpty), [false, true, false]);
  assert.ok(same(back[1], clip) && back[1].seed === 5);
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

test('names are file names', () => {
  for (const [name, clean] of [['News 12/20: "live"?', 'News 12-20 - live'], ['  a   b ', 'a b'], ['12:30', '12-30'], ['a\\b|c<d>*', 'a-b-cd'], ['...hidden', 'hidden'], ['The end...', 'The end'],
    ['a\nb\u0007', 'a b'], ['Ünïcode 日本', 'Ünïcode 日本'], ['u\u0308', 'ü'], ['\ud800x', 'x'], ['x'.repeat(59) + ' y', 'x'.repeat(59)], ['😀'.repeat(61), '😀'.repeat(60)]]) {
    assert.equal(cleanName(name), clean); assert.equal(cleanName(clean), clean);
  }
  for (const nothing of ['', '  ', '..', '. .', '???', '\t']) { assert.equal(cleanName(nothing), 'Untitled show'); assert.equal(cleanName(nothing, 'old'), 'old'); }
});

test('no two projects have the same name, whatever the capitals', () => {
  assert.equal(freeName('Show', ['Shows']), 'Show');
  assert.equal(freeName('Show', ['SHOW']), 'Show 2');
  assert.equal(freeName('Show', ['show', 'Show 2', 'show 3']), 'Show 4');
  assert.equal(freeName('ü', ['U\u0308']), 'ü 2');
  const long = 'x'.repeat(60), next = freeName(long, [long]);
  assert.deepEqual([next.length, next.slice(-3), freeName(long, [long, next]).slice(-3)], [60, 'x 2', 'x 3']);
  assert.deepEqual(['b', 'Show 10', 'show 2', 'A'].map(name => ({ name })).sort(byName).map(p => p.name), ['A', 'b', 'show 2', 'Show 10']);
});

test('the shelf hands out names that are free', () => {
  const { s } = shelf(), name = () => s.project.name;
  s.create('one'); assert.equal(name(), 'one 2');
  s.create(); s.create(); assert.equal(name(), 'Untitled show 2');
  s.rename('ONE'); assert.equal(name(), 'ONE 3');                                     // "one 2" is taken as well
  s.rename('a/b'); assert.equal(name(), 'a-b');
  s.rename('A-B'); assert.equal(name(), 'A-B');                                       // its own name in capitals is free
  s.rename('..'); assert.equal(name(), 'A-B');
});

test('a name we would not give stays when a file has it', () => {
  const s = new Shelf([{ id: 'p', name: 'by hand: 12:30', clips: [] }], 'p');
  s.rename('by hand: 12:30'); assert.deepEqual([s.project.name, s.canUndo], ['by hand: 12:30', false]);
});

test('with nothing there, an empty project stands in, and is saved when something is done with it', () => {
  const log = [], s = new Shelf([], undefined, (changed, gone) => log.push([changed.map(p => p.name).join(), gone.length]));
  assert.deepEqual([s.project.name, s.isBlank, s.clips.length], ['Untitled show', true, 0]);
  s.remove(); assert.deepEqual([s.canUndo, log.length], [false, 0]);
  s.edit(clips('a')); assert.deepEqual([s.isBlank, log.at(-1)], [false, ['Untitled show', 0]]);
  s.remove(); assert.deepEqual([s.isBlank, s.projects.length, log.at(-1)], [true, 1, ['', 1]]);
  s.create(); assert.deepEqual([s.project.name, s.projects.length], ['Untitled show', 1]);   // the stand-in has gone, and so has its name
  s.undo(); assert.deepEqual([s.isBlank, s.projects.length], [true, 1]);
  s.undo(); assert.deepEqual([s.isBlank, s.projects.length, ids(s.clips), log.at(-1)[0]], [false, 1, 'a', 'Untitled show']);
});

const files = () => { const log = [], s = new Shelf([{ id: 'a', name: 'A', clips: clips('a', 'b') }, { id: 'b', name: 'B', clips: null }, { id: 'c', name: 'C', clips: null }], 'a', (changed, gone) => log.push([changed.map(p => p.id).join(), gone.join()])); return { s, log }; };
const there = (...list) => list.map(([id, name, stale = false]) => ({ id, name, stale }));

test('a project that is not read cannot be opened or saved', () => {
  const { s, log } = files();
  s.open('b'); assert.equal(s.openId, 'a');
  s.edit([]); s.rename('AA'); s.create('D'); s.undo(); s.undo(); s.undo();
  assert.deepEqual([s.project.name, ids(s.clips)], ['A', 'ab']);
  assert.ok(log.every(([changed]) => !/\b[bc]\b/.test(changed)), JSON.stringify(log));
  s.read('b', clips('x')); s.open('b'); assert.equal(ids(s.clips), 'x');
  s.open('a'); s.remove('c'); assert.equal(s.openId, 'b');                            // c is not read, b is
  s.remove('c'); assert.deepEqual([s.isBlank, s.projects.map(p => p.name)], [true, ['C', 'Untitled show']]);
});

test('undo puts back what the step changed, and nothing else', () => {
  const { s } = files();
  s.rename('AA'); s.edit(clips('x')); s.read('b', clips('q')); s.open('b'); s.edit(clips('q', 'r'));
  s.open('a'); s.refresh('x', { dur: 5 }); s.edit(clips('x', 'y'));
  s.undo(); assert.deepEqual([s.openId, ids(s.clips)], ['a', 'x']);
  s.open('b'); s.read('a', [{ ...clips('new')[0], seed: 2 }]);                                             // written by somebody else: its own steps are history
  s.undo(); assert.deepEqual([s.openId, ids(s.clips)], ['b', 'q']);
  assert.deepEqual([s.canUndo, ids(s.projects.find(p => p.id === 'a').clips)], [false, 'new']);
});

test('undo of a delete finds its name taken: both stay', () => {
  const { s } = files();
  s.remove('b'); s.update(there(['b', 'B'], ['c', 'C'], ['n', 'A']), []);
  s.undo(); assert.deepEqual([s.project.name, ids(s.clips), s.projects.map(p => p.name).sort()], ['A 2', 'ab', ['A', 'A 2', 'B', 'C']]);
});

test('the folder changed: new files, files that are gone, other names, other clips', () => {
  const { s, log } = files();
  s.read('b', clips('x')); s.open('b'); s.edit([]); s.open('a'); s.edit(clips('a')); const saved = log.length;
  s.update(there(['a', 'A by hand'], ['b', 'B', true], ['d', 'D']), ['c']);
  assert.deepEqual(s.projects.map(p => [p.id, p.name, p.clips && ids(p.clips)]), [['a', 'A by hand', 'a'], ['b', 'B', null], ['d', 'D', null]]);
  assert.equal(log.length, saved, 'none of that is ours to save');
  s.undo(); assert.deepEqual([ids(s.clips), s.project.name, s.canUndo], ['ab', 'A by hand', false]);   // the step in B went with its clips
  s.update(there(['b', 'B'], ['d', 'D']), ['a']); assert.equal(s.openId, 'a', 'the open one is for the page to sort out');
  s.update([], []); assert.equal(s.projects.length, 3, 'what is not mentioned stays');
});

test('clips that are read again keep their ids where they are the same', () => {
  const { s } = files(), [a, b] = clips('a', 'b');
  s.read('a', [{ ...b, id: '1' }, { ...a, id: '2', seed: 9 }, { ...a, id: '3' }, { ...a, id: '4' }]);
  assert.deepEqual(s.clips.map(c => c.id), ['b', '2', 'a', '4']);
});

test('another name for the file: taken over, unless it was renamed here meanwhile', () => {
  const { s, log } = files();
  s.called('a', 'A', 'A 2'); assert.equal(s.project.name, 'A 2');
  s.called('a', 'A', 'A 3'); assert.deepEqual([s.project.name, log.length, s.canUndo], ['A 2', 0, false]);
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
  for (const bad of [null, 3, {}, { text: 5 }, { text: 'no look' }, { ...good.clips[0], text: 'y'.repeat(20001) }]) assert.throws(() => file({ clips: [good.clips[0], bad] }), /Clip 2 in that file cannot be read/); // not left out: the next change would write the file without it
  assert.equal(file({ name: { a: 1 } }).name, 'Untitled show');
  assert.equal(file({ name: 'n'.repeat(500) }).name.length, 60);
  for (const thumb of ['javascript:alert(1)', 'x" onerror="alert(1)', 'data:text/html;base64,AAA=', 'https://example.com/x.png', 5]) assert.equal(file({}, { thumb }).clips[0].thumb, '');
  for (const avatar of ['../../secret.svg', 'https://example.com/x.svg', 'a/b.svg', 5]) assert.equal(file({}, { look: { ...S, avatar } }).clips[0].look.avatar, 'unit-404.svg');
  const { look, seed, dur, text } = file({}, { seed: 'x', dur: -4, text: 'y'.repeat(9999), look: { ...S, pitch: 'loud', glitch: 1e9, stepped: 'yes', zoom: undefined, pattern: '"><b>', palette: {}, voice: 5 } }).clips[0];
  assert.deepEqual([look.glitch, look.stepped, look.zoom, look.pattern, look.palette, seed, dur, text.length], [100, true, true, 'auto', 'auto', 0, 0, 9999]);
  assert.ok(Number.isFinite(look.pitch) && typeof look.voice === 'string');
  assert.equal(file({}, { look: { ...S, avatar: '__custom', svg: 5 } }).clips[0].look.avatar, 'unit-404.svg');   // no drawing in there
});

test('a clip names its background; the numbers of before are turned into names, in project files and in stored projects', () => {
  const clip = pattern => ({ ...newClip('hi', 1, lookOf(S)), look: { ...lookOf(S), pattern } });
  const file = pattern => readProject(JSON.stringify({ format: 'unit404-project', version: 1, name: 'x', clips: [clip(pattern)] })).clips[0].look.pattern;
  for (const [was, is] of [['9', 'Synthwave-Sunset.glsl'], [0, 'Sunburst.glsl'], ['auto', 'auto'], ['My New_One.glsl', 'My New_One.glsl'], ['../../x.glsl', 'auto'], ['https://example.com/x.glsl', 'auto']]) assert.equal(file(was), is);
  const old = { id: 'p', name: 'Old', clips: [clip('9'), clip('auto'), clip('custom')] }, now = upgradeProject(old);
  assert.deepEqual(now.clips.map(c => c.look.pattern), ['Synthwave-Sunset.glsl', 'auto', 'custom']);
  assert.deepEqual({ ...now, clips: now.clips.map((c, i) => ({ ...c, look: { ...c.look, pattern: old.clips[i].look.pattern } })) }, old, 'and nothing else changes');
  assert.ok(same(now.clips[0], { ...now.clips[0], look: lookOf({ ...S, pattern: 'Synthwave-Sunset.glsl' }) }), 'in the panel it is the clip as saved');
});

test('a clip keeps its Kokoro voice, in a project file too', () => {
  const clip = newClip('Hello.', 3, lookOf({ ...S, voice: 'kokoro:am_michael', neural: { pitch: 1, tempo: 1, range: 1, robot: 0 } }));
  const back = readProject(writeProject({ name: 'Show', clips: [clip] })).clips[0];
  assert.deepEqual([back.look.voice, back.look.neural], ['kokoro:am_michael', { pitch: 1, tempo: 1, range: 1, robot: 0 }]);
  assert.ok(same(back, clip));
});

test('clips read once more keep their ids, also one that was changed in the file', () => {
  const { s } = files(), [a, b] = ['a', 'b'].map((id, i) => ({ ...clips(id)[0], seed: i + 5 }));
  s.edit([a, b]);
  s.read('a', [{ ...b, id: 'z1', text: 'b, better' }, { ...a, id: 'z2' }, { ...clips('new')[0], seed: 9 }]);
  assert.deepEqual(s.clips.map(c => [c.id, c.text]), [['b', 'b, better'], ['a', 'a'], ['new', 'new']]);
});

test('close: an empty show stands in, nothing is saved, and it goes when another one opens', () => {
  const { s, log } = files();
  s.close(); assert.deepEqual([s.isBlank, s.project.name, ids(s.clips), log.length], [true, 'Untitled show', '', 0]);
  const { openId } = s; s.close(); assert.equal(s.openId, openId);
  s.open('a'); assert.deepEqual([s.projects.some(p => p.id === openId), s.openId, log.length], [false, 'a', 0]);
  s.close(); s.edit(clips('x')); assert.deepEqual([s.isBlank, log.length, s.projects.length], [false, 1, 4], 'a clip makes it a project');
});
