// Profiles: a host and a voice under one name, to go from one character to the next with a click. The Profile tab, where
// you pick one, and the window that makes them. The Voice and Host tabs stay in charge of the line: what you change there
// overrides the profile in use, until that is reset.
//
//   profile { id, name, face, avatar, svg, voice and its sliders }    face: a small picture (data URL); svg: a drawing of your own

import { settingsOf } from './presets.js';
import { database, newId, recipe } from './project.js';

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** The part of the settings that is a profile's. `svg`: the drawing in use when that is one of your own. */
export const partOf = (S, svg) => ({ avatar: S.avatar, ...(S.avatar === '__custom' && svg ? { svg } : {}), ...settingsOf(S) });
const key = part => recipe({ text: '', look: part });
/** Is this what the profile has, or has something been overridden? */
export const sameAs = (p, part) => key(partOf(p, p.svg)) === key(part);

export const putProfile = (list, p) => (list.some(x => x.id === p.id) ? list.map(x => (x.id === p.id ? p : x)) : [...list, p]);
export const dropProfile = (list, id) => list.filter(p => p.id !== id);
/** What was stored -> the profiles that can be used, oldest first: ids start with the time. */
export const validProfiles = list => list.filter(p => ['id', 'name', 'avatar', 'voice'].every(k => typeof p?.[k] === 'string' && p[k].trim()) && (p.avatar !== '__custom' || typeof p.svg === 'string'))
  .sort((a, b) => (a.id < b.id ? -1 : 1));

