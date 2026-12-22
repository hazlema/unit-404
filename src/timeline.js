// The timeline: the strip of clips along the bottom, the projects in the top bar, and what the script panel says about the
// clip in it. Shows what is on the shelf (project.js), keeps it (shows.js) and runs it on the stage through the `studio`
// that main.js hands in.

import { Shelf, byName, insert, drop, move, patch, same, newClip, emptyClip, isEmpty, readProject, writeProject } from './project.js';
import { openShows } from './shows.js';
import { untag } from './inflect.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PX = 24, BURST = .3, TAIL = .15; // pixels a second; static between clips; main.js waits this long after a clip
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const label = text => untag(text).replace(/[*~]/g, '');
const slug = name => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'show';

export async function createTimeline(studio) {
  const remember = { read: () => { try { return JSON.parse(localStorage.getItem('u404-project')) || {}; } catch (e) { return {}; } },
    write: () => { try { localStorage.setItem('u404-project', JSON.stringify({ open: shelf.isBlank ? '' : shelf.project.name })); } catch (e) { /* private mode */ } } };
  const note = text => { $('projectNote').textContent = text; $('projectNote').hidden = !text; };
  /** News about whole projects, in the top bar where they are picked. It stays until the next one, or OK. `id`: a show it is about, to open. */
  const tell = (text, id = '') => { $('showNoteText').textContent = text; $('showNote').hidden = !text; $('showNoteOpen').hidden = !id; $('showNoteOpen').dataset.id = id; };
  $('showNoteOk').onclick = () => tell('');

  const { store, names, note: hello } = await openShows((text, change) => {
    if (change?.id) shelf.called(change.id, change.from, change.name);
    if (change) refresh();
    tell(text); menu();
  });
  const asked = new URLSearchParams(location.search).get('show'); // a link to a show
  if (asked !== null) history.replaceState(null, '', location.pathname);
  const { files } = await store.list(), first = files.some(f => f.name === asked) ? asked : remember.read().open;
  store.accept(files);
  const shows = files.map(({ id, name, clips = null }) => ({ id, name, clips })).sort(byName);
  const last = shows.find(p => p.name === (names.get(first) || first)) || shows.find(p => p.id === first); // before the folder it was an id
  let open = null, broken = '';
  for (const p of last ? [last, ...shows] : shows) { // only the one that opens is read
    try {
      const got = await store.read(p.id, p.clips);
      if (got) { store.took(p.id, got.changed); p.clips = got.clips; }
      open = p; break;
    } catch (e) { if (p === last) broken = `${p.name} did not open. ${e.message}`; }
  }
  const shelf = new Shelf(shows, open?.id, (changed, gone) => { for (const id of gone) store.save(id, null); for (const p of changed) store.save(p.id, p); });
  if (first === '') shelf.close(); // as it was left
  tell(`${hello} ${broken} ${asked && first !== asked ? `There is no show with the name ${asked}.` : ''}`.trim());

  let selected = null;        // id of the clip in the panel
  let gap = null;             // where the next clip goes; null = at the end
  let playing = null;         // { id, stop } while something of the project is on air
  let listed = '';            // the project menu as it is drawn
  let picked = null;          // the project that is being opened
  let due = false;            // the folder has to be looked at again when the host is done
  const drafts = new Map();   // clip id -> changes in the panel that were not saved before another clip was clicked; also of clips in other projects
  const clipOf = id => shelf.clips.find(c => c.id === id);
  const place = id => shelf.clips.findIndex(c => c.id === id);
  const changed = () => { const c = selected && clipOf(selected); return !!c && !same(studio.panel(), c); };

  /* ---------------- drawing ---------------- */
  function render() {
    if (selected && !clipOf(selected)) { selected = null; studio.unload(); } // gone, by delete or undo
    if (gap > shelf.clips.length) gap = null;
    const plus = i => `<button type="button" class="gap" data-gap="${i}" title="Insert here" aria-label="Insert the next clip at position ${i + 1}"><i aria-hidden="true">+</i></button>`;
    // A clip is as wide as it is long. They stretch or squeeze to fill the strip, and a show too long for that scrolls.
    const size = c => `flex:${Math.max(1, Math.round(c.dur || 3))} 1 ${Math.round((c.dur || 3) * PX)}px`;
    $('strip').innerHTML = (shelf.clips.length ? '' : '<p class="note">No clips yet. Write a line and press <b>Add to timeline</b>.</p>')
      + shelf.clips.map((c, i) => isEmpty(c) ? `${plus(i)}<div class="clip empty" role="button" tabindex="0" draggable="true" data-id="${esc(c.id)}" style="${size({})}" title="Click to write its line"><b>${i + 1}</b><span>Empty</span></div>`
        : `${plus(i)}<div class="clip" role="button" tabindex="0" draggable="true" data-id="${esc(c.id)}" style="${size(c)}" title="${esc(label(c.text))}">
        ${c.thumb ? `<img src="${esc(c.thumb)}" alt="" draggable="false">` : ''}<b>${i + 1}</b><i>${c.dur ? clock(Math.max(1, Math.round(c.dur))) : ''}</i><span>${esc(label(c.text))}</span></div>`).join('')
      + (shelf.clips.length ? plus(shelf.clips.length) : '') + '<div class="playhead" id="playhead" hidden></div>';
    menu();
    sync();
  }
  /** The projects in the top bar. */
  function menu() {
    const html = [...shelf.projects].sort(byName).map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
    if (html !== listed) $('projectPick').innerHTML = listed = html; // it may be unfolded
    $('projectPick').value = picked || shelf.openId;
    $('projectWhere').textContent = store.where;
    remember.write();
  }
  /** Everything that can change without the clips changing. */
  function sync() {
    const busy = studio.busy, edited = changed(), clip = selected && clipOf(selected), n = shelf.clips.length;
    const empty = !!clip && isEmpty(clip), ready = written(shelf.clips).length;
    // the script panel: which line is in it, and what its buttons do
    $('panelTitle').textContent = clip ? `Clip ${place(selected) + 1}` : 'New line';
    $('panelState').textContent = clip ? (edited ? 'Edited, not saved' : empty ? 'Empty' : 'On the timeline') : 'Not on the timeline';
    $('panelState').className = `chip${clip ? (edited ? ' edited' : empty ? '' : ' on') : ''}`;
    $('add').hidden = empty; // its line goes in it
    $('panelHint').textContent = !clip ? 'This is your own line and settings. Clicking a clip never loses them.'
      : edited && empty ? 'Its line goes on the timeline with Update clip, or as soon as you turn to something else.'
      : edited ? 'Your changes wait on this clip until you update or revert.'
        : `${empty ? 'Write its line' : 'Change the line or any setting'}, then press Update clip. Click the clip again to get your own line back.`;
    $('update').hidden = $('revert').hidden = !edited;
    $('send').classList.toggle('go', !edited); // one main button: Update clip while there is something to save
    $('sendRec').hidden = !!clip;
    $('add').textContent = clip ? '+ Add as new clip' : '+ Add to timeline';
    for (const id of ['add', 'addEmpty', 'update', 'revert', 'showExport', 'projectPick', 'projectName', 'projectNew', 'projectOpen', 'projectClose', 'projectRename', 'projectCopy', 'projectDelete']) $(id).disabled = busy;
    $('showExport').disabled = busy || !ready;
    $('showPlay').disabled = playing ? false : busy || !ready;
    $('showPlay').textContent = playing ? '■ Stop' : '▶ Play all';
    $('projectUndo').disabled = busy || !shelf.canUndo;
    $('projectSave').disabled = !shelf.clips.length;
    if (shelf.isBlank) $('projectDelete').disabled = $('projectClose').disabled = true;
    for (const el of $('strip').querySelectorAll('.clip')) {
      const id = el.dataset.id;
      el.classList.toggle('selected', id === selected);
      el.setAttribute('aria-pressed', id === selected);
      el.classList.toggle('live', id === playing?.id);
      el.classList.toggle('edited', id === selected ? edited : drafts.has(id));
    }
    for (const el of $('strip').querySelectorAll('.gap')) { el.classList.toggle('on', +el.dataset.gap === gap); el.setAttribute('aria-pressed', +el.dataset.gap === gap); el.disabled = busy; }
    $('clipTools').hidden = !clip;
    for (const b of document.querySelectorAll('button[data-c]')) b.disabled = busy || !clip || (empty && /play|again/.test(b.dataset.c)); // also Play clip and New take, under the monitor
    if (clip) {
      $('clipName').textContent = `Clip ${place(selected) + 1}`;
      $('clipTools').querySelector('[data-c=left]').disabled ||= place(selected) === 0;
      $('clipTools').querySelector('[data-c=right]').disabled ||= place(selected) === n - 1;
    }
    if (!playing) $('showTime').textContent = clock(lengthOf(shelf.clips));
    $('showMeta').textContent = `${n} ${n === 1 ? 'clip' : 'clips'}${ready < n ? `, ${n - ready} empty` : ''} · ${clock(lengthOf(shelf.clips))}`;
    $('airNote').textContent = playing?.id ? `Clip ${place(playing.id) + 1} is on air` : n && !ready ? 'Nothing to play yet: write a line first' : ready > 1 ? 'A burst of static plays between clips' : '';
    studio.recipe();
    if (due && !busy) { due = false; refresh(); }
  }
  const written = clips => clips.filter(c => !isEmpty(c)); // what the show is made of
  const lengthOf = clips => written(clips).reduce((s, c) => s + (c.dur || 0) + TAIL, 0) + BURST * Math.max(0, written(clips).length - 1);
  function tick() {
    const head = $('playhead'), now = playing?.id && $('strip').querySelector('.clip.live');
    head.hidden = !now;
    if (!playing) return;
    if (now) {
      const c = clipOf(playing.id), t = studio.time();
      head.style.left = `${now.offsetLeft + now.offsetWidth * Math.min(1, t / (c.dur || 1))}px`;
      $('showTime').textContent = `${clock(playing.passed + t)} / ${clock(lengthOf(playing.clips))}`;
    }
    requestAnimationFrame(tick);
  }

  /* ---------------- the clip in the panel ---------------- */
  /** Changes that were not saved stay with the clip they were made to. */
  function putAside() {
    if (!selected) return;
    const p = studio.panel();
    if ((p.text || isEmpty(clipOf(selected))) && changed()) drafts.set(selected, p); else drafts.delete(selected);
  }
  /** An empty clip gets its line as soon as you turn to something else: there is nothing to go back to. Gives what is left to do, its picture. */
  function settle() {
    const id = selected, was = id && clipOf(id), p = was && isEmpty(was) ? studio.panel() : null;
    if (!p?.text) return async () => {};
    shelf.edit(patch(shelf.clips, id, p)); drafts.delete(id); render();
    return async () => {
      const made = !studio.busy && clipOf(id) && await develop(clipOf(id));
      if (made) { shelf.refresh(id, { dur: made.dur, thumb: made.thumb }); render(); }
    };
  }
  async function select(id) {
    if (studio.busy) return;
    const picture = settle();
    putAside();
    selected = id === selected ? null : id; gap = null;
    const load = selected ? studio.load(drafts.get(selected) || clipOf(selected)) : studio.unload();
    sync();
    await load;
    sync();
    await picture();
  }

  /* ---------------- making and changing clips ---------------- */
  /** Have the clip spoken and photographed; null, with a note, when it cannot be. */
  async function develop(clip) {
    note(''); studio.setBusy(true, 'READING');
    try {
      const take = await studio.ready(clip);
      if (!take.perf.words) { note('Nothing pronounceable in there.'); return null; }
      const thumb = await studio.still(take);
      if (take.notes.length) note(`In this clip, ${take.notes.join(', and ')}.`);
      return { ...clip, dur: take.perf.dur, thumb: thumb || clip.thumb };
    } catch (e) { console.error(e); note(`That clip did not work out: ${e.message}`); return null; }
    finally { studio.setBusy(false); }
  }
  /** Clips that were written elsewhere, by an agent, come without a length and a picture. Make those one by one, while the
   *  page stays usable: only taking the picture needs the monitor, for a moment. After that, playing them is instant too. */
  let reading = 0;
  async function readAhead() {
    const mine = ++reading, show = shelf.openId, waiting = () => written(shelf.clips).filter(c => !c.dur && !tried.has(c.id)), tried = new Set(), n = waiting().length;
    const gone = () => mine !== reading || shelf.openId !== show, free = async () => { while (!gone() && (studio.busy || dragged || document.querySelector('dialog[open]'))) await studio.wait(200); };
    const problems = [];
    for (let c; !gone() && (c = waiting()[0]);) {
      note(`Getting the clips ready: ${tried.size + 1} of ${n}. You can go on meanwhile.`);
      tried.add(c.id);
      try {
        const take = await studio.ready(c);
        await free();
        if (gone()) return;
        studio.setBusy(true, 'READING');
        let thumb = '';
        try { thumb = await studio.still(take); } finally { studio.setBusy(false); }
        const now = clipOf(c.id);
        if (!now || !same(now, c) || now.seed !== c.seed) continue; // changed meanwhile, and that made a new length and picture
        take.notes.forEach(x => problems.push(`Clip ${place(c.id) + 1}: ${x}.`));
        shelf.refresh(c.id, { dur: take.perf.dur, thumb: thumb || c.thumb });
        const focus = document.activeElement?.closest?.('.clip')?.dataset.id;
        render();
        if (focus) $('strip').querySelector(`[data-id="${focus}"]`)?.focus({ preventScroll: true });
      } catch (e) { console.error(e); problems.push(`Clip ${place(c.id) + 1} did not work out: ${e.message}`); }
    }
    if (n && !gone()) note(problems.join(' '));
  }
  async function add(text, seed, look) {
    if (studio.busy) return;
    if (!text) { note('Write a line first.'); return; }
    const clip = await develop(newClip(text, seed, look));
    if (!clip) return;
    const at = gap ?? shelf.clips.length;
    if (selected && text === studio.panel().text) { drafts.delete(selected); selected = clip.id; } // the panel now holds the new one
    shelf.edit(insert(shelf.clips, clip, at));
    if (gap !== null) gap++;
    render();
    arrive(clip.id);
  }
  function arrive(id) {
    const el = $('strip').querySelector(`[data-id="${id}"]`);
    el.classList.add('new'); el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }
  /** A clip without a line, in the panel and ready to be typed. */
  async function addEmpty() {
    if (studio.busy) return;
    note('');
    const picture = settle(), { look } = studio.panel();
    const { at, clip } = emptyClip(patch(shelf.clips, selected, { look }), { gap, selected, seed: studio.newSeed(), look }); // as the clip in the panel is now, saved or not
    shelf.edit(insert(shelf.clips, clip, at));
    render();
    const loaded = select(clip.id);
    arrive(clip.id); $('say').focus(); // its host may take a moment more
    await loaded; await picture();
  }
  async function change(id, with_) {
    const next = { ...clipOf(id), ...with_ }, clip = isEmpty(next) ? next : await develop(next); // an empty one can get other settings
    if (!clip) return false;
    shelf.edit(patch(shelf.clips, id, clip));
    render();
    return true;
  }
  const tools = {
    play: id => run(false, id),
    again: id => change(id, { seed: studio.newSeed() }),
    copy: id => { settle(); const c = clipOf(id); shelf.edit(insert(shelf.clips, newClip(c.text, c.seed, c.look, c), place(id) + 1)); render(); },
    left: id => { shelf.edit(move(shelf.clips, id, place(id) - 1)); render(); },
    right: id => { shelf.edit(move(shelf.clips, id, place(id) + 2)); render(); },
    delete: id => { if (id === selected) putAside(); shelf.edit(drop(shelf.clips, id)); render(); },
  };

  /* ---------------- on air ---------------- */
  /** Play clips one after another; with `tape`, onto one video. */
  async function run(tape = false, only = null) {
    if (studio.busy) return;
    const picture = settle();
    const all = only ? [clipOf(only)] : shelf.clips, clips = written(all), number = c => `Clip ${place(c.id) + 1}`;
    if (!clips.length) return;
    const problems = new Set(all.filter(isEmpty).map(c => `${number(c)} is empty and is skipped.`));
    studio.wake(); note([...problems].join(' '));
    const job = playing = { id: null, clips, passed: 0, stopped: false }, takes = [];
    const get = async c => { // a clip that does not work out is skipped: the show goes on
      try {
        const take = await studio.ready(c);
        take.notes.forEach(n => problems.add(`${number(c)}: ${n}.`));
        if (take.perf.words) { shelf.refresh(c.id, { dur: take.perf.dur }); return take; }
        problems.add(`${number(c)} has nothing pronounceable and is skipped.`);
      } catch (e) { console.error(e); problems.add(`${number(c)} is skipped: ${e.message}`); }
      return null;
    };
    let cut = null, hidden = false, file = null;
    const left = () => { hidden ||= document.hidden; };
    document.addEventListener('visibilitychange', left);
    try {
      studio.setBusy(true, 'READING');
      for (const [i, c] of clips.entries()) {
        if (tape) { // everything is made before the tape rolls
          studio.setBusy(true, `READING ${i + 1}/${clips.length}`);
          takes[i] = await get(c);
          if (job.stopped) return;
        } else takes[i] = i ? takes[i - 1].then(() => (job.stopped ? null : get(c))) : get(c); // the next ones while the first plays
      }
      let first = true;
      for (const [i, c] of clips.entries()) {
        const take = await takes[i];
        if (job.stopped) break;
        if (!take) continue;
        await studio.show(take, !first);
        if (job.stopped) break;
        if (first && tape) { cut = studio.roll(); await studio.wait(500); if (job.stopped) break; }
        studio.setBusy(true, tape ? 'RECORDING' : 'ON AIR');
        first = false; job.id = c.id; sync(); tick();
        $('strip').querySelector('.clip.live')?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
        await studio.perform(take.perf);
        job.passed += take.perf.dur + TAIL + BURST; job.id = null;
        if (job.stopped) break;
      }
      if (cut && !job.stopped) await studio.wait(700);
    } catch (e) { console.error(e); problems.add(e.message); }
    finally {
      document.removeEventListener('visibilitychange', left);
      if (cut) file = await cut();
      studio.showPanel();
      playing = null;
      studio.setBusy(false); render(); // some lengths may have been news
    }
    if (file && !job.stopped) {
      const name = `${slug(shelf.project.name)}.${file.ext}`;
      studio.download(file.blob, name);
      problems.add(`Exported ${name} (${(file.blob.size / 1048576).toFixed(1)} MB).`);
      if (hidden) problems.add('This tab was hidden for a while, and nothing is drawn then: check the video, or export it again.');
    }
    await picture();
    note([...problems].join(' '));
  }
  function stop() { if (playing) { playing.stopped = true; studio.finish(); } }

  /* ---------------- controls ---------------- */
  $('add').onclick = () => { const { text, look } = studio.panel(); return add(text, studio.lastSeed(text) ?? studio.newSeed(), look); };
  $('addEmpty').onclick = addEmpty;
  $('update').onclick = async () => {
    const id = selected, p = studio.panel();
    if (!p.text && !isEmpty(clipOf(id))) { note('A clip needs a line. Delete it if it has to go.'); return; }
    if (await change(id, p)) drafts.delete(id);
    sync();
  };
  $('revert').onclick = async () => { drafts.delete(selected); await studio.load(clipOf(selected)); sync(); };
  $('showPlay').onclick = () => (playing ? stop() : run());
  $('showExport').onclick = () => run(true);
  for (const el of [$('clipTools'), $('transport')]) el.addEventListener('click', e => { const b = e.target.closest('button[data-c]'); if (b && selected) tools[b.dataset.c](selected); });

  /* ---------------- projects ---------------- */
  let turn = Promise.resolve();
  /** Files take a moment, so what happens to whole projects happens one after the other. */
  const inTurn = job => (...args) => (turn = turn.then(() => job(...args)).catch(e => { console.error(e); tell(e.message); }));
  const nameOf = id => shelf.projects.find(p => p.id === id)?.name;
  /** The panel lets go of the clip that is in it: another project comes up. */
  function leave() {
    if (selected) { putAside(); selected = null; studio.unload().then(sync); }
    gap = null; naming(false); note(''); tell('');
  }
  /** Have the clips of another project on the shelf, as they are in its file. Throws when they cannot be read. */
  async function fetchClips(id) {
    const p = shelf.projects.find(x => x.id === id);
    if (!p || id === shelf.openId) return;
    try {
      const got = await store.read(id, !!p.clips);
      if (got && store.took(id, got.changed)) shelf.read(id, got.clips);
    } catch (e) { if (!e.away || !p.clips) throw e; } // no server, but it was open before
  }
  /** The project to go to when the open one goes: the next one in the menu that can be read. */
  async function neighbour() {
    const all = [...shelf.projects].sort(byName), i = all.indexOf(shelf.project);
    for (const { id } of [...all.slice(i + 1), ...all.slice(0, i).reverse()]) try { await fetchClips(id); return id; } catch (e) { /* the one after it */ }
    return null;
  }
  const openProject = inTurn(async id => {
    if (picked !== id) return; // another one was picked since
    let problem = '';
    try { await fetchClips(id); } catch (e) { problem = `${nameOf(id)} did not open. ${e.message}`; }
    if (picked !== id) return;
    picked = null;
    if (!problem && !studio.busy && id !== shelf.openId) { await settle()(); leave(); shelf.open(id); readAhead(); }
    render();
    if (problem) tell(problem);
  });
  $('projectPick').onchange = e => { picked = e.target.value; openProject(picked); };

  /** The name is typed where the menu is. Enter and leaving the box keep it, Escape does not. */
  const box = $('projectName');
  function naming(on) { box.hidden = !on; $('projectPick').hidden = on; if (on) { box.value = shelf.project.name; box.focus(); box.select(); } }
  function named(keep) {
    if (box.hidden) return;
    const focus = document.activeElement === box;
    naming(false);
    if (keep) { shelf.rename(box.value); menu(); sync(); }
    if (focus) $(shelf.clips.length ? 'projectPick' : 'say').focus(); // a new show: on to its first line
  }
  box.onblur = () => named(true);
  box.onkeydown = e => { if (e.isComposing || !['Enter', 'Escape'].includes(e.key)) return; e.preventDefault(); named(e.key === 'Enter'); }; // or that same Enter unfolds the menu
  /** A project that was not there yet, open from the start. */
  const start = (name, clips) => { leave(); shelf.create(name, clips); render(); };
  $('projectNew').onclick = inTurn(async () => { if (!studio.busy) { await settle()(); start(); naming(true); } });
  $('projectRename').onclick = inTurn(() => { if (!studio.busy) naming(true); });
  $('projectCopy').onclick = inTurn(async () => { if (studio.busy) return; await settle()(); start(shelf.project.name, shelf.clips.map(c => newClip(c.text, c.seed, c.look, c))); });
  $('projectDelete').onclick = inTurn(async () => {
    const next = studio.busy ? null : await neighbour(), { name } = shelf.project;
    if (studio.busy) return;
    settle(); leave(); shelf.remove(next); render();
    tell(`${name} is deleted. Undo brings it back.`);
  });
  $('projectUndo').onclick = inTurn(async () => {
    const { step } = shelf;
    if (!step || studio.busy) return;
    try { await fetchClips(step.openId); } catch (e) { tell(`That is in ${nameOf(step.openId)}, which did not open. ${e.message}`); return; }
    if (studio.busy) return;
    if (step !== shelf.step) { tell(`Another program changed ${nameOf(step.openId)}, so that cannot be undone.`); sync(); return; }
    if (step.openId !== shelf.openId) leave();
    note(''); tell(''); shelf.undo(); render();
  });
  $('projectSave').onclick = () => studio.download(new Blob([writeProject(shelf.project)], { type: 'application/json' }), `${shelf.project.name}.u404.json`);
  $('projectClose').onclick = inTurn(async () => { if (studio.busy) return; await settle()(); leave(); shelf.close(); render(); });
  // The Open window: the files, and when they were saved.
  const win = $('openBox'), day = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  $('projectOpen').onclick = async () => {
    await refresh();
    if (studio.busy || win.open) return;
    const shows = shelf.projects.filter(p => p !== shelf.blank).sort(byName);
    $('openList').innerHTML = shows.map(p => `<button type="button" data-id="${esc(p.id)}" aria-pressed="${p.id === shelf.openId}"><b>${esc(p.name)}</b><small>${p.id === shelf.openId ? 'Open now' : store.saved(p.name) ? esc(day.format(store.saved(p.name))) : ''}</small></button>`).join('')
      || '<p class="note">No shows yet. The one you make first will be here.</p>';
    $('openWhere').textContent = store.where;
    win.showModal();
    ($('openList').querySelector('[aria-pressed=false]') || $('openCancel')).focus();
  };
  $('openList').onclick = e => { const id = e.target.closest('button[data-id]')?.dataset.id; if (id) { win.close(); picked = id; openProject(id); } };
  $('openCancel').onclick = () => win.close();
  win.onclick = e => { if (e.target === win) win.close(); }; // a click beside it
  $('openOther').onclick = () => $('projectFile').click();
  $('projectFile').onchange = e => {
    const file = e.target.files[0]; e.target.value = '';
    if (file) { win.close(); takeIn(file); }
  };
  const takeIn = inTurn(async file => { const p = readProject(await file.text()); if (studio.busy) return; await settle()(); start(p.name, p.clips); });

  /** The folder may have changed: somebody put a file in, took one out, or wrote one. */
  const refresh = inTurn(async () => {
    due = studio.busy;
    if (due || !store.files) return;
    let seen;
    try { seen = await store.list(); } catch (e) { return; } // no server: the next change says so
    const fresh = seen.files.filter(f => !shelf.projects.some(p => p.id === f.id));
    const { id, name } = shelf.project, gone = seen.gone.includes(id), stale = seen.files.some(f => f.id === id && f.stale);
    store.accept(seen.files); store.forget(seen.gone.filter(x => x !== id));
    shelf.update(seen.files, seen.gone); menu();
    if (gone) {
      const next = await neighbour();
      if (studio.busy) { due = true; return; }
      store.forget([id]); leave(); shelf.remove(next); render();
      tell(`The file of ${name} is gone. Undo brings it back.`);
    } else if (stale) {
      let got;
      try { got = await store.read(id, true); } catch (e) { tell(`Another program changed ${name}, and now it does not open. ${e.message} What you see is how it was before.`); return; }
      if (studio.busy) { due = true; return; }
      if (!got || !store.took(id, got.changed)) return;
      const mine = changed();
      shelf.read(id, got.clips); render();
      if (selected && !mine) await studio.load(clipOf(selected)); // what was typed there stays, and can still be saved or reverted
      sync(); tell(`Another program changed ${name}, so it was loaded again.`);
      readAhead();
    } else if (fresh.length) {
      const names = fresh.map(f => f.name);
      tell(fresh.length === 1 ? `A new show came in: ${names[0]}.` : `${fresh.length} new shows came in: ${names.join(', ')}.`, fresh.length === 1 ? fresh[0].id : '');
    }
  });
  $('showNoteOpen').onclick = e => { picked = e.target.dataset.id; openProject(picked); };
  addEventListener('focus', refresh);
  // An agent, or anything else, may write a show while this page is just standing there.
  setInterval(async () => { if (!document.hidden && !studio.busy && await store.moved()) refresh(); }, 3000);
  addEventListener('beforeunload', e => { if (store.waiting || changed() || shelf.projects.some(p => p.clips?.some(c => drafts.has(c.id)))) e.preventDefault(); });

  // The menu beside it: closes on a choice, a click elsewhere, or Escape.
  const more = $('projectMenu'), pop = $('projectPop');
  const openMenu = open => { pop.hidden = !open; more.setAttribute('aria-expanded', open); };
  more.onclick = () => openMenu(pop.hidden);
  pop.addEventListener('click', e => { if (e.target.closest('button')) openMenu(false); });
  document.addEventListener('click', e => { if (!e.target.closest('.menu')) openMenu(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !pop.hidden) { openMenu(false); more.focus(); } });

  const strip = $('strip');
  strip.onclick = e => {
    const g = e.target.closest('.gap'), c = e.target.closest('.clip');
    if (g) { gap = gap === +g.dataset.gap ? null : +g.dataset.gap; sync(); } else if (c) select(c.dataset.id);
  };
  strip.onkeydown = e => {
    const id = e.target.closest('.clip')?.dataset.id;
    if (!id || studio.busy) return;
    const act = e.altKey ? { ArrowLeft: 'left', ArrowRight: 'right' }[e.key] : { Delete: 'delete', Backspace: 'delete' }[e.key];
    if (act) {
      const at = place(id);
      tools[act](id);
      (strip.querySelector(`[data-id="${id}"]`) || strip.querySelectorAll('.clip')[Math.min(at, shelf.clips.length - 1)])?.focus();
    } else if (e.key === 'Enter' || e.key === ' ') select(id);
    else if (e.key === 'Escape' && selected) select(selected);
    else return;
    e.preventDefault();
  };
  // Dragging: the clip goes to the gap nearest to the pointer.
  let dragged = null;
  const nearest = x => [...strip.querySelectorAll('.gap')].reduce((best, g) => { const r = g.getBoundingClientRect(), d = Math.abs(x - (r.left + r.width / 2)); return d < best.d ? { d, g } : best; }, { d: Infinity, g: null }).g;
  const over = g => { for (const el of strip.querySelectorAll('.gap')) el.classList.toggle('over', el === g); };
  strip.ondragstart = e => {
    const c = e.target.closest?.('.clip');
    if (!c || studio.busy) { e.preventDefault(); return; }
    dragged = c.dataset.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', label(clipOf(dragged).text) || 'Empty');
    c.classList.add('dragged');
  };
  strip.ondragover = e => { if (!dragged) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; over(nearest(e.clientX)); };
  strip.ondragleave = e => { if (!strip.contains(e.relatedTarget)) over(null); };
  strip.ondrop = e => { if (!dragged) return; e.preventDefault(); gap = null; shelf.edit(move(shelf.clips, dragged, +nearest(e.clientX).dataset.gap)); dragged = null; render(); };
  strip.ondragend = () => { dragged = null; over(null); strip.querySelector('.dragged')?.classList.remove('dragged'); };

  render();
  return {
    add, sync, readAhead,
    /** While a clip is in the panel, transmitting it gives the take it will have. */
    seed: () => (selected ? clipOf(selected).seed : undefined),
  };
}
