import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { request } from 'node:http';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { cleanName } from '../src/project.js';
import { serve, skip } from './server.mjs';

const project = (name, more = {}) => JSON.stringify({ format: 'unit404-project', version: 1, name, clips: [], ...more });
let server;
/** As raw as it gets: fetch() would tidy the path up. */
const ask = (method, path, { body, headers = {}, host = '127.0.0.1' } = {}) => new Promise((resolve, reject) => {
  const r = request({ host, port: server.port, method, path, headers }, res => {
    let text = ''; res.setEncoding('utf8'); res.on('data', d => { text += d; });
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text, get data() { return JSON.parse(text); } }));
  });
  r.on('error', reject); r.end(body);
});
const at = name => `/api/projects/${encodeURIComponent(name)}`;
const file = name => join(server.folder, `${name}.u404.json`);
test.before(async () => { if (!skip) server = await serve(); });
test.after(() => server?.stop());

test('projects are files: list, write, read, remove', { skip }, async () => {
  assert.deepEqual((await ask('GET', '/api/projects')).data, { folder: server.folder, projects: [] });
  assert.ok(!existsSync(server.folder), 'the folder is made when something goes in');
  const put = await ask('PUT', at('My show'), { body: project('My show') });
  assert.equal(put.status, 200);
  assert.equal(readFileSync(file('My show'), 'utf8'), project('My show'));
  assert.deepEqual((await ask('GET', '/api/projects')).data.projects, [{ name: 'My show', changed: put.data.changed }]);
  const got = await ask('GET', at('My show'));
  assert.deepEqual([got.status, got.text, got.headers.etag], [200, project('My show'), `"${put.data.changed}"`]);
  const again = await ask('PUT', at('My show'), { body: project('My show', { clips: [1] }) });
  assert.notEqual(again.data.changed, put.data.changed);
  assert.equal((await ask('DELETE', at('My show'))).status, 200);
  assert.deepEqual(readdirSync(server.folder), []);                                  // no drafts left behind either
  assert.deepEqual([(await ask('GET', at('My show'))).status, (await ask('DELETE', at('My show'))).status], [404, 404]);
});

test('the headers for threads and no caching are on every answer', { skip }, async () => {
  for (const [method, path] of [['GET', '/index.html'], ['GET', '/nope'], ['GET', '/api/projects'], ['GET', at('nope')], ['PUT', at('nope')], ['PUT', '/x'], ['DELETE', at('nope')]]) {
    const { headers } = await ask(method, path);
    assert.deepEqual([headers['cross-origin-opener-policy'], headers['cross-origin-embedder-policy'], headers['cache-control']], ['same-origin', 'credentialless', 'no-cache'], `${method} ${path}`);
  }
});

test('only when it is still the file you know', { skip }, async () => {
  const none = { 'If-None-Match': '*' }, only = changed => ({ 'If-Match': `"${changed}"` });
  const a = (await ask('PUT', at('A'), { body: project('A'), headers: none })).data.changed;
  for (const name of ['A', 'a']) assert.equal((await ask('PUT', at(name), { body: project('x'), headers: none })).status, 412, name);
  const b = (await ask('PUT', at('A'), { body: project('A', { clips: [1] }), headers: only(a) })).data.changed;
  assert.equal((await ask('PUT', at('A'), { body: project('x'), headers: only(a) })).status, 412);
  assert.equal((await ask('DELETE', at('A'), { headers: only(a) })).status, 412);
  assert.equal(readFileSync(file('A'), 'utf8'), project('A', { clips: [1] }));
  assert.equal((await ask('DELETE', at('A'), { headers: only(b) })).status, 200);
  assert.equal((await ask('PUT', at('A'), { body: project('x'), headers: only(b) })).status, 412, 'gone is not the same either');
});

