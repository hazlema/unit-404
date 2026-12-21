// Projects: shows made of clips. A clip is a recipe, not a recording: the line, its seed, and the settings it is
// performed with. Everything here is plain data and knows nothing about the page; timeline.js shows it.
//
//   project { id, name, clips: [clip] }    clips: null while the file is not read; names are unique, as they are file names
//   clip    { id, text, seed, look, dur, thumb }    dur: seconds, 0 = not known yet; thumb: a small picture (data URL)
//   look    the voice and its sliders, glitch, stepped, zoom, pattern, palette, avatar; svg and glsl when they are custom
//           pattern: 'auto', 'custom' or the name of a file in backgrounds/

import { settingsOf } from './presets.js';
import { patternOf } from './backgrounds.js';

export const UNTITLED = 'Untitled show';
const FORMAT = 'unit404-project';
export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/** The settings a clip keeps. `svg`: the drawing behind the "Your SVG" entry of the avatar menu. */
export function lookOf(S, svg) {
  const { glitch, stepped, zoom, pattern, palette, avatar } = S;
  return {
    ...settingsOf(S), glitch, stepped, zoom, pattern: String(pattern), palette: String(palette), avatar,
    ...(avatar === '__custom' && svg ? { svg } : {}), ...(pattern === 'custom' ? { glsl: S.glsl } : {}),
  };
}
export const newClip = (text, seed, look, { dur = 0, thumb = '' } = {}) => ({ id: newId(), text, seed, look, dur, thumb });

const sorted = x => (x && typeof x === 'object' ? Object.keys(x).sort().map(k => [k, sorted(x[k])]) : x);
/** A clip's recipe as text: equal recipes make equal takes when the seed is equal too. */
export const recipe = c => JSON.stringify([c.text.trim(), sorted(c.look)]);
export const same = (a, b) => recipe(a) === recipe(b);
/** A clip whose line is still to be written. It has its place and its settings, but it is not part of the show yet. */
export const isEmpty = c => !c.text.trim();

/* ---------------- lists of clips: each returns a new list, or the same one when nothing changes ---------------- */

export const insert = (clips, clip, at = clips.length) => [...clips.slice(0, at), clip, ...clips.slice(at)];
export const drop = (clips, id) => clips.filter(c => c.id !== id);
export const patch = (clips, id, change) => clips.map(c => (c.id === id ? { ...c, ...change } : c));
/** `gap`: where to, as the number of clips in front of it now. */
export function move(clips, id, gap) {
  const from = clips.findIndex(c => c.id === id);
  if (from < 0 || gap < 0 || gap > clips.length || gap === from || gap === from + 1) return clips;
  return insert(drop(clips, id), clips[from], gap > from ? gap - 1 : gap);
}

/** An empty clip and where it goes: the gap that was chosen, or else after the selected clip, or else the end. It looks
 *  like the clip in front of it, or else the one after it; `look` is for when there are no clips at all. */
export function emptyClip(clips, { gap = null, selected = null, seed, look }) {
  const at = gap ?? (clips.findIndex(c => c.id === selected) + 1 || clips.length), near = clips[at - 1] || clips[at];
  return { at, clip: newClip('', seed, structuredClone(near ? near.look : look)) };
}

/* ---------------- names ---------------- */

