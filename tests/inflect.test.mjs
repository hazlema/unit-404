import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TAGS, PAUSES, ZOOMS, ALIASES, readTags, untag, shape, markText } from '../src/inflect.js';
import { parseScript, phoneWords, assemble } from '../src/neural.js';
import { tokenize } from '../src/speech.js';
import { buildPerformance } from '../src/performance.js';

/** 'word:tag+tag …' for every word of the script. */
const tagged = text => parseScript(text).flatMap(u => u.chunks).map(c => c.w + (c.tags.length ? ':' + c.tags.map(t => t.name).join('+') : '')).join(' ');
const says = text => parseScript(text).map(u => u.chunks.map(c => c.say).join(' '));

test('a tag works on the next word, with or without a space', () => {
  assert.equal(tagged('<rise>Really? You did.'), 'Really:rise You did');
  assert.equal(tagged('You <slow> really did.'), 'You really:slow did');
  assert.equal(tagged('"<high>Really," he said.'), 'Really:high he said');
});

test('a closed tag works on everything inside it, across sentences', () => {
  assert.equal(tagged('I <whisper>know where</whisper> you live.'), 'I know:whisper where:whisper you live');
  assert.equal(tagged('<soft>Good night. Sleep</soft> well.'), 'Good:soft night:soft Sleep:soft well');
  assert.equal(tagged('<soft> Good night </soft> now.'), 'Good:soft night:soft now');
  const ids = parseScript('<rise>a b</rise> <rise>c').flatMap(u => u.chunks).map(c => c.tags[0].id);
  assert.ok(ids[0] === ids[1] && ids[1] !== ids[2]);   // the contour runs across a and b, and starts over at c
});

test('an open tag before a closed one is still just for its word', () => {
  assert.equal(tagged('<rise>What is <rise>going on</rise> here?'), 'What:rise is going:rise on:rise here');
});

test('tags nest, and mix with stars and tildes', () => {
  assert.equal(tagged('<slow>very <loud>big</loud> news</slow> today'), 'very:slow big:slow+loud news:slow today');
  const [u] = parseScript('<loud>*Ho ho* ~<stretch>ho!');
  assert.deepEqual(u.chunks.map(c => [c.w, c.emph, c.force, c.tags.map(t => t.name)]), [['Ho', true, false, ['loud']], ['ho', true, false, []], ['ho', false, true, ['stretch']]]);
});

test('tags are never spoken: other spellings, case, typos and tags of other systems', () => {
  for (const t of ['<WHISPER>hi', '< whisper >hi', '<whispers>hi', '<whispering>hi', '</rise>hi', '<laugh>hi', '<sigh/> hi', 'hi<rise>']) assert.deepEqual(says(t), ['hi.'], t);
  assert.deepEqual(readTags('<laugh>ha <Short_Pause> ha <laugh> <whsiper>ha</whsiper>').unknown, ['laugh', 'whsiper']);
  assert.equal(untag('<rise>Really?</rise> <pause> Yes <3'), 'Really? Yes <3');
});

test('what only looks like a tag stays text', () => {
  for (const t of ['2 < 3 and 5 > 4', 'I <3 you', 'a <b', '<>', '<rise']) { const r = readTags(t); assert.equal(r.text, t); assert.deepEqual(r.unknown, []); }
});

test('characters the tags use inside cannot be smuggled in', () => {
  assert.deepEqual(says('\uE000hi \uE005there'), ['hi there.']);
  assert.doesNotThrow(() => parseScript('<rise>x '.repeat(7000)));
});

test('pauses: a gap of that length before the next word, and a breath mark before it', () => {
  const [u] = parseScript('Wait <short pause> what?');
  const short = { p: 'gap', sec: PAUSES['short pause'].sec }, long = { p: 'gap', sec: PAUSES['long pause'].sec };
  assert.deepEqual(u.chunks.map(c => [c.say, c.before]), [['Wait,', []], ['what?', [short]]]);
  const two = parseScript('Ho. <long pause> Ho.');
  assert.deepEqual(two.map(s => s.chunks[0].before), [[], [long]]);
  assert.deepEqual(parseScript('Wait, <pause><pause> what')[0].chunks[1].before, [short, short]);
  assert.deepEqual(parseScript('Bye. <long pause>')[0].after, [long]);
  assert.deepEqual(parseScript('<pause>'), []);
});

test('SAM takes the pauses and drops the rest', () => {
  assert.deepEqual(tokenize('*<rise>Really*? <long pause> ~<whisper>yes</whisper>.'), [...tokenize('*Really*?'), { p: 'gap', sec: PAUSES['long pause'].sec }, ...tokenize('~yes.')]);
});

