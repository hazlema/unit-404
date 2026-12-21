import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, utimesSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { lookOf, newClip, readProject, writeProject } from '../src/project.js';
import { bringOver, folderStore } from '../src/shows.js';
import { serve, skip } from './server.mjs';

const look = lookOf({ voice: 'Rusty', pitch: 88, speed: 84, throat: 100, mouth: 110, glitch: 45, stepped: true, zoom: true, pattern: 'auto', palette: 'auto', avatar: 'unit-404.svg' });
const show = (name, ...lines) => ({ name, clips: lines.map(l => newClip(l, 1, look)) });
let server;
test.before(async () => { if (!skip) server = await serve(); });
test.after(() => server?.stop());
test.beforeEach(() => { if (!skip) rmSync(server.folder, { recursive: true, force: true }); });

const path = name => join(server.folder, `${name}.u404.json`);
const lines = name => readProject(readFileSync(path(name), 'utf8')).clips.map(c => c.text).join();
/** The folder as { name: 'its,lines' }. */
const disk = () => Object.fromEntries(readdirSync(server.folder).map(f => { const name = f.slice(0, -10); return [name, lines(name)]; }));
const drop = (name, ...said) => { mkdirSync(server.folder, { recursive: true }); writeFileSync(path(name), writeProject(show('whatever', ...said))); };
const news = [], calls = [];
/** A page: its store, with every request written down. */
const page = (ask = fetch) => { news.length = calls.length = 0; return folderStore((text, change) => news.push([text, change]), `http://127.0.0.1:${server.port}/api/projects`, (url, o) => { calls.push(`${o.method} ${decodeURIComponent(url.split('/projects/')[1] || '')}`); return ask(url, o); }); };
/** Look at the folder and take in what is there. */
const look_ = async s => { const seen = await s.list(); s.accept(seen.files); s.forget(seen.gone); return seen; };
const idOf = (seen, name) => seen.files.find(f => f.name === name)?.id;

test('changes are written in order, and quick ones to the same project become one', { skip }, async () => {
  const s = page();
  s.save('a', show('A', '1')); for (const n of '23456') s.save('a', show('A', n));
  s.save('b', show('B', 'x')); s.save('a', show('A', '7')); s.save('b', null); s.save('c', show('B', 'y'));
  assert.ok(s.waiting); await s.list(); assert.ok(!s.waiting);
  assert.deepEqual(disk(), { A: '7', B: 'y' });
  assert.deepEqual(calls, ['PUT A', 'PUT B', 'PUT A', 'DELETE B', 'PUT B', 'GET ']);
  assert.deepEqual(news, []);
});

test('renaming, also to capitals and to a name that just came free', { skip }, async () => {
  const s = page();
  s.save('a', show('A', '1')); s.save('b', show('B', '2')); await s.list();
  s.save('b', show('C', '2')); s.save('a', show('B', '1')); s.save('b', show('c', '2')); await s.list();
  assert.deepEqual([disk(), news], [{ B: '1', c: '2' }, []]);
});

test('a page does not take its own writing for news', { skip }, async () => {
  const s = page();
  s.save('a', show('A', '1')); s.save('a', show('B', '1')); const seen = await s.list();
  assert.deepEqual(seen, { files: [{ id: 'a', name: 'B', stale: false }], gone: [] });
  assert.equal(await s.read('a', true), null);
});

test('only what is opened is read, and a change by somebody else is noticed', { skip }, async () => {
  drop('One', 'a'); drop('Two', 'b');
  const s = page(), seen = await look_(s), one = idOf(seen, 'One');
  assert.deepEqual([seen.files.map(f => f.name), calls], [['One', 'Two'], ['GET ']]);
  const got = await s.read(one, false); assert.equal(got.clips[0].text, 'a'); assert.ok(s.took(one, got.changed));
  assert.equal(await s.read(one, true), null); assert.equal((await s.read(one, false)).clips.length, 1);
  drop('One', 'a', 'more'); drop('Two', 'other');
  const next = await look_(s);
  assert.deepEqual(next.files.map(f => [f.name, f.stale]), [['One', true], ['Two', false]]);   // nobody read Two yet
  assert.equal(idOf(next, 'One'), one);
  assert.deepEqual((await s.read(one, true)).clips.map(c => c.text), ['a', 'more']);
});