test('renaming: the new file, then the old one goes', { skip }, async () => {
  await ask('PUT', at('Old'), { body: project('Old') }); await ask('PUT', at('Other'), { body: project('Other') });
  const move = (to, was, headers) => ask('PUT', `${at(to)}?was=${encodeURIComponent(was)}`, { body: project(to), headers });
  assert.equal((await move('Other', 'Old')).status, 412); assert.equal((await move('other', 'Old')).status, 412);
  assert.equal((await move('New', 'Old', { 'If-Match': '"1-1"' })).status, 412);
  assert.equal((await move('New', 'Nothing')).status, 404);
  assert.deepEqual(readdirSync(server.folder).sort(), ['Old.u404.json', 'Other.u404.json']);
  assert.equal((await move('New & ü', 'Old')).status, 200);
  assert.equal((await move('new & Ü', 'New & ü')).status, 200);                      // only capitals
  assert.deepEqual(readdirSync(server.folder).sort(), ['Other.u404.json', 'new & Ü.u404.json']);
  await ask('DELETE', at('Other')); await ask('DELETE', at('new & Ü'));
});

test('names: whatever the app makes of one is fine, and nothing gets out of the folder', { skip }, async () => {
  for (const name of ['News 12/20: "live"?', '..', 'Ünïcode 日本', '😀'.repeat(70), 'e\u0301', ' . a . ', 'x'.repeat(200), '100% + #1 & more?']) {
    const clean = cleanName(name);
    assert.equal((await ask('PUT', at(clean), { body: project(clean) })).status, 200, clean);
    assert.ok((await ask('GET', '/api/projects')).data.projects.some(p => p.name === clean), clean);
    assert.equal((await ask('DELETE', at(clean))).status, 200, clean);
  }
  writeFileSync(join(server.folder, '..', 'secret.u404.json'), project('secret')); writeFileSync(join(server.folder, '.hidden.u404.json'), project('hidden'));
  writeFileSync(join(server.folder, 'notes.txt'), 'mine'); mkdirSync(file('A folder'));
  const bad = ['../secret', '..%2Fsecret', '%2e%2e%2fsecret', '..%5Csecret', '.hidden', '%2Ehidden', 'a%2Fb', '/etc/passwd', '%00', 'a%00', '..', '', 'x'.repeat(61), 'a.', '%20a', 'a%0Ab', '%FF', 'notes.txt%00', 'con:', '%ED%A0%80'];
  for (const name of bad) {
    for (const method of ['GET', 'DELETE']) assert.ok([400, 404].includes((await ask(method, `/api/projects/${name}`)).status), `${method} ${name}`);
    assert.equal((await ask('PUT', `/api/projects/${name}`, { body: project('x') })).status, 400, `PUT ${name}`);
  }
  assert.deepEqual((await ask('GET', '/api/projects')).data.projects, []);
  assert.deepEqual(readdirSync(server.folder).sort(), ['.hidden.u404.json', 'A folder.u404.json', 'notes.txt']);
  assert.ok(existsSync(join(server.folder, '..', 'secret.u404.json')));
});

test('a name we would not give, but a file has it: it is there, and stays usable', { skip }, async () => {
  const name = 'by hand: 12:30?';
  writeFileSync(file(name), project('something else'));
  assert.ok((await ask('GET', '/api/projects')).data.projects.some(p => p.name === name));
  assert.equal((await ask('PUT', at(name), { body: project(name) })).status, 200);
  assert.equal((await ask('PUT', `${at('By hand')}?was=${encodeURIComponent(name)}`, { body: project('By hand') })).status, 200);
  assert.deepEqual([existsSync(file(name)), existsSync(file('By hand'))], [false, true]);
  await ask('DELETE', at('By hand'));
});

test('only projects go in, up to 64 MB', { skip }, async () => {
  for (const body of ['', 'nope', '[]', 'null', '{}', '{"format":"unit404-performance"}', '['.repeat(1e5)]) assert.equal((await ask('PUT', at('Bad'), { body })).status, 400, body.slice(0, 40));
  const big = await ask('PUT', at('Bad'), { body: project('Bad', { x: 'x'.repeat(64 * 1024 * 1024) }) });
  assert.deepEqual([big.status, big.data.error], [413, 'A project can be up to 64 MB.']);
  assert.ok(!existsSync(file('Bad')));
});

