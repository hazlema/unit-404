// Projects: shows made of clips. A clip is a recipe, not a recording: the line, its seed, and the settings it is
// performed with. Everything here is plain data and knows nothing about the page; timeline.js shows it.
//
//   project { id, name, clips: [clip] }
//   clip    { id, text, seed, look, dur, thumb }    dur: seconds, 0 = not known yet; thumb: a small picture (data URL)
//   look    the voice and its sliders, glitch, stepped, zoom, pattern, palette, avatar; svg and glsl when they are custom

import { settingsOf } from './presets.js';

const UNTITLED = 'Untitled show';
const FORMAT = 'unit404-project';
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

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

/* ---------------- all projects, with undo ---------------- */

export class Shelf {
  /** @param save called after every change with the projects that changed and the ids of those that are gone */
  constructor(projects, open, save = () => {}) {
    this.save = save; this.past = [];
    this.projects = projects.length ? projects : [{ id: newId(), name: UNTITLED, clips: [] }];
    this.openId = this.projects.some(p => p.id === open) ? open : this.projects[0].id;
  }
  get project() { return this.projects.find(p => p.id === this.openId); }
  get clips() { return this.project.clips; }
  get canUndo() { return this.past.length > 0; }

  /** From one state to the next; `step`: can be undone. */
  go(projects, openId, step = true) {
    const before = this.projects;
    if (step) { this.past.push({ projects: before, openId: this.openId }); if (this.past.length > 100) this.past.shift(); }
    this.projects = projects; this.openId = openId;
    this.save(projects.filter(p => !before.includes(p)), before.filter(p => !projects.some(q => q.id === p.id)).map(p => p.id));
  }
  change(change, step) { this.go(this.projects.map(p => (p.id === this.openId ? { ...p, ...change } : p)), this.openId, step); }

  edit(clips) { if (clips !== this.clips) this.change({ clips }); }
  rename(name) { name = name.trim().slice(0, 60); if (name && name !== this.project.name) this.change({ name }); }
  create(name = UNTITLED, clips = []) { const p = { id: newId(), name, clips }; this.go([...this.projects, p], p.id); }
  remove() {
    const rest = this.projects.filter(p => p.id !== this.openId), next = rest.length ? rest : [{ id: newId(), name: UNTITLED, clips: [] }];
    this.go(next, next[0].id);
  }
  open(id) { if (this.projects.some(p => p.id === id)) this.openId = id; }
  undo() { const last = this.past.pop(); if (last) this.go(last.projects, last.openId, false); }
  /** What was found out about a clip (its length, its picture). Not a step to undo. */
  refresh(id, found) {
    const c = this.clips.find(x => x.id === id);
    if (c && Object.keys(found).some(k => c[k] !== found[k])) this.change({ clips: patch(this.clips, id, found) }, false);
  }
}

/* ---------------- project files ---------------- */

export const writeProject = ({ name, clips }) => JSON.stringify({ format: FORMAT, version: 1, name, clips: clips.map(({ id, ...c }) => c) }, null, 1);

const within = (v, low, high, other) => (Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : other);
const choice = v => (/^(auto|custom|\d{1,3})$/.test(v) ? String(v) : 'auto');
function readClip(c) {
  if (!c || typeof c.text !== 'string' || !c.look || typeof c.look !== 'object') return null;
  const l = c.look, svg = typeof l.svg === 'string' ? l.svg : '';
  const avatar = l.avatar === '__custom' && svg ? l.avatar : /^[\w-][\w .()-]*\.svg$/i.test(l.avatar) ? l.avatar : 'unit-404.svg'; // a file in avatars/, nowhere else
  const look = lookOf({
    ...l, voice: typeof l.voice === 'string' ? l.voice : 'Custom', glitch: within(l.glitch, 0, 100, 45), stepped: l.stepped !== false, zoom: l.zoom !== false,
    pattern: choice(l.pattern), palette: choice(l.palette), avatar, glsl: typeof l.glsl === 'string' ? l.glsl : '',
  }, svg);
  const thumb = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(c.thumb) ? c.thumb : '';
  return newClip(c.text.slice(0, 2000), within(c.seed, 0, 1e9, 0), look, { dur: within(c.dur, 0, 3600, 0), thumb });
}
/** The text of a project file -> { name, clips }. It may come from anyone, so nothing in it is taken as it is. */
export function readProject(text) {
  let p = null;
  try { p = JSON.parse(text); } catch (e) { /* handled below */ }
  if (p?.format !== FORMAT || !Array.isArray(p.clips)) throw new Error('That is not a Unit 404 project.');
  if (p.version !== 1) throw new Error('That project was made with a newer version of this app.');
  return { name: typeof p.name === 'string' && p.name.trim().slice(0, 60) || UNTITLED, clips: p.clips.map(readClip).filter(Boolean) };
}

/* ---------------- storage ---------------- */

/** The projects in this browser: IndexedDB, as a few custom SVGs would fill localStorage. */
export async function database() {
  const done = r => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  const open = indexedDB.open('u404', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('projects', { keyPath: 'id' });
  const db = await done(open);
  return {
    all: () => done(db.transaction('projects').objectStore('projects').getAll()),
    save: (changed, gone) => new Promise((resolve, reject) => {
      const t = db.transaction('projects', 'readwrite'), store = t.objectStore('projects');
      for (const p of changed) store.put(p);
      for (const id of gone) store.delete(id);
      t.oncomplete = resolve; t.onerror = t.onabort = () => reject(t.error);
    }),
  };
}