test('files that are renamed, added and removed by hand', { skip }, async () => {
  drop('One', 'a'); drop('Two', 'b');
  const s = page(), seen = await look_(s), one = idOf(seen, 'One'), two = idOf(seen, 'Two');
  s.took(one, (await s.read(one)).changed);
  renameSync(path('One'), path('Uno')); rmSync(path('Two')); drop('Three', 'c');
  const next = await look_(s);
  assert.deepEqual([idOf(next, 'Uno'), next.gone, next.files.map(f => f.name)], [one, [two], ['Three', 'Uno']]);
  s.save(one, show('Uno', 'a', 'b')); await s.list();
  assert.deepEqual(disk(), { Three: 'c', Uno: 'a,b' });
});

test('somebody else wrote the file: theirs stays, ours goes under the next name', { skip }, async () => {
  const s = page();
  s.save('a', show('A', 'mine')); await s.list();
  drop('A', 'theirs'); s.save('a', show('A', 'mine', 'too')); await s.list();
  assert.deepEqual([disk(), news.length, news[0][1]], [{ A: 'theirs', 'A 2': 'mine,too' }, 1, { id: 'a', from: 'A', name: 'A 2' }]);
  drop('New', 'theirs'); s.save('n', show('New', 'mine')); s.save('a', show('new', 'mine', 'too')); await s.list();
  assert.deepEqual(disk(), { A: 'theirs', New: 'theirs', 'New 2': 'mine', 'new 3': 'mine,too' });   // and the old name of a is gone
  drop('New 2', 'theirs'); news.length = 0; s.save('n', null); await s.list();
  assert.equal(lines('New 2'), 'theirs'); assert.match(news[0][0], /New 2 was changed by another program just now, so it was not deleted/);
});

test('the file was taken away meanwhile: a change writes it again', { skip }, async () => {
  const s = page();
  s.save('a', show('A', '1')); await s.list(); rmSync(path('A'));
  s.save('a', show('A', '2')); await s.list(); assert.deepEqual([disk(), news], [{ A: '2' }, []]);
  rmSync(path('A')); s.save('a', null); await s.list(); assert.deepEqual([disk(), news], [{}, []]);
});

test('a file that is no project says so, and is left alone', { skip }, async () => {
  mkdirSync(server.folder); writeFileSync(path('Broken'), '{"half');
  const s = page(), seen = await look_(s);
  await assert.rejects(s.read(idOf(seen, 'Broken')), /not a Unit 404 project/);
  assert.equal(readFileSync(path('Broken'), 'utf8'), '{"half');
});

