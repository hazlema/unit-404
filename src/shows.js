// Where the projects are kept: as files in the folder projects/, through the app's own server (tools/serve.py), or in this
// browser when that server is not there. timeline.js works with either, through the same few functions:
//
//   list()              { files: [{ id, name, stale }], gone: [ids] }: what is there now, as far as it is news. stale: somebody
//                       else wrote it since the page read it. Counts from accept(files) and forget(ids) on
//   moved()             is the list another one than when this was last asked? Costs next to nothing, so it can be asked often
//   read(id, have)      { clips, changed }, or null when the page has them already. Counts from took(id, changed) on
//   save(id, project)   writes it, in its turn; null deletes it. What comes of it goes to `news`
//   waiting             is something not written yet?
//   where               in words, for the project menu
//   saved(name)         when that file was last written, in ms; undefined when that is not known

import { UNTITLED, cleanName, database, freeName, newId, readProject, upgradeProject, writeProject } from './project.js';

const LIMIT = 64 * 1024 * 1024; // the server takes no more than that
const AWAY = 'The app\'s server does not answer. Start it again with sh start.sh.';
const problem = (text, more) => Object.assign(new Error(text), more);

/** The folder. `news(text, change)`: change is there when the list is not what it was, { id, from, name } when a project got another name. */
export function folderStore(news = () => {}, base = 'api/projects', ask = (...a) => fetch(...a)) {
  const at = new Map();                  // project id -> { name, changed }: its file, and the state of it that this page shows
  const queue = [];                      // { id, project, refused }: to be written, in this order
  let times = new Map(), now = null, troubled = false, line = Promise.resolve(), seen = null;
  const waits = id => queue.some(j => j.id === id);
  /** One request after the other, so a list never misses what is being written. */
  const inLine = job => { const p = line.then(job); line = p.catch(() => {}); return p; };

  async function call(method, name, { was, headers, body, fine = [] } = {}) {
    if (body && new Blob([body]).size > LIMIT) throw problem('It is more than 64 MB.', { status: 413 });
    const url = base + (name === undefined ? '' : `/${encodeURIComponent(name)}`) + (was === undefined ? '' : `?was=${encodeURIComponent(was)}`);
    let r = null, error = null;
    try { r = await ask(url, { method, headers, body, cache: 'no-store' }); if (!r.ok) ({ error } = await r.json()); } catch (e) { /* away */ }
    if (!r || (!r.ok && !error)) throw problem(AWAY, { away: true });
    if (!r.ok && !fine.includes(r.status)) throw problem(error, { status: r.status });
    return r;
  }
  const json = async r => { try { return await r.json(); } catch (e) { throw problem(AWAY, { away: true }); } }; // a server that answers everything with a page
  async function all() {
    const { folder, projects } = await json(await call('GET'));
    if (!Array.isArray(projects)) throw problem(AWAY, { away: true });
    store.where = `Files in ${folder}`;
    times = new Map(projects.map(f => [f.name, parseInt(f.changed, 10) / 1e6]));
    return projects;
  }
  const only = file => (file ? { 'If-Match': `"${file.changed}"` } : { 'If-None-Match': '*' });

  async function write({ id, project }) {
    let file = at.get(id);
    if (!project) {
      if (!file) return;
      const r = await call('DELETE', file.name, { headers: only(file), fine: [404, 412] });
      at.delete(id);
      if (r.status === 412) news(`${file.name} was changed by another program just now, so it was not deleted.`, {});
      return;
    }
    const taken = [];
    let { name } = project;
    for (let tries = 0; ; tries++) {
      const r = await call('PUT', name, { was: file && file.name !== name ? file.name : undefined, headers: only(file), body: writeProject({ ...project, name }), fine: tries < 20 ? [412] : [] });
      if (r.ok) {
        for (const other of at.values()) if (other.name === name) other.name = ''; // that file was gone, and this one took its name: list() finds out
        at.set(id, { name, changed: (await json(r)).changed }); break;
      }
      // Somebody else wrote that file. It is left alone, and this project goes under the next free name.
      const others = await all(), mine = file && others.some(f => f.name === file.name && f.changed === file.changed);
      if (file && !mine) file = undefined; else taken.push(name);
      name = freeName(project.name, [...taken, ...others.map(f => f.name).filter(n => n !== file?.name)]);
    }
    if (name !== project.name) news(`Another program wrote ${project.name} just now. Yours is safe, as ${name}.`, { id, from: project.name, name });
  }
  /** Write what is waiting. What does not work stays, and is tried again with the next change. */
  async function work() {
    const tried = new Set();
    while ((now = queue.find(j => !tried.has(j)) || null)) {
      const job = now, { id, project } = job;
      tried.add(job);
      try { await write(job); queue.splice(queue.indexOf(job), 1); } catch (e) {
        now = null; troubled = true;
        news(project ? `${project.name} is not saved: ${e.message} It is still open here, and the next change tries again. Download a copy, in the menu beside its name, keeps it safe.`
          : `${at.get(id).name} is not deleted: ${e.message}`);
        if (e.away) return; // nothing else would work now
        job.refused = true;
        if (queue.some(j => j !== job && j.id === id)) queue.splice(queue.indexOf(job), 1); // there is a newer one
      }
    }
    if (troubled && !queue.length) { troubled = false; news('Saving works again.'); }
  }

  const store = {
    where: '', files: true, saved: name => times.get(name),
    get waiting() { return queue.length > 0; },
    save(id, project) {
      // The newest state is enough, but only where nothing else came in between: names move from one project to another.
      const old = queue.filter((j, i) => j.id === id && j !== now && (j.refused || i === queue.length - 1));
      for (const j of old) queue.splice(queue.indexOf(j), 1);
      queue.push({ id, project });
      inLine(work);
    },
    list: () => inLine(async () => {
      await work();
      const there = await all(), ids = new Map([...at].map(([id, f]) => [f.name, id]));
      const lost = [...at].filter(([id, f]) => !waits(id) && !there.some(x => x.name === f.name));
      const files = there.map(f => {
        let id = ids.get(f.name);
        if (!id) { const i = lost.findIndex(([, g]) => g.changed === f.changed); id = i < 0 ? newId() : lost.splice(i, 1)[0][0]; } // the same file under another name
        const had = at.get(id)?.changed;
        return { id, name: f.name, stale: !!had && had !== f.changed };
      });
      return { files: files.filter(f => !waits(f.id)), gone: lost.map(([id]) => id) };
    }),
    async moved() {
      try {
        const r = await ask(base, { cache: 'no-store' }), was = seen;
        if (r.ok) seen = await r.text();
        return seen !== was;
      } catch (e) { return false; }
    },
    accept(files) { for (const { id, name } of files) at.set(id, { name, changed: at.get(id)?.changed || '' }); },
    forget(ids) { for (const id of ids) at.delete(id); },
    read: (id, have) => inLine(async () => {
      const file = at.get(id);
      if (!file) return null; // not written yet, so the page has it
      const r = await call('GET', file.name), changed = (r.headers.get('ETag') || '').replace(/"/g, '');
      return have && changed === file.changed ? null : { clips: readProject(await r.text()).clips, changed };
    }),
    took(id, changed) {
      if (waits(id)) return false; // changed here meanwhile: write() sorts that out
      at.set(id, { ...at.get(id), changed });
      return true;
    },
    /** Write a project from elsewhere and give the name it got. It may be there already. */
    add: project => inLine(async () => {
      const clean = cleanName(project.name), taken = [];
      for (let name = clean, tries = 0; ; tries++) {
        const there = (await all()).map(f => f.name), body = writeProject({ ...project, name });
        if (there.includes(name) && await (await call('GET', name)).text() === body) return name;
        const free = freeName(clean, [...taken, ...there]);
        if (free !== name) { name = free; continue; }
        if ((await call('PUT', name, { headers: only(), body, fine: tries < 20 ? [412] : [] })).ok) return name;
        taken.push(name);
      }
    }),
  };
  return store;
}

/** This browser: IndexedDB. The records are at hand, so nothing has to be read later, and nobody else changes them. */
function browserStore(db, records, news, where) {
  return {
    where, files: false, waiting: false, saved: () => undefined,
    list: async () => ({ files: records.map(({ id, name, clips }) => ({ id, name, clips })), gone: [] }), // without `filed`, so a change takes that mark off
    accept() {}, forget() {}, moved: async () => false, read: async () => null, took: () => true,
    save(id, project) {
      (db ? db.save(project ? [project] : [], project ? [] : [id]) : Promise.reject(new Error('no database')))
        .catch(e => { console.error(e); news('This browser does not keep projects. Download a copy, in the menu beside its name, to keep this one.'); });
    },
  };
}

/** Projects from before there was a folder go into it, once: they stay in the browser, with a mark. `names`: old id, and old name -> file name. */
export async function bringOver(db, records, folder) {
  const names = new Map();
  let brought = 0, failed = 0;
  for (const p of records) {
    if (p.filed || (!p.clips.length && p.name.startsWith(UNTITLED))) continue;
    try {
      const name = await folder.add(p);
      await db.save([{ ...p, filed: true }], []);
      names.set(p.id, name).set(p.name, name); brought++;
    } catch (e) { console.error(`${p.name} was not brought over:`, e); failed++; }
  }
  return { names, brought, failed };
}

/** The folder when it is there, or else this browser. `names`: what the projects are called now that were just brought over, by id and by name. */
export async function openShows(news) {
  const folder = folderStore(news);
  let db = null, records = [], away = null;
  try { db = await database(); records = (await db.all()).filter(p => typeof p?.name === 'string' && Array.isArray(p.clips)).map(upgradeProject); } catch (e) { console.warn('no projects in this browser:', e); }
  try { await folder.list(); } catch (e) { away = e; }
  if (away) {
    const how = away.status === 403 ? `The folder with the files only opens on the computer the app runs on, at http://localhost:${location.port}.`
      : away.away ? 'To keep them as files, stop the app (Ctrl+C in its window), start it again with sh start.sh, and reload this page.' : away.message;
    const where = `Projects are kept in this browser. ${how}`;
    return { store: browserStore(db, records, news, where), names: new Map(), note: where };
  }
  const { names, brought: n, failed } = await bringOver(db, records, folder);
  const note = [n && `${n === 1 ? '1 project from this browser is now a file' : `${n} projects from this browser are now files`} in projects/.`,
    failed && `${failed === 1 ? '1 project' : `${failed} projects`} in this browser could not be written there. The next start tries again.`].filter(Boolean).join(' ');
  return { store: folder, names, note };
}