export async function createProfiles(studio) {
  let db = null, list = [];
  try { db = await database('u404-profiles', 'profiles'); list = validProfiles(await db.all()); } catch (e) { console.warn('profiles are not kept:', e); }
  const find = id => list.find(p => p.id === id);
  const note = (id, text) => { $(id).textContent = text; $(id).hidden = !text; };
  /** Resolves to false when the browser did not store it. */
  async function keep(changed, gone = []) {
    list = gone.reduce(dropProfile, changed.reduce(putProfile, list));
    sync();
    try { await db.save(changed, gone); return true; } catch (e) { console.error(e); return false; }
  }

  /* ---------------- the Profile tab ---------------- */
  let drawn = '';
  function sync() {
    const now = find(studio.settings.profile), changed = !!now && !sameAs(now, studio.part());
    const html = list.map(p => {
      const on = p === now, { host, voice } = studio.about(p);
      return `<button type="button" data-id="${esc(p.id)}" aria-pressed="${on}"${on && changed ? ' class="edited"' : ''}>${p.face ? `<img src="${esc(p.face)}" alt="">` : `<i aria-hidden="true">${esc(p.name[0])}</i>`}`
        + `<b>${esc(p.name)}</b><small>${esc(on && changed ? 'Changed in the tabs' : `Host ${host} · Voice ${voice}`)}</small><em>${!on ? 'Use' : changed ? 'Reset' : 'In use'}</em></button>`;
    }).join('');
    if (html !== drawn) { // not on every slider move
      const focus = document.activeElement?.closest?.('#cast button')?.dataset.id;
      $('cast').innerHTML = drawn = html;
      if (focus) $('cast').querySelector(`[data-id="${CSS.escape(focus)}"]`)?.focus();
    }
    $('profileHint').textContent = !list.length ? 'A profile is a host and a voice under one name. Make one, and it is here to switch to.'
      : changed ? `Reset puts ${now.name} back as saved. To keep your changes: Edit, then Save.` : 'Sets the host and the voice. Change them for a line in the Voice and Host tabs.';
    $('profileEdit').textContent = now ? `Edit ${now.name}…` : 'Edit…';
    const off = studio.busy || !!$('boot'); // while the page starts, the voices are not known yet
    $('profileNew').disabled = off; $('profileEdit').disabled = off || !now;
  }
  async function wear(p) {
    note('profileNote', '');
    const { face, missing } = await studio.wear(p);
    if (missing) note('profileNote', `The voice of ${p.name} (${missing}) is not installed, so SAM stands in.`);
    if (face && find(p.id) && face !== find(p.id).face) keep([{ ...find(p.id), face }]); // the drawing has changed since
  }
  $('cast').onclick = e => { const p = find(e.target.closest('button[data-id]')?.dataset.id); if (p && !$('boot')) wear(p); };

  /* ---------------- the window ---------------- */
  const box = $('profileBox');
  let draft = null;  // settings as the page's, with this profile's host and voice; svg: its own drawing, if any
  let id = '', face = '', turn = 0;
  const say = text => note('p-note', text);

  /** The menu of hosts, and the one picked on the monitor. */
  async function showHost() {
    const mine = ++turn, look = draft;
    $('p-avatar').innerHTML = studio.hosts.map(h => `<option value="${esc(h.file)}">${esc(h.name)}</option>`).join('') + (draft.svg ? '<option value="__custom">Your SVG</option>' : '');
    $('p-avatar').value = draft.avatar;
    try {
      const got = await studio.tryOn(partOf(draft, draft.svg), () => mine === turn && look === draft);
      if (got) face = got;
      return true;
    } catch (e) {
      if (mine === turn) { face = ''; say(`That host could not be loaded: ${e.message}`); }
      return false;
    }
  }
  function open(p) {
    if (studio.busy || box.open) return;
    const part = studio.part();
    draft = studio.copy(); draft.svg = part.svg || studio.ownSvg || '';
    id = p?.id || newId(); face = '';
    $('profileTitle').textContent = p ? 'Edit profile' : 'New profile';
    $('p-name').value = p?.name || '';
    $('profileDelete').hidden = !p;
    say(p && !sameAs(p, part) ? 'With the changes you made in the tabs. Save keeps them.' : '');
    $('p-voice').innerHTML = $('voice').innerHTML;
    studio.showVoice(draft, 'p-');
    box.showModal();
    studio.dress(draft, $('p-screen'));
    showHost();
    $('p-name').focus();
  }
  /** However it closes: the monitor goes back to the page's own settings. */
  box.onclose = () => { turn++; draft = null; studio.undress(); sync(); };
  $('profileNew').onclick = () => open(null);
  $('profileEdit').onclick = () => open(find(studio.settings.profile));
  $('profileCancel').onclick = () => box.close();
  studio.wireVoice(() => draft, () => studio.showVoice(draft, 'p-'), 'p-');

  $('p-avatar').onchange = e => { draft.avatar = e.target.value; say(''); showHost(); };
  async function takeSvg(file) {
    if (!file) return;
    const before = { avatar: draft.avatar, svg: draft.svg }, look = draft;
    const svg = await file.text();
    if (look !== draft) return; // closed meanwhile
    Object.assign(draft, { svg, avatar: '__custom' }); say('');
    if (await showHost() || look !== draft) return;
    const problem = $('p-note').textContent;
    Object.assign(draft, before); await showHost(); say(problem);
  }
  $('p-load').onclick = () => $('p-file').click();
  $('p-file').onchange = e => { takeSvg(e.target.files[0]); e.target.value = ''; };
  box.ondragover = e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); };
  box.ondrop = e => { e.preventDefault(); takeSvg(studio.svgIn(e)); };

  $('p-hear').onclick = async () => {
    if (studio.busy) { studio.finish(); return; } // it says Stop
    const look = draft, name = $('p-name').value.trim(), button = $('p-hear');
    say(''); button.disabled = true; button.textContent = 'Getting ready…';
    try {
      await studio.hear(`Good evening. I am ${name || 'nobody yet'}, and *this* is Unit 404 broadcast.`, look, () => look === draft,
        () => { button.disabled = false; button.textContent = '■ Stop'; });
    } catch (e) { console.error(e); if (look === draft) say(`The host choked on that line: ${e.message}`); }
    button.disabled = false; button.textContent = '▶ Hear it';
  };

  $('profileForm').onsubmit = async e => {
    e.preventDefault();
    const name = $('p-name').value.trim();
    if (!name) { say('Give it a name first.'); $('p-name').focus(); return; }
    const p = { id, name, face, ...partOf(draft, draft.svg) }, kept = keep([p]);
    box.close();
    await wear(p);
    if (!await kept) note('profileNote', `This browser would not store ${name}: it is gone when you close the page.`);
  };
  $('profileDelete').onclick = async () => {
    $('profileDelete').hidden = true;
    const gone = await keep([], [id]);
    studio.dropped(id);
    say(gone ? 'Deleted. Save brings it back.' : 'This browser would not delete it for good.');
    $('profileTitle').textContent = 'New profile';
  };

  return {
    sync, find, wear,
    get list() { return list; },
    /** The profile these settings are, if any. */
    match: part => list.find(p => sameAs(p, part)),
    /** The id of the profile in use while nothing of it is overridden, or ''. */
    intact: () => { const p = find(studio.settings.profile); return p && sameAs(p, studio.part()) ? p.id : ''; },
  };
}