test('no server for a while: everything waits, in order, and is written later', { skip }, async () => {
  const s = page();
  s.save('a', show('A', '1')); s.save('b', show('B', '1')); await s.list();
  await server.halt();
  try {
    s.save('b', null); s.save('a', show('B', '2')); s.save('c', show('A', '3'));
    await assert.rejects(s.list(), e => e.away && /start\.sh/.test(e.message));
    await assert.rejects(s.read('a', true), e => e.away);
    assert.ok(s.waiting); assert.match(news[0][0], /B is not deleted: The app's server does not answer/);
  } finally { await server.start(); }
  s.save('c', show('A', '4')); await s.list();
  assert.deepEqual([disk(), s.waiting, news.at(-1)[0]], [{ A: '4', B: '2' }, false, 'Saving works again.']);
});

test('a server without the API is no folder', { skip }, async () => {
  for (const answer of [() => new Response('<h1>404</h1>', { status: 404 }), () => new Response('<h1>The app</h1>'), () => new Response('{}'), () => { throw new TypeError('failed'); }]) await assert.rejects(page(async () => answer()).list(), e => e.away);
  await assert.rejects(page(async () => Response.json({ error: 'No.' }, { status: 403 })).list(), e => !e.away && e.status === 403);
});

test('one project that is refused does not hold up the others', { skip }, async () => {
  let full = true;
  const s = page((url, o) => (full && o.body?.includes('"big"') ? Promise.resolve(Response.json({ error: 'The disk is full.' }, { status: 500 })) : fetch(url, o)));
  s.save('a', show('A', 'big')); s.save('b', show('B', '1')); await s.list();
  assert.deepEqual([disk(), s.waiting], [{ B: '1' }, true]); assert.match(news[0][0], /^A is not saved: The disk is full\. .*Download a copy/);
  s.save('b', show('B', '2')); s.save('a', show('A', 'big', '2')); s.save('b', show('B', '3')); s.save('a', show('A', 'small')); await s.list();
  assert.deepEqual([disk(), s.waiting], [{ A: 'small', B: '3' }, false], 'and an old state never comes after a newer one');
  full = false; s.save('b', show('B', '4')); await s.list(); assert.deepEqual(disk(), { A: 'small', B: '4' });
  await assert.rejects(s.add({ name: 'Huge', clips: [newClip('x'.repeat(65 * 1024 * 1024), 1, look)] }), /more than 64 MB/);
});

/** What bringOver() needs of the browser's database. */
const browser = (...records) => { const db = { records, save: async changed => { for (const p of changed) db.records = db.records.map(r => (r.id === p.id ? p : r)); } }; return db; };

test('projects from the browser are brought over once, with free and legal names', { skip }, async () => {
  drop('News', 'from the folder');
  const db = browser({ id: '1', ...show('News', 'a') }, { id: '2', ...show('news', 'b') }, { id: '3', ...show('Untitled show') }, { id: '4', ...show('Untitled show', 'c') }, { id: '5', ...show('Empty, but it has a name') }, { id: '6', ...show('12/20: "live"?', 'd') });
  const { names, brought, failed } = await bringOver(db, db.records, page());
  assert.deepEqual([['1', '2', '4', '5', '6', 'News', 'news'].map(k => names.get(k)), brought, failed], [['News 2', 'news 3', 'Untitled show', 'Empty, but it has a name', '12-20 - live', 'News 2', 'news 3'], 5, 0]);
  assert.deepEqual(disk(), { News: 'from the folder', 'News 2': 'a', 'news 3': 'b', 'Untitled show': 'c', 'Empty, but it has a name': '', '12-20 - live': 'd' });
  assert.deepEqual(db.records.map(r => !!r.filed), [true, true, false, true, true, true]);
  rmSync(path('News 2'));
  assert.equal((await bringOver(db, db.records, page())).brought, 0); assert.ok(!('News 2' in disk()), 'a deleted file stays away');
  db.records[0] = { id: '1', ...show('News', 'a', 'and more') };                       // edited in the browser since, so the mark is off
  assert.deepEqual([...(await bringOver(db, db.records, page())).names], [['1', 'News 2'], ['News', 'News 2']]);
});

test('bringing over: what fails is tried again, and what was written without its mark is not written twice', { skip }, async () => {
  const db = browser({ id: '1', ...show('A', 'a') }, { id: '2', ...show('B', 'b') }), keep = db.save, { error } = console;
  db.save = async list => { if (list[0].name === 'A') throw new Error('quota'); return keep(list); };
  let away = true;
  console.error = () => {};
  try {
    const { brought, failed } = await bringOver(db, db.records, page((url, o) => (away && o.method === 'PUT' && /\/B$/.test(url) ? Promise.reject(new TypeError('failed')) : fetch(url, o))));
    assert.deepEqual([brought, failed, disk()], [0, 2, { A: 'a' }]);
  } finally { console.error = error; }
  away = false; db.save = keep;
  assert.equal((await bringOver(db, db.records, page())).brought, 2);
  assert.deepEqual(disk(), { A: 'a', B: 'b' });
});

test('a copy made by hand with the same time and size is a project of its own', { skip }, async () => {
  drop('One', 'a');
  const s = page(), seen = await look_(s), one = idOf(seen, 'One');
  s.took(one, (await s.read(one)).changed);
  copyFileSync(path('One'), path('Copy')); const t = statSync(path('One')); utimesSync(path('Copy'), t.atime, t.mtime);
  const next = await look_(s);
  assert.deepEqual([idOf(next, 'One'), next.gone, next.files.length], [one, [], 2]); assert.notEqual(idOf(next, 'Copy'), one);
});
