import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { KNOWN, filesIn, inOrder, nameOf, patternOf, dealFrom, loadBackgrounds } from '../src/backgrounds.js';

const page = 'http://localhost:8404/', at = `${page}backgrounds/`;

test('the backgrounds that come with the app are there, each with a bg()', () => {
  const dir = new URL('../backgrounds/', import.meta.url), files = readdirSync(dir);
  assert.equal(KNOWN.length, 15);
  for (const file of KNOWN) {
    assert.ok(files.includes(file), file);
    assert.match(readFileSync(new URL(file, dir), 'utf8'), /^vec3 bg\(vec2 p, float t, float lvl, vec3 a, vec3 b\) \{$/m, file);
  }
});

test('names in the menu come from the file names', () => {
  assert.deepEqual(['Aurora-Lake.glsl', 'My New_One.glsl', 'a--b.GLSL', 'x.y.glsl', '--.glsl'].map(nameOf), ['Aurora Lake', 'My New One', 'a b', 'x.y', '--.glsl']);
});

test('the known ones keep their places, new ones come after them by name', () => {
  assert.deepEqual(inOrder([...KNOWN].reverse()), KNOWN);
  assert.deepEqual(inOrder(['zebra.glsl', 'Rings.glsl', 'Émile.glsl', 'apple.glsl', 'Sunburst.glsl', 'Dots.glsl']),
    ['Sunburst.glsl', 'Rings.glsl', 'apple.glsl', 'Dots.glsl', 'Émile.glsl', 'zebra.glsl']);
});

test('what was stored as a number is a file name now', () => {
  assert.deepEqual([0, '0', 9, '14'].map(patternOf), ['Sunburst.glsl', 'Sunburst.glsl', 'Synthwave-Sunset.glsl', 'Context-Window.glsl']);
  assert.equal(patternOf('16'), 'Grid-Tunnel.glsl');                                  // numbers went around, too
  for (const v of ['auto', 'custom', 'Aurora-Lake.glsl', 'My New_One.glsl', "Tom's (2nd) & más.glsl"]) assert.equal(patternOf(v), v);
});

test('anything but a plain file name is auto', () => {
  for (const v of [undefined, null, {}, -1, 1.5, '', 'Aurora-Lake', 'x.svg', '../x.glsl', 'a/b.glsl', 'a\\b.glsl', '/x.glsl', 'https://example.com/x.glsl', '.glsl', '..glsl', '.x.glsl', 'a\nb.glsl', '"><b>', ['x.glsl'], `${'x'.repeat(300)}.glsl`]) assert.equal(patternOf(v), 'auto', String(v));
});

test("the folder page of Python's server", () => {
  assert.deepEqual(filesIn(`<!DOCTYPE HTML PUBLIC "-//W3C//DTD HTML 4.01//EN" "http://www.w3.org/TR/html4/strict.dtd">
    <title>Directory listing for /backgrounds/</title><ul>
    <li><a href="Aurora-Lake.glsl">Aurora-Lake.glsl</a></li>
    <li><a href="My%20New_One.glsl">My New_One.glsl</a></li>
    <li><a href="M%C3%A1s%20%26%20m%C3%A1s%3F%20100%25.glsl">Más &amp; más? 100%.glsl</a></li>
    <li><a href="notes.txt">notes.txt</a></li>
    <li><a href=".hidden.glsl">.hidden.glsl</a></li>
    <li><a href="old/">old/</a></li></ul>`, at), ['Aurora-Lake.glsl', 'My New_One.glsl', 'Más & más? 100%.glsl']);
});

test('the folder pages of other servers', () => {
  const page = (...links) => links.map(l => `<tr><td><a ${l}>x</a></td></tr>`).join('');
  const all = { // links as Apache, nginx, http-server, serve and Live Server write them
    apache: page('href="?C=N;O=D"', 'href="/"', 'href="Dots.glsl"', 'href="My%20Own.glsl"'),
    nginx: page('href="../"', 'href="Dots.glsl"', 'href="My%20Own.glsl"'),
    dots: page('href="../"', 'href="./Dots.glsl"', 'href="./My%20Own.glsl"'),
    absolute: page('href="/"', 'href="/backgrounds/Dots.glsl" title="Dots.glsl" class="file glsl"', 'href="/backgrounds/My%20Own.glsl"'),
    whole: page(`href="${at}Dots.glsl"`, `href="${at}My%20Own.glsl"`),
    sloppy: page("class='x' HREF = 'Dots.glsl?v=2#top'", 'href=./My%20Own.glsl', 'href="Dots.glsl"', 'data-href="No.glsl"', 'href="http://[/x.glsl"', 'href="&#99999999999;.glsl"'),
    raw: page('href="Dots.glsl"', 'href="My Own.glsl"'),
  };
  for (const [server, html] of Object.entries(all)) assert.deepEqual(filesIn(html, at), ['Dots.glsl', 'My Own.glsl'], server);
  assert.deepEqual(filesIn(page('href="Tom&#39;s &amp; more.glsl"', 'href="50%.glsl"'), at), ["Tom's & more.glsl", '50%.glsl']);
  assert.deepEqual(filesIn(page('href="/backgrounds/old/A.glsl"', 'href="old/B.glsl"', 'href="/C.glsl"', 'href="https://example.com/backgrounds/D.glsl"', 'href="a%2Fb.glsl"', 'href="..%2Fe.glsl"', 'href="javascript:x.glsl"'), at), [], 'right in the folder, and nowhere else');
  assert.deepEqual(filesIn(page('href="/My%20App/backgrounds/Dots.glsl"'), 'http://localhost/My App/backgrounds/'), ['Dots.glsl']);
  assert.deepEqual(filesIn('', at), []);
});

/** A server with these files; `folder`: its page about backgrounds/, if it has one. */
const server = (files, folder) => async path => {
  if (path === 'backgrounds/' && folder !== undefined) return folder;
  const file = decodeURIComponent(path.replace('backgrounds/', ''));
  if (!(file in files)) throw new Error(404);
  return files[file];
};

test('loading what the folder lists', async () => {
  const get = server({ 'My New_One.glsl': 'new', 'Rings.glsl': 'rings' }, '<a href="My%20New_One.glsl">x</a><a href="Rings.glsl">x</a><a href="Locked.glsl">x</a>');
  assert.deepEqual(await loadBackgrounds(get, page), [{ file: 'Rings.glsl', glsl: 'rings' }, { file: 'Locked.glsl', error: '404' }, { file: 'My New_One.glsl', glsl: 'new' }]);
});

test('a server that lists nothing gets asked for the known ones', async () => {
  const files = { 'Rings.glsl': 'rings', 'Sunburst.glsl': 'sun', 'Unknown.glsl': 'x' }, got = [{ file: 'Sunburst.glsl', glsl: 'sun' }, { file: 'Rings.glsl', glsl: 'rings' }];
  assert.deepEqual(await loadBackgrounds(server(files), page), got);
  assert.deepEqual(await loadBackgrounds(server(files, '<h1>Welcome</h1>'), page), got);
  assert.deepEqual(await loadBackgrounds(server({}), page), []);
});

test('the auto-cycle: as it always was, and a new file only takes its own share', () => {
  const draws = Array.from({ length: 20000 }, (_, i) => (i * 0.6180339887) % 1), all = files => draws.map(dealFrom(files)).map(i => files[i]);
  const before = all(KNOWN), one = all([...KNOWN, 'New.glsl']), two = all(inOrder([...KNOWN, 'New.glsl', 'Alpha.glsl']));
  assert.deepEqual(before, draws.map(r => KNOWN[Math.floor(r * 15)]));
  assert.ok(one.every((f, i) => f === before[i] || f === 'New.glsl')); assert.ok(two.every((f, i) => f === one[i] || f === 'Alpha.glsl'));
  for (const f of [...KNOWN, 'New.glsl', 'Alpha.glsl']) { const share = two.filter(x => x === f).length / draws.length * 17; assert.ok(share > .85 && share < 1.15, `${f} ${share}`); }
  assert.deepEqual([dealFrom([])(.5), dealFrom(['My.glsl'])(.5)], [0, 0]);
});
