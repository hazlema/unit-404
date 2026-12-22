// What tools/newsroom.py has to know of the app, taken from the app itself: node tools/facts.mjs writes tools/facts.json.
// Run it after a change to the tags, the zooms, SAM's voices, the engines or the palettes; a test says when you forgot.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { TAGS, PAUSES, ZOOMS, READ, ALIASES } from '../src/inflect.js';
import { VOICES } from '../src/speech.js';
import { ENGINES } from '../src/neural.js';
import { PALETTES } from '../src/backgrounds.js';

export const FILE = fileURLToPath(new URL('./facts.json', import.meta.url));
const does = list => Object.fromEntries(Object.entries(list).map(([name, t]) => [name, t.does]));
export const facts = () => `${JSON.stringify({
  tags: does(TAGS), pauses: PAUSES, zooms: ZOOMS, read: READ.does, aliases: ALIASES,
  sam: VOICES, engines: ENGINES.map(({ prefix, label, dir, defaults }) => ({ prefix, label, dir, defaults })), palettes: PALETTES.map(p => p.name),
}, null, 1)}\n`;
if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(FILE, facts());