const names = ['<bos>', '<eos>', '<sp>', ',', 's', 't', 'oʊ', 'iː', 'ə', 'n'], id = s => names.indexOf(s);
// "so," "tea" "sten" = s oʊ , t iː s t ə n
const piece = { ids: ['<bos>', 's', 'oʊ', ',', 't', 'iː', '<sp>', 's', 't', 'ə', 'n', '<eos>'].map(id), stress: [0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0], ends: [1, 2, 3] };
const words = phoneWords(piece, names);
const mark = (name, n = 1) => ({ name, id: n });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-5, `${a} is not ${b}`);

test('untagged words ask for nothing', () => assert.equal(shape(piece, words, [[], [], []], names), null));

test('only the tagged word changes', () => {
  for (const name in TAGS) {
    const s = shape(piece, words, [[], [mark(name)], []], names), neutral = { bend: 0, melody: 1, stretch: 1, gain: 0, bright: 0, breath: 0 };
    let changed = 0;
    for (const k in neutral) s[k].forEach((v, i) => {
      const token = k === 'bend' ? Math.floor(i / 3) : i;
      assert.ok(Number.isFinite(v));
      if (v !== neutral[k]) { changed++; assert.ok(token === 4 || token === 5, `${name} changes ${k} of token ${token}`); }
    });
    assert.ok(changed, `${name} does something`);
  }
});

test('a rise starts low, ends high and has no steps, over a word or over a phrase', () => {
  for (const marks of [[[mark('rise')], [], []], [[mark('rise')], [mark('rise')], [mark('rise')]]]) {
    const { bend } = shape(piece, words, marks, names), last = marks[2].length ? 10 : 2, b = Array.from(bend.slice(3, 3 * (last + 1)));
    const semis = Math.LN2 / 12;
    near(b[0], TAGS.rise.bend[0] * semis); near(b.at(-1), TAGS.rise.bend.at(-1) * semis);
    for (let i = 1; i < b.length; i++) assert.ok(b[i] >= b[i - 1] - 1e-6);
    for (let t = 1; t < last; t++) near(b[3 * t - 1], b[3 * t]);
  }
});

test('a bounce starts over at every word', () => {
  const all = [mark('bounce')], { bend } = shape(piece, words, [all, all, all], names);
  for (const t of [1, 4, 7]) near(bend[3 * t], TAGS.bounce.bend[0] * Math.LN2 / 12);
});

test('stretch holds the stressed vowel, and any vowel where none is stressed', () => {
  const { stretch } = shape(piece, words, [[mark('stretch')], [], [mark('stretch', 2)]], names);
  assert.deepEqual(Array.from(stretch).flatMap((v, i) => (v > 1 ? [i] : [])), [2, 9]);
});

test('tags add up', () => {
  const s = shape(piece, words, [[], [mark('high'), mark('slow', 2), mark('whisper', 3)], []], names);
  near(s.bend[12], TAGS.high.bend[0] * Math.LN2 / 12);
  near(s.stretch[4], TAGS.slow.stretch * (TAGS.whisper.stretch || 1));
  assert.equal(s.breath[4], 1);
});

test('words run together share their tags', () => {
  const merged = { ...piece, ends: [1, 1, 3] }, s = shape(merged, phoneWords(merged, names), [[], [mark('whisper')], []], names);
  assert.deepEqual(Array.from(s.breath).flatMap((v, i) => (v ? [i] : [])), [1, 2]);
});

test('a pause before the first word of a sentence comes before its lead-in: the sound may start in there', () => {
  const config = { sample_rate: 1000, hop: 10, vocab: Object.fromEntries(names.map((n, i) => [n, i])) };
  const audio = new Float32Array(1000).fill(.1), p = u => ({ ...piece, u, first: 0, durations: Array(12).fill(1), audio, lifted: null });
  const order = text => assemble(parseScript(text), [p(0), p(1)], config, 0).toks.map(t => t.w || t.p);
  assert.deepEqual(order('So, tea sten. <pause> So, tea sten.').slice(7), ['gap', 'rest', 'So', 'short', 'tea', 'rest', 'sten', 'end']);
  assert.deepEqual(order('So, tea sten. <read><pause> <zoom:2> So, tea sten.').slice(7, 12), ['read', 'gap', 'rest', 'zoom', 'So']);
  assert.deepEqual(order('So, tea sten. <zoom:2> So, tea sten.').slice(7, 10), ['rest', 'zoom', 'So']);
});

