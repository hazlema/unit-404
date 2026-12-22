import test from 'node:test';
import assert from 'node:assert/strict';
import { partOf, sameAs } from '../src/profiles.js';
import { putProfile, dropProfile, validProfiles } from '../src/cast.js';

const S = { // the settings of the page, with more in them than a profile keeps
  voice: 'kokoro:af_heart', neural: { pitch: -1, tempo: 1.1, range: 1.2, robot: 5 }, pitch: 60, speed: 92, throat: 190, mouth: 190,
  glitch: 45, stepped: true, zoom: true, pattern: 'auto', palette: '3', glsl: 'x', avatar: 'anna.svg', saved: 'Anchor', profile: 'a1', svgOf: '',
};
const anna = { id: 'a1', name: 'Anna', face: '', ...partOf(S) };

test('a profile keeps the host and the voice, nothing else', () => {
  assert.deepEqual(partOf(S, '<svg/>'), { avatar: 'anna.svg', voice: 'kokoro:af_heart', neural: { pitch: -1, tempo: 1.1, range: 1.2, robot: 5 } });
  assert.deepEqual(partOf({ ...S, voice: 'Rusty' }), { avatar: 'anna.svg', voice: 'Rusty', pitch: 60, speed: 92, throat: 190, mouth: 190 });
});

test('a drawing of your own travels in the profile', () => {
  assert.equal(partOf({ ...S, avatar: '__custom' }, '<svg/>').svg, '<svg/>');
  assert.ok(!('svg' in partOf(S, '<svg/>')), 'not when a host from the list is used');
});

test('a profile does not follow the sliders afterwards', () => {
  const live = { ...S, neural: { ...S.neural } }, p = partOf(live);
  live.neural.pitch = 8;
  assert.equal(p.neural.pitch, -1);
});

test('overrides: any change to host, drawing or voice counts, and nothing else does', () => {
  assert.ok(sameAs(anna, partOf(S)));
  assert.ok(sameAs(anna, partOf({ ...S, glitch: 99, pattern: '4', stepped: false, throat: 60 })), 'throat is a SAM slider, and she is not a SAM voice');
  assert.ok(!sameAs(anna, partOf({ ...S, neural: { ...S.neural, pitch: 0 } })));
  assert.ok(!sameAs(anna, partOf({ ...S, voice: 'kokoro:af_bella' })));
  assert.ok(!sameAs(anna, partOf({ ...S, avatar: 'rex.svg' })));
  const own = { ...anna, avatar: '__custom', svg: '<svg/>' };
  assert.ok(sameAs(own, partOf({ ...S, avatar: '__custom' }, '<svg/>')));
  assert.ok(!sameAs(own, partOf({ ...S, avatar: '__custom' }, '<svg id="b"/>')));
});

test('saving keeps the place in the row, a new one goes last', () => {
  const rex = { ...anna, id: 'b2', name: 'Rex' }, list = putProfile(putProfile([], anna), rex);
  assert.deepEqual(putProfile(list, { ...anna, name: 'Anna B' }).map(p => p.name), ['Anna B', 'Rex']);
  assert.deepEqual(dropProfile(list, 'a1').map(p => p.name), ['Rex']);
  assert.deepEqual(list.map(p => p.name), ['Anna', 'Rex'], 'the list itself is not touched');
});

test('stored profiles come back oldest first, and damaged ones are left out', () => {
  const bad = [null, 7, {}, { id: 'x', name: 'No voice', avatar: 'a.svg' }, { ...anna, id: 'y', name: ' ' }, { ...anna, id: 'z', avatar: '__custom' }];
  assert.deepEqual(validProfiles([{ ...anna, id: 'b2', name: 'Rex' }, ...bad, anna]).map(p => p.name), ['Anna', 'Rex']);
});