/** A name that can be a file name on every system. `other`: what it is when nothing is left of it. */
export function cleanName(name, other = UNTITLED) {
  const legal = String(name).replace(/[\p{Cc}\s]+/gu, ' ').replace(/ *[:|] +/g, ' - ').replace(/[/\\:|]/g, '-').replace(/[*?"<>]|\p{Cs}/gu, '').normalize('NFC');
  return [...legal.replace(/^[ .]+/, '')].slice(0, 60).join('').replace(/[ .]+$/, '') || other;
}
const fold = name => name.normalize('NFC').toLowerCase();
/** The name, or the first of "name 2", "name 3"... that is not taken. Capitals make no difference: to some systems they are the same file. */
export function freeName(name, taken) {
  const used = new Set(taken.map(fold));
  let free = name;
  for (let n = 2; used.has(fold(free)); n++) free = `${[...name].slice(0, 59 - `${n}`.length).join('').trimEnd()} ${n}`;
  return free;
}
const order = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
export const byName = (a, b) => order.compare(a.name, b.name) || (a.name < b.name ? -1 : +(a.name > b.name));

/* ---------------- all projects, with undo ---------------- */

/** Projects with `clips: null` are on the list only: they cannot be opened, changed or saved before read() has their clips. */
export class Shelf {
  /** @param save called after every change with the projects that changed and the ids of those that are gone */
  constructor(projects, open, save = () => {}) {
    this.save = save;
    this.past = [];    // steps to undo: { id, back, openId }; back: what that project gets back, null when the step made it
    this.blank = null; // stands in while there is no project; not saved until something is done with it
    this.put(projects, open);
  }
  get project() { return this.projects.find(p => p.id === this.openId); }
  get clips() { return this.project.clips; }
  get canUndo() { return this.past.length > 0; }
  /** The step that undo() takes back. The project it leads to (openId) must be read by then. */
  get step() { return this.past.at(-1); }
  get isBlank() { return this.project === this.blank; }

  put(projects, openId) {
    const open = projects.find(p => p.id === openId && p.clips) || projects.find(p => p.clips && p !== this.blank)
      || (this.blank = { id: newId(), name: freeName(UNTITLED, projects.map(p => p.name)), clips: [] });
    this.projects = projects.filter(p => p !== this.blank || p === open);
    if (!this.projects.includes(open)) this.projects.push(open);
    this.openId = open.id;
  }
  /** From one state to the next; `step`: how to undo it, if that can be done. */
  go(projects, openId, step) {
    const before = this.projects;
    if (step) { this.past.push({ ...step, openId: this.openId }); if (this.past.length > 100) this.past.shift(); }
    this.put(projects, openId);
    this.save(this.projects.filter(p => p.clips && p !== this.blank && !before.includes(p)), before.filter(p => !this.projects.some(q => q.id === p.id)).map(p => p.id));
  }
  change(change, step = true) {
    const p = this.project, back = Object.fromEntries(Object.keys(change).map(k => [k, p[k]]));
    this.go(this.projects.map(x => (x === p ? { ...p, ...change } : x)), p.id, step && { id: p.id, back });
  }
  /** A name no other project has; `id`: whose name it will be. */
  free(name, id) { return freeName(name, this.projects.filter(p => p !== this.blank && p.id !== id).map(p => p.name)); }

  edit(clips) { if (clips !== this.clips) this.change({ clips }); }
  rename(name) {
    const old = this.project.name;
    if (name.trim() === old) return; // also when that is a name we would not give, but a file has it
    name = this.free(cleanName(name, old), this.openId);
    if (name !== old) this.change({ name });
  }
  create(name = UNTITLED, clips = []) {
    const p = { id: newId(), name: this.free(cleanName(name)), clips };
    this.go([...this.projects, p], p.id, { id: p.id, back: null });
  }
  /** Take the open project away and open `next`. */
  remove(next) {
    if (!this.isBlank) this.go(this.projects.filter(p => p.id !== this.openId), next, { id: this.openId, back: this.project });
  }
  /** Nothing open: an empty show stands in, as when there is no project at all. */
  close() {
    if (this.isBlank) return;
    this.blank = { id: newId(), name: this.free(UNTITLED), clips: [] };
    this.put([...this.projects, this.blank], this.blank.id);
  }
  open(id) { this.put(this.projects, this.projects.some(p => p.id === id && p.clips) ? id : this.openId); }
  /** Only what the step changed goes back: the rest of that project, and all others, may have moved on. */
  undo() {
    const { id, back, openId } = this.step || {}, now = this.projects.find(p => p.id === id);
    if (!id || (now && !now.clips)) return;
    this.past.pop();
    const p = back && { ...now, ...back, ...(back.name ? { name: this.free(back.name, id) } : {}) };
    this.go(!p ? this.projects.filter(x => x !== now) : now ? this.projects.map(x => (x === now ? p : x)) : [...this.projects, p], openId);
  }

  /* what others did to the files: nothing here is saved, and nothing can be undone past it */
  /** The clips of a project, as they are in its file now. */
  read(id, clips) {
    this.past = this.past.filter(s => s.id !== id);
    this.projects = this.projects.map(p => (p.id === id ? { ...p, clips: keepIds(clips, p.clips || []) } : p));
  }
  /** `files` [{ id, name, stale }] are there now, stale: with other clips in them; the ids in `gone` are not there any more.
   *  Of the open project only the name is taken over: timeline.js sees to the rest. */
  update(files, gone) {
    const there = new Map(files.map(f => [f.id, f])), out = new Set([...gone, ...files.filter(f => f.stale).map(f => f.id)]);
    out.delete(this.openId);
    this.past = this.past.filter(s => !(out.has(s.id) && this.projects.some(p => p.id === s.id)));
    const known = this.projects.filter(p => there.has(p.id) || !out.has(p.id)).map(p => {
      const { name } = there.get(p.id) || p;
      return out.has(p.id) ? { ...p, name, clips: null } : name === p.name ? p : { ...p, name };
    });
    this.projects = [...known, ...files.filter(f => !known.some(p => p.id === f.id)).map(({ id, name }) => ({ id, name, clips: null }))];
  }
  /** A project had to be saved under another name than `from`. */
  called(id, from, name) { this.projects = this.projects.map(p => (p.id === id && p.name === from ? { ...p, name } : p)); }
  /** What was found out about a clip (its length, its picture). Not a step to undo. */
  refresh(id, found) {
    const c = this.clips.find(x => x.id === id);
    if (c && Object.keys(found).some(k => c[k] !== found[k])) this.change({ clips: patch(this.clips, id, found) }, false);
  }
}

/* ---------------- project files ---------------- */

export const writeProject = ({ name, clips }) => JSON.stringify({ format: FORMAT, version: 1, name, clips: clips.map(({ id, ...c }) => c) }, null, 1);

/** Clips read once more keep the ids they had: one that is in the script box stays there, with what was typed. */
function keepIds(clips, old) {
  const left = [...old], take = fits => c => { const i = c.id ? -1 : left.findIndex(o => fits(o, c)); return i < 0 ? c : { ...c, id: left.splice(i, 1)[0].id }; };
  const bare = clips.map(c => ({ ...c, id: '' }));
  return bare.map(take((o, c) => o.seed === c.seed && same(o, c))).map(take((o, c) => o.seed === c.seed)).map((c, i) => (c.id ? c : clips[i])); // a changed clip still has its seed
}

const LONGEST = 20000; // characters in a line: far more than the script box takes
const within = (v, low, high, other) => (Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : other);
const choice = v => (/^(auto|\d{1,3})$/.test(v) ? String(v) : 'auto');
function readClip(c) {
  if (!c || typeof c.text !== 'string' || c.text.length > LONGEST || !c.look || typeof c.look !== 'object') return null;
  const l = c.look, svg = typeof l.svg === 'string' ? l.svg : '';
  const avatar = l.avatar === '__custom' && svg ? l.avatar : /^[\w-][\w .()-]*\.svg$/i.test(l.avatar) ? l.avatar : 'unit-404.svg'; // a file in avatars/, nowhere else
  const look = lookOf({
    ...l, voice: typeof l.voice === 'string' ? l.voice : 'Custom', glitch: within(l.glitch, 0, 100, 45), stepped: l.stepped !== false, zoom: l.zoom !== false,
    pattern: patternOf(l.pattern), palette: choice(l.palette), avatar, glsl: typeof l.glsl === 'string' ? l.glsl : '',
  }, svg);
  const thumb = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(c.thumb) ? c.thumb : '';
  return newClip(c.text, within(c.seed, 0, 1e9, 0), look, { dur: within(c.dur, 0, 3600, 0), thumb });
}
/** The text of a project file -> { name, clips }. It may come from anyone, so nothing in it is taken as it is. */
export function readProject(text) {
  let p = null;
  try { p = JSON.parse(text); } catch (e) { /* handled below */ }
  if (p?.format !== FORMAT || !Array.isArray(p.clips)) throw new Error('That is not a Unit 404 project.');
  if (p.version !== 1) throw new Error('That project was made with a newer version of this app.');
  // All of it or nothing: a clip left out here would be gone from the file with the next change.
  const clips = p.clips.map((c, i) => { const clip = readClip(c); if (!clip) throw new Error(`Clip ${i + 1} in that file cannot be read.`); return clip; });
  return { name: typeof p.name === 'string' && p.name.trim().slice(0, 60) || UNTITLED, clips };
}

/** A project as this app stored it, some time ago -> as it is now: a background was a number once, and is a file name. */
export const upgradeProject = p => ({ ...p, clips: p.clips.map(c => ({ ...c, look: { ...c.look, pattern: patternOf(c.look.pattern) } })) });

/* ---------------- storage in the browser (shows.js has the files) ---------------- */

/** Things with an id, kept in this browser: in IndexedDB, as a few custom SVGs would fill localStorage. */
export async function database(name = 'u404', things = 'projects') {
  const done = r => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  const open = indexedDB.open(name, 1);
  open.onupgradeneeded = () => open.result.createObjectStore(things, { keyPath: 'id' });
  const db = await done(open);
  return {
    all: () => done(db.transaction(things).objectStore(things).getAll()),
    save: (changed, gone) => new Promise((resolve, reject) => {
      const t = db.transaction(things, 'readwrite'), store = t.objectStore(things);
      for (const x of changed) store.put(x);
      for (const id of gone) store.delete(id);
      t.oncomplete = resolve; t.onerror = t.onabort = () => reject(t.error);
    }),
  };
}
