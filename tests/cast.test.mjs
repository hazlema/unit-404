import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { castFile, openCast } from '../src/cast.js';
import { serve, skip } from './server.mjs';

const profile = (id, name, more = {}) => ({ id, name, face: '', avatar: 'anna.svg', voice: 'Rusty', ...more });
/** As database() of project.js, but in memory. */
const memory = (...records) => { const all = new Map(records.map(r => [r.id, r])); return { all: async () => [...all.values()], save: async (put, gone) => { for (const p of put) all.set(p.id, p); for (const id of gone) all.delete(id); } }; };
const names = cast => cast.list.map(p => p.name).join();
let server, url;
test.before(async () => { if (!skip) { server = await serve(); url = `http://localhost:${server.port}/api/profiles`; } });
test.after(() => server?.stop());
test.beforeEach(() => { if (!skip) rmSync(server.folder, { recursive: true, force: true }); });
const file = () => castFile(fetch, url), onDisk = () => JSON.parse(readFileSync(join(server.folder, 'profiles.json'), 'utf8')).profiles.map(p => p.name).join();

test('profiles are a file: added, changed, deleted, and there again next time', { skip }, async () => {
  const cast = await openCast(file(), async () => memory());
  assert.equal(names(cast), '');
  assert.ok(!existsSync(join(server.folder, 'profiles.json')), 'looking makes no file');
  assert.equal(await cast.keep([profile('1', 'Anna')]), true);
  await cast.keep([profile('2', 'Rex')]); await cast.keep([profile('1', 'Anna B')]);
  assert.deepEqual([names(cast), onDisk()], ['Anna B,Rex', 'Anna B,Rex']);
  await cast.keep([], ['2']);
  assert.equal(names(await openCast(file(), async () => memory())), 'Anna B');
});

test('it is no show', { skip }, async () => {
  await (await openCast(file(), async () => memory())).keep([profile('1', 'Anna')]);
  assert.deepEqual((await (await fetch(url.replace('profiles', 'projects'))).json()).projects, []);
});

test('profiles from before there was a file are brought over once, and a deleted one does not come back', { skip }, async () => {
  const db = memory(profile('1', 'Anna'), profile('2', 'Rex')), cast = await openCast(file(), async () => db);
  assert.deepEqual([names(cast), onDisk()], ['Anna,Rex', 'Anna,Rex']);
  assert.ok(!JSON.stringify(cast.list).includes('filed'));
  await cast.keep([], ['1']);
  assert.equal(names(await openCast(file(), async () => db)), 'Rex');
  assert.equal(names(await openCast(file(), async () => memory(profile('3', 'From another browser')))), 'Rex,From another browser');
});

test('two windows: nobody\'s profile gets lost', { skip }, async () => {
  const a = await openCast(file(), async () => memory()), b = await openCast(file(), async () => memory());
  await Promise.all([a.keep([profile('1', 'Anna')]), b.keep([profile('2', 'Rex')])]);
  await a.keep([profile('3', 'Zorp')]);
  assert.deepEqual([names(a), onDisk()], ['Anna,Rex,Zorp', onDisk()]);
});

test('without that server, or with one from before: in the browser, as it was', async () => {
  for (const ask of [async () => { throw new Error('away'); }, async () => new Response('{"error":"There is nothing here."}', { status: 404 }), async () => new Response('<html>')]) {
    const db = memory(profile('1', 'Anna', { filed: true })), cast = await openCast(castFile(ask), async () => db);
    assert.equal(await cast.keep([profile('2', 'Rex')]), true);
    assert.deepEqual([names(cast), (await db.all()).length], ['Anna,Rex', 2]);
  }
  const none = await openCast(castFile(async () => { throw new Error('away'); }), async () => { throw new Error('private'); });
  assert.equal(await none.keep([profile('1', 'Anna')]), false);
  assert.equal(names(none), 'Anna', 'usable until the page closes');
});