test('other websites and other computers get nothing', { skip }, async () => {
  await ask('PUT', at('Mine'), { body: project('Mine') });
  const { port } = server, ways = [
    { headers: { Host: 'evil.example' } }, { headers: { Host: `evil.example:${port}` } }, { headers: { Host: 'localhost.evil.example' } },
    { headers: { Origin: 'https://evil.example' } }, { headers: { Origin: 'null' } }, { headers: { Origin: `http://127.0.0.1:${port + 1}` } }, { headers: { Origin: `http://localhost:${port}` } },
  ];
  const away = Object.values(networkInterfaces()).flat().find(i => i.family === 'IPv4' && !i.internal)?.address; // this computer, but seen from outside
  if (away) ways.push({ host: away }, { host: away, headers: { Host: `localhost:${port}` } });
  for (const way of ways) for (const [method, path] of [['GET', '/api/projects'], ['GET', at('Mine')], ['PUT', at('Mine')], ['PUT', at('Theirs')], ['DELETE', at('Mine')]]) {
    const r = await ask(method, path, { ...way, body: method === 'PUT' ? project('x') : undefined });
    assert.equal(r.status, 403, `${method} ${path} ${JSON.stringify(way)}`); assert.ok(!r.text.includes('Mine'));
  }
  assert.deepEqual(readdirSync(server.folder).filter(f => /^(Mine|Theirs)/.test(f)).map(f => readFileSync(join(server.folder, f), 'utf8')), [project('Mine')]);
  for (const Host of [`localhost:${port}`, `LOCALHOST:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`, 'localhost']) assert.equal((await ask('GET', '/api/projects', { headers: { Host, Origin: `http://${Host}` } })).status, 200, Host);
  await ask('DELETE', at('Mine'));
});

test('the folder is not among the files of the app', { skip }, async () => {
  const f = encodeURIComponent('In here.u404.json');
  await ask('PUT', at('In here'), { body: project('x') });
  for (const path of ['/projects', '/projects/', `/projects/${f}`, `//projects/${f}`, `/./projects/${f}`, `/tools/../projects/${f}`, `/%70rojects/${f}`, `/projects%2F${f}`, `/x/..%2fprojects/${f}`, `/projects/${f}?x`, `/projects/./${f}/`, '/api', '/api/', '/api/x', '/./api/projects', '/%61pi/projects', '/API/projects']) {
    for (const method of ['GET', 'HEAD']) assert.equal((await ask(method, path)).status, 404, `${method} ${path}`);
  }
  for (const path of ['/', '/index.html', '/tools/serve.py']) assert.equal((await ask('GET', path)).status, 200, path);
  await ask('DELETE', at('In here'));
});

test('files that a file manager named are projects too', { skip }, async () => {
  mkdirSync(server.folder, { recursive: true });
  const put = (name, text) => writeFileSync(join(server.folder, name), project(text));
  put('Late.u404.json', 'late'); put('Late.u404 (Copy).json', 'copy'); put('Morning.json', 'morning'); put('Late.json', 'other'); put('Late.JSON.txt', 'no');
  const names = (await ask('GET', '/api/projects')).data.projects.map(p => p.name).sort();
  assert.deepEqual(names, ['Late', 'Late (Copy)', 'Late 2', 'Morning']);
  assert.equal((await ask('GET', at('Late 2'))).text, project('other'));
  await ask('PUT', at('Morning'), { body: project('changed') });
  assert.equal(readFileSync(join(server.folder, 'Morning.json'), 'utf8'), project('changed'), 'it stays in its own file');
  await ask('PUT', `${at('Evening')}?was=Morning`, { body: project('changed') });
  assert.deepEqual(readdirSync(server.folder).filter(f => /^[LME]/.test(f)).sort(), ['Evening.u404.json', 'Late.JSON.txt', 'Late.json', 'Late.u404 (Copy).json', 'Late.u404.json']);
  for (const name of ['Late', 'Late (Copy)', 'Late 2', 'Evening']) { const list = (await ask('GET', '/api/projects')).data.projects; if (list.some(p => p.name === name)) assert.equal((await ask('DELETE', at(name))).status, 200, name); }
});

test('the address that a terminal may open is fine too, and a second start says what is wrong', { skip }, async () => {
  assert.equal((await ask('GET', '/api/projects', { headers: { Host: `0.0.0.0:${server.port}` } })).status, 200);
  const again = spawnSync('python3', [join(server.app, 'tools', 'serve.py'), String(server.port)], { encoding: 'utf8' });
  assert.deepEqual([again.status, /is taken/.test(again.stderr), /Traceback/.test(again.stderr)], [1, true, false]);
});