test('a pause inside a sentence goes where it is quietest: words ring out before it and may start early after it', () => {
  const config = { sample_rate: 1000, hop: 10, vocab: Object.fromEntries(names.map((n, i) => [n, i])) };
  const audio = new Float32Array(600).fill(.5), p = { ...piece, u: 0, first: 0, durations: piece.ids.map(() => 5), audio, lifted: null };
  audio.fill(0, 170, 180); // the comma lasts from 150 to 200: "So" rings out, silence, and the t of "tea" is early
  const cut = assemble(parseScript('So <pause> tea sten.'), [p], config, 0).toks.slice(1, 6);
  assert.deepEqual(cut.map(t => [t.w || t.p, t.buf?.length]), [['So', 100], ['short', 25], ['gap', undefined], ['rest', 25], ['tea', 100]]);
  audio.fill(.5); audio.fill(0, 150, 160); // quiet right away
  assert.deepEqual(assemble(parseScript('So <pause> tea sten.'), [p], config, 0).toks.slice(2, 5).map(t => [t.p, t.buf?.length]), [['short', 5], ['gap', undefined], ['rest', 45]]);
  const plain = assemble(parseScript('So, tea sten.'), [p], config, 0).toks.slice(1, 4);
  assert.deepEqual(plain.map(t => [t.w || t.p, t.buf.length]), [['So', 100], ['short', 50], ['tea', 100]]); // no tag, no cut
});

test('a pause puts silence between the words and leaves the speech alone', () => {
  const rate = 1000, config = { sample_rate: rate, hop: 10, vocab: Object.fromEntries(names.map((n, i) => [n, i])) };
  const p = { ...piece, u: 0, first: 0, durations: piece.ids.map(() => 5), audio: Float32Array.from({ length: 600 }, (_, i) => Math.sin(i)), lifted: null };
  const script = parseScript('So, <long pause> tea sten. <pause>'), { toks } = assemble(script, [p], config, 0);
  assert.deepEqual(toks.map(t => t.p || t.w), ['rest', 'So', 'short', 'gap', 'rest', 'tea', 'rest', 'sten', 'end', 'gap']);
  assert.deepEqual(toks.flatMap(t => Array.from(t.buf || [])), Array.from(p.audio));
  const S = { voice: 'neural:REX', glitch: 0 }, plain = toks.filter(t => t.p !== 'gap');
  const longer = buildPerformance('x', 1, S, undefined, { sampleRate: rate, toks }).dur - buildPerformance('x', 1, S, undefined, { sampleRate: rate, toks: plain }).dur;
  near(longer, PAUSES['long pause'].sec + PAUSES['short pause'].sec);
});

/** Words, pauses and zooms of a script, in order. */
const order = text => parseScript(text).flatMap(s => [...s.chunks.flatMap(c => [...c.before, c.w]), ...s.after]).map(x => x.to ?? x.p ?? x);

test('a zoom stands where it is written, and changes nothing about the voice', () => {
  const [z2, z5] = [ZOOMS[2], ZOOMS[5]];
  for (const t of ['one <zoom:5>two three', 'one <zoom:5> two three', 'one<zoom:5> two three', 'one <ZOOM: 5>two three', 'one <zoom 5>two three']) assert.deepEqual(order(t), ['one', z5, 'two', 'three'], t);
  assert.deepEqual(says('one <zoom:5>two three <zoom:1>'), ['one two three.']);               // no comma, as a pause would bring
  assert.deepEqual(order('"<zoom:2>One," two <zoom:5>.'), [z2, 'One', 'two', z5]);
  assert.deepEqual(order('It is <zoom:5> <long pause> nobody'), ['It', 'is', z5, 'gap', 'nobody']);
  assert.deepEqual(order('It is <long pause> <zoom:5> nobody'), ['It', 'is', 'gap', z5, 'nobody']);
  assert.deepEqual(order('It is <zoom:5> ... nobody'), ['It', 'is', z5, 'long', 'nobody']);
  assert.deepEqual(order('Off? ... <zoom:5> No.'), ['Off', 'long', z5, 'No']);
  assert.equal(tagged('<zoom:2><whisper>a <zoom:5>b</whisper> c'), 'a:whisper b:whisper c');
});

test('a closed zoom goes back to the one before it', () => {
  const [z1, z2, z4] = [ZOOMS[1], ZOOMS[2], ZOOMS[4]];
  assert.deepEqual(order('a <zoom:4>b</zoom> c'), ['a', z4, 'b', z1, 'c']);
  assert.deepEqual(order('<zoom:2>a <zoom:4>b</zoom:4> c</zoom> d'), [z2, 'a', z4, 'b', z2, 'c', z1, 'd']);
  assert.deepEqual(order('a</zoom> b'), ['a', 'b']);
});

