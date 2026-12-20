// The timeline: the strip of clips along the bottom, the project menu, and what the script panel says about the clip
// in it. Shows what is on the shelf (project.js) and runs it on the stage through the `studio` that main.js hands in.

import { Shelf, database, insert, drop, move, patch, same, newClip, readProject, writeProject } from './project.js';
import { untag } from './inflect.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PX = 24, BURST = .3, TAIL = .15; // pixels a second; static between clips; main.js waits this long after a clip
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const label = text => untag(text).replace(/[*~]/g, '');
const slug = name => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'show';

export async function createTimeline(studio) {
  const remember = { read: () => { try { return JSON.parse(localStorage.getItem('u404-project')) || {}; } catch (e) { return {}; } },
    write: () => { try { localStorage.setItem('u404-project', JSON.stringify({ open: shelf.openId })); } catch (e) { /* private mode */ } } };
  const note = text => { $('projectNote').textContent = text; $('projectNote').hidden = !text; };
  const noStore = () => note('This browser does not keep projects. Use Save file to keep this one.');

  let db = null, projects = [];
  try { db = await database(); projects = await db.all(); } catch (e) { console.warn('projects are not kept:', e); }
  const before = remember.read();
  const shelf = new Shelf(projects, before.open, (changed, gone) => { if (db) db.save(changed, gone).catch(e => { console.error(e); noStore(); }); else noStore(); });

  let selected = null;        // id of the clip in the panel
  let gap = null;             // where the next clip goes; null = at the end
  let playing = null;         // { id, stop } while something of the project is on air
  const drafts = new Map();   // clip id -> changes in the panel that were not saved before another clip was clicked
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
      + shelf.clips.map((c, i) => `${plus(i)}<div class="clip" role="button" tabindex="0" draggable="true" data-id="${esc(c.id)}" style="${size(c)}" title="${esc(label(c.text))}">
        ${c.thumb ? `<img src="${esc(c.thumb)}" alt="" draggable="false">` : ''}<b>${i + 1}</b><i>${c.dur ? clock(Math.max(1, Math.round(c.dur))) : ''}</i><span>${esc(label(c.text))}</span></div>`).join('')
      + (shelf.clips.length ? plus(shelf.clips.length) : '') + '<div class="playhead" id="playhead" hidden></div>';
    $('projects').innerHTML = shelf.projects.map(p => `<button type="button" data-id="${esc(p.id)}" aria-pressed="${p.id === shelf.openId}">${esc(p.name)}</button>`).join('');
    $('projectName').value = shelf.project.name;
    remember.write();
    sync();
  }
  /** Everything that can change without the clips changing. */
  function sync() {
    const busy = studio.busy, edited = changed(), clip = selected && clipOf(selected), n = shelf.clips.length;
    // the script panel: which line is in it, and what its buttons do
    $('panelTitle').textContent = clip ? `Clip ${place(selected) + 1}` : 'New line';
    $('panelState').textContent = clip ? (edited ? 'Edited, not saved' : 'On the timeline') : 'Not on the timeline';
    $('panelState').className = `chip${clip ? (edited ? ' edited' : ' on') : ''}`;
    $('panelHint').textContent = !clip ? 'This is your own line and settings. Clicking a clip never loses them.'
      : edited ? 'Your changes wait on this clip until you update or revert.'
        : 'Change the line or any setting, then press Update clip. Click the clip again to get your own line back.';
    $('update').hidden = $('revert').hidden = !edited;
    $('send').classList.toggle('go', !edited); // one main button: Update clip while there is something to save
    $('sendRec').hidden = !!clip;
    $('add').textContent = clip ? '+ Add as new clip' : '+ Add to timeline';
    for (const id of ['add', 'update', 'revert', 'showExport', 'projectNew', 'projectDelete', 'projectOpen', 'projectName']) $(id).disabled = busy;
    for (const b of $('projects').children) b.disabled = busy;
    $('showExport').disabled = busy || !shelf.clips.length;
    $('showPlay').disabled = playing ? false : busy || !shelf.clips.length;
    $('showPlay').textContent = playing ? '■ Stop' : '▶ Play all';
    $('projectUndo').disabled = busy || !shelf.canUndo;
    $('projectSave').disabled = !shelf.clips.length;
    for (const el of $('strip').querySelectorAll('.clip')) {
      const id = el.dataset.id;
      el.classList.toggle('selected', id === selected);
      el.setAttribute('aria-pressed', id === selected);
      el.classList.toggle('live', id === playing?.id);
      el.classList.toggle('edited', id === selected ? edited : drafts.has(id));
    }
    for (const el of $('strip').querySelectorAll('.gap')) { el.classList.toggle('on', +el.dataset.gap === gap); el.setAttribute('aria-pressed', +el.dataset.gap === gap); el.disabled = busy; }
    $('clipTools').hidden = !clip;
    for (const b of document.querySelectorAll('button[data-c]')) b.disabled = busy || !clip; // also Play clip and New take, under the monitor
    if (clip) {
      $('clipName').textContent = `Clip ${place(selected) + 1}`;
      $('clipTools').querySelector('[data-c=left]').disabled ||= place(selected) === 0;
      $('clipTools').querySelector('[data-c=right]').disabled ||= place(selected) === n - 1;
    }
    if (!playing) $('showTime').textContent = clock(lengthOf(shelf.clips));
    $('showMeta').textContent = `${n} ${n === 1 ? 'clip' : 'clips'} · ${clock(lengthOf(shelf.clips))}`;
    $('airNote').textContent = playing?.id ? `Clip ${place(playing.id) + 1} is on air` : n > 1 ? 'A burst of static plays between clips' : '';
    studio.recipe();
  }
  const lengthOf = clips => clips.reduce((s, c) => s + (c.dur || 0) + TAIL, 0) + BURST * Math.max(0, clips.length - 1);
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
    if (p.text && changed()) drafts.set(selected, p); else drafts.delete(selected);
  }
  async function select(id) {
    if (studio.busy) return;
    putAside();
    selected = id === selected ? null : id; gap = null;
    const load = selected ? studio.load(drafts.get(selected) || clipOf(selected)) : studio.unload();
    sync();
    await load;
    sync();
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
  async function add(text, seed, look) {
    if (studio.busy) return;
    if (!text) { note('Write a line first.'); return; }
    const clip = await develop(newClip(text, seed, look));
    if (!clip) return;
    const at = gap ?? shelf.clips.length;
    if (selected) { drafts.delete(selected); selected = clip.id; } // the panel now holds the new one
    shelf.edit(insert(shelf.clips, clip, at));
    if (gap !== null) gap++;
    render();
    const el = $('strip').querySelector(`[data-id="${clip.id}"]`);
    el.classList.add('new'); el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }
  async function change(id, with_) {
    const clip = await develop({ ...clipOf(id), ...with_ });
    if (!clip) return false;
    shelf.edit(patch(shelf.clips, id, clip));
    render();
    return true;
  }
  const tools = {
    play: id => run([clipOf(id)]),
    again: id => change(id, { seed: studio.newSeed() }),
    copy: id => { const c = clipOf(id); shelf.edit(insert(shelf.clips, newClip(c.text, c.seed, c.look, c), place(id) + 1)); render(); },
    left: id => { shelf.edit(move(shelf.clips, id, place(id) - 1)); render(); },
    right: id => { shelf.edit(move(shelf.clips, id, place(id) + 2)); render(); },
    delete: id => { drafts.delete(id); shelf.edit(drop(shelf.clips, id)); render(); },
  };

  /* ---------------- on air ---------------- */
  /** Play clips one after another; with `tape`, onto one video. */
  async function run(clips, tape = false) {
    if (studio.busy || !clips.length) return;
    studio.wake(); note('');
    const job = playing = { id: null, clips, passed: 0, stopped: false }, problems = new Set();
    const takes = [], number = c => `Clip ${place(c.id) + 1}`;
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
    note([...problems].join(' '));
  }
  function stop() { if (playing) { playing.stopped = true; studio.finish(); } }

  /* ---------------- controls ---------------- */
  $('add').onclick = () => { const { text, look } = studio.panel(); return add(text, studio.lastSeed(text) ?? studio.newSeed(), look); };
  $('update').onclick = async () => {
    const id = selected, p = studio.panel();
    if (!p.text) { note('A clip needs a line. Delete it if it has to go.'); return; }
    if (await change(id, p)) drafts.delete(id);
    sync();
  };
  $('revert').onclick = async () => { drafts.delete(selected); await studio.load(clipOf(selected)); sync(); };
  $('showPlay').onclick = () => (playing ? stop() : run(shelf.clips));
  $('showExport').onclick = () => run(shelf.clips, true);
  for (const el of [$('clipTools'), $('transport')]) el.addEventListener('click', e => { const b = e.target.closest('button[data-c]'); if (b && selected) tools[b.dataset.c](selected); });
  const swap = then => async () => { if (selected) await select(selected); drafts.clear(); gap = null; note(''); then(); render(); }; // to another project
  $('projects').onclick = e => { const id = e.target.closest('button[data-id]')?.dataset.id; if (id && id !== shelf.openId) swap(() => shelf.open(id))(); };
  // The project menu: closes on a choice, a click elsewhere, or Escape.
  const menu = $('projectMenu'), pop = $('projectPop');
  const openMenu = open => { pop.hidden = !open; menu.setAttribute('aria-expanded', open); };
  menu.onclick = () => openMenu(pop.hidden);
  pop.addEventListener('click', e => { if (e.target.closest('button')) openMenu(false); });
  document.addEventListener('click', e => { if (!e.target.closest('.menu')) openMenu(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !pop.hidden) { openMenu(false); menu.focus(); } });
  $('projectNew').onclick = async () => { await swap(() => shelf.create())(); $('projectName').select(); };
  $('projectDelete').onclick = swap(() => { const { name } = shelf.project; shelf.remove(); note(`${name} is deleted. Undo brings it back.`); });
  $('projectName').onchange = e => { shelf.rename(e.target.value); render(); };
  $('projectName').onkeydown = e => { if (e.key === 'Enter') e.target.blur(); };
  $('projectUndo').onclick = () => { shelf.undo(); note(''); render(); };
  $('projectSave').onclick = () => studio.download(new Blob([writeProject(shelf.project)], { type: 'application/json' }), `${slug(shelf.project.name)}.u404.json`);
  $('projectOpen').onclick = () => $('projectFile').click();
  $('projectFile').onchange = async e => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    try { const p = readProject(await file.text()); await swap(() => shelf.create(p.name, p.clips))(); } catch (err) { note(err.message); }
  };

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
    dragged = c.dataset.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', label(clipOf(dragged).text));
    c.classList.add('dragged');
  };
  strip.ondragover = e => { if (!dragged) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; over(nearest(e.clientX)); };
  strip.ondragleave = e => { if (!strip.contains(e.relatedTarget)) over(null); };
  strip.ondrop = e => { if (!dragged) return; e.preventDefault(); gap = null; shelf.edit(move(shelf.clips, dragged, +nearest(e.clientX).dataset.gap)); dragged = null; render(); };
  strip.ondragend = () => { dragged = null; over(null); strip.querySelector('.dragged')?.classList.remove('dragged'); };

  render();
  return {
    add, sync,
    /** While a clip is in the panel, transmitting it gives the take it will have. */
    seed: () => (selected ? clipOf(selected).seed : undefined),
  };
}
