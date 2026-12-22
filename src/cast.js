// Where the profiles are kept: one file, projects/profiles.json, through the app's own server (tools/serve.py), so that an
// agent that writes a show knows the characters too. Without that server, in this browser (IndexedDB), as it was before.
//
//   list                the profiles, oldest first
//   keep(changed, gone) puts and deletes some. Resolves to false when that was not stored; `list` has it all the same

import { database } from './project.js';

const FORMAT = 'unit404-profiles';
export const putProfile = (list, p) => (list.some(x => x.id === p.id) ? list.map(x => (x.id === p.id ? p : x)) : [...list, p]);
export const dropProfile = (list, id) => list.filter(p => p.id !== id);
/** What was stored -> the profiles that can be used, oldest first: ids start with the time. */
export const validProfiles = list => list.filter(p => ['id', 'name', 'avatar', 'voice'].every(k => typeof p?.[k] === 'string' && p[k].trim()) && (p.avatar !== '__custom' || typeof p.svg === 'string'))
  .sort((a, b) => (a.id < b.id ? -1 : 1));
const apply = (list, changed, gone) => gone.reduce(dropProfile, changed.reduce(putProfile, list));

/** The file. read() gives null when there is no server for it; change(f) writes f(what is in it now) and gives that. */
export function castFile(ask = (...a) => fetch(...a), url = 'api/profiles') {
  async function get() {
    const r = await ask(url, { cache: 'no-store' });
    if (!r.ok) return null;
    const data = await r.json();
    return data?.format === FORMAT && Array.isArray(data.profiles) ? { all: data.profiles, state: r.headers.get('ETag') } : null;
  }
  return {
    read: async () => { try { return validProfiles((await get()).all); } catch (e) { return null; } },
    async change(f) {
      for (let tries = 0; tries < 5; tries++) { // somebody else may write it in between: another window of this page
        const now = await get();
        if (!now) throw new Error('The profiles in projects/ cannot be read.');
        const profiles = f(now.all);
        const r = await ask(url, { method: 'PUT', headers: now.state ? { 'If-Match': now.state } : { 'If-None-Match': '*' }, body: JSON.stringify({ format: FORMAT, version: 1, profiles }, null, 1) });
        if (r.ok) return validProfiles(profiles);
        if (r.status !== 412) throw new Error((await r.json()).error);
      }
      throw new Error('The profiles in projects/ keep changing.');
    },
  };
}

/** `file` and `db` (from database()) are there for the tests. */
export async function openCast(file = castFile(), open = () => database('u404-profiles', 'profiles')) {
  let db = null, records = [];
  try { db = await open(); records = validProfiles(await db.all()); } catch (e) { console.warn('no profiles in this browser:', e); }
  let list = await file.read();
  const inBrowser = !list, bare = ({ filed, ...p }) => p;
  if (inBrowser) list = records.map(bare);
  else { // those from before there was a file go into it, once: they stay in the browser, with a mark
    const fresh = records.filter(p => !p.filed);
    if (fresh.length) {
      const more = now => apply(now, fresh.filter(p => !now.some(q => q.id === p.id)).map(bare), []);
      try { list = await file.change(more); await db.save(fresh.map(p => ({ ...p, filed: true })), []); } catch (e) { console.error('profiles were not brought over:', e); list = validProfiles(more(list)); }
    }
  }
  return {
    get list() { return list; },
    async keep(changed, gone = []) {
      list = apply(list, changed, gone);
      try {
        if (inBrowser) await db.save(changed, gone); else list = await file.change(now => apply(now, changed, gone));
        return true;
      } catch (e) { console.error(e); return false; }
    },
  };
}