test('there are five zooms, from all the way out to close, and no others', () => {
  const steps = Object.values(ZOOMS);
  assert.deepEqual(Object.keys(ZOOMS), ['1', '2', '3', '4', '5']);
  assert.equal(steps[0], 1);
  steps.forEach((z, i) => assert.ok(!i || z > steps[i - 1] * 1.1));
  assert.deepEqual(readTags('<zoom:0>a <zoom:6>b <zoom>c <zoom:99>d').unknown, ['zoom:0', 'zoom:6', 'zoom', 'zoom:99']);
  assert.equal(untag('<zoom:3>a</zoom> b'), 'a b');
});

test('SAM zooms too, and says the line as he does without', () => {
  assert.deepEqual(tokenize('Hi <zoom:5>there</zoom>.'), [{ w: 'Hi', force: false, emph: false }, { p: 'zoom', to: ZOOMS[5] }, { w: 'there', force: false, emph: false }, { p: 'zoom', to: 1 }, { p: 'end', q: false, x: false }]);
});

test('the README lists every tag and every other spelling', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  for (const name of [...Object.keys(TAGS), ...Object.keys(PAUSES), ...Object.keys(ALIASES), 'zoom:1', 'zoom:5', '/zoom', 'read', '/read']) assert.ok(readme.includes(`<${name}>`), `<${name}> is not in the README`);
});

/** Press a Mark button with [from, to) selected: the script afterwards, with the new selection in [brackets]. */
function press(value, from, to, mark) {
  const m = markText(value, from, to, mark), out = value.slice(0, m.from) + m.text + value.slice(m.to);
  if (!m.pick) return out;
  const a = m.from + m.pick[0], b = m.from + m.pick[1];
  return `${out.slice(0, a)}[${out.slice(a, b)}]${out.slice(b)}`;
}
const again = (shown, mark) => { const a = shown.indexOf('['), plain = shown.replace(/[[\]]/g, ''); return press(plain, a, shown.indexOf(']') - 1, mark); };

test('a Mark button works on the word the cursor is in, and a second click takes it back', () => {
  const line = 'The weather is cloudy today';
  assert.equal(press(line, 17, 17, 'emphasis'), 'The weather is *[cloudy]* today');
  assert.equal(again('The weather is *[cloudy]* today', 'emphasis'), 'The weather is [cloudy] today');
  assert.equal(press(line, 17, 17, 'stutter'), 'The weather is [~cloudy] today');
  assert.equal(again('The weather is [~cloudy] today', 'stutter'), 'The weather is [cloudy] today');
  assert.equal(press('The weather is ~cloudy today', 18, 18, 'stutter'), 'The weather is [cloudy] today');
  assert.equal(press('The weather is *cloudy* today', 18, 18, 'emphasis'), 'The weather is [cloudy] today');
});

test('a Mark button covers the selected words: one pair of stars, a tilde on each word', () => {
  const line = 'The weather is cloudy today';
  assert.equal(press(line, 4, 14, 'emphasis'), 'The *[weather is]* cloudy today');
  assert.equal(press(line, 4, 14, 'stutter'), 'The [~weather ~is] cloudy today');
  assert.equal(again('The [~weather ~is] cloudy today', 'stutter'), 'The [weather is] cloudy today');
  assert.equal(press('The ~weather is cloudy', 4, 15, 'stutter'), 'The [~weather ~is] cloudy', 'no second tilde');
  assert.equal(press('The *cloudy* day', 5, 11, 'stutter'), 'The *[~cloudy]* day');
  assert.deepEqual(tokenize('The *~cloudy* day').map(t => [t.w, !!t.force, !!t.emph]), [['The', false, false], ['cloudy', true, true], ['day', false, false]]);
});

test('with no word under the cursor a Mark button puts in a stand-in, selected to be typed over', () => {
  assert.equal(press('', 0, 0, 'emphasis'), '*[word]*');
  assert.equal(press('Hello. ', 7, 7, 'stutter'), 'Hello. ~[word]');
});

test('the dots go after the selection, with a space on either side when one is missing', () => {
  assert.equal(press('Wait what', 4, 4, 'dots'), 'Wait ... what');
  assert.equal(press('Wait what', 0, 4, 'dots'), 'Wait ... what');
  assert.equal(press('Wait,what', 5, 5, 'dots'), 'Wait, ... what');
  assert.equal(press('Wait', 4, 4, 'dots'), 'Wait ...');
  assert.equal(press('Wait ', 5, 5, 'dots'), 'Wait ...');
  assert.equal(press('', 0, 0, 'dots'), '...');
});
