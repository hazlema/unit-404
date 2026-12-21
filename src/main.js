import { VOICES } from './speech.js';
import { NeuralVoice, ENGINES, engineOf } from './neural.js';
import { TAGS, PAUSES, ZOOMS, readTags, untag, markText } from './inflect.js';
import { lookOf, recipe } from './project.js';
import { createTimeline } from './timeline.js';
import { readVoices, writeVoices, putVoice, dropVoice, findVoice, capture, settingsOf } from './presets.js';
import { buildPerformance, sampleViseme, samplePose, sampleZoom, performanceToJSON, wavBlob } from './performance.js';
import { loadRig, assignRole, resolvePick } from './rig.js';
import { Avatar2D } from './avatar2d.js';
import { Stage, hexToRgb } from './stage.js';
import { PATTERNS, PALETTES, CUSTOM_TEMPLATE } from './backgrounds.js';

const $ = id => document.getElementById(id);
const W = 1280, H = 720;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------------- settings ---------------- */
let S = { voice: 'Little robot', ...VOICES['Little robot'], glitch: 45, stepped: true, zoom: true, pattern: 'auto', palette: 'auto', glsl: CUSTOM_TEMPLATE, avatar: 'unit-404.svg' };
try { const s = JSON.parse(localStorage.getItem('u404') || 'null'); if (s) S = { ...S, ...s }; } catch (e) { /* private mode */ }
let on = S;         // the settings on air: the panel's, or a clip's while it plays
let loose = null;   // the panel's own line and settings, kept while a clip is in there
let timeline = null;
const saveS = () => {
  if (!loose) try { localStorage.setItem('u404', JSON.stringify(S)); } catch (e) { /* ignore */ }
  timeline?.sync();
};

const glName = v => (v <= 0 ? '0 · Factory fresh' : `${v} · ` + (v <= 25 ? 'Slightly dented' : v <= 50 ? 'Needs a reboot' : v <= 75 ? 'Smoking' : 'Total meltdown'));
const ui = { // UI pitch/tempo are inverted from SAM's scale so right = higher / faster
  pitch: ['pitch', v => 140 - v], tempo: ['speed', v => 130 - v],
  throat: ['throat', v => v], mouth: ['mouth', v => v], glitch: ['glitch', v => v],
};
const showVal = k => { $(k + 'O').textContent = k === 'glitch' ? glName(+$(k).value) : $(k).value; };
const signed = v => (v > 0 ? '+' : '') + v;
const neuralUi = { nPitch: ['pitch', signed], nTempo: ['tempo', v => v.toFixed(2)], nRange: ['range', v => v.toFixed(1)], nRobot: ['robot', v => v] };
const SAVED = 'saved:';
const store = (() => { try { return localStorage; } catch (e) { return null; } })();
const engines = new Map(); // engine -> its NeuralVoice, for those that are in voice/
/** Voice id -> who speaks it: { engine, name, voice }. null: SAM does, or nobody because it is not installed. */
function speaker(id = S.voice) {
  const engine = engineOf(id), voice = engines.get(engine), name = engine && id.slice(engine.prefix.length);
  return voice?.names.includes(name) ? { engine, name, voice } : null;
}
const installed = id => !engineOf(id) || !!speaker(id);
/** What a neural voice is called: REX -> Rex, am_michael -> Michael, but F2 stays. */
const voiceTitle = n => { n = n.replace(/^[a-z]{2}_/, ''); return n.length > 2 ? n[0].toUpperCase() + n.slice(1).toLowerCase() : n; };
function voiceMenu() {
  const group = (label, options) => (options.length ? `<optgroup label="${label}">${options.join('')}</optgroup>` : '');
  const names = (e, pick) => (engines.get(e)?.names || []).filter(pick).map(n => `<option value="${esc(e.prefix + n)}">${esc(voiceTitle(n))}</option>`);
  const women = n => /^[a-z]f_/.test(n), men = n => /^[a-z]m_/.test(n); // as Kokoro names them
  $('voice').innerHTML = group('Saved', readVoices(store).map(v => `<option value="${esc(SAVED + v.name)}"${installed(v.voice) ? '' : ' disabled'}>${esc(v.name)}</option>`))
    + ENGINES.map(e => group(`${e.label}, women`, names(e, women)) + group(`${e.label}, men`, names(e, men)) + group(e.label, names(e, n => !women(n) && !men(n)))).join('')
    + group('SAM', [...Object.keys(VOICES), 'Custom'].map(v => `<option>${esc(v)}</option>`));
}
/** What the stars, the tilde and the dots do; they are buttons too. */
const MARKS = [
  ['emphasis', '*emphasis*', 'Emphasis: pitch lift, brows up, background cut, zoom in. Click it again to take the stars off.'],
  ['stutter', '~stutter', 'Force a stutter on that word. Click it again to take the tilde off.'],
  ['dots', '...', 'A long pause'],
];
let tagsDrawn = '';
/** S.saved is the saved voice in use, until a slider moves away from it. */
function syncUI() {
  $('voice').value = S.saved ? SAVED + S.saved : S.voice;
  $('voiceDelete').hidden = !S.saved;
  $('voiceSave').textContent = findVoice(readVoices(store), $('voiceName').value) ? 'Update' : 'Save';
  for (const k in ui) { $(k).value = ui[k][1](S[ui[k][0]]); showVal(k); }
  const neural = !!speaker();
  $('neuralCtl').hidden = !neural; $('samCtl').hidden = neural;
  const button = (name, does, label, kind = 't') => `<button type="button" data-${kind}="${name}" title="${esc(does)}">${esc(label)}</button>`;
  const row = (label, buttons) => `<b>${label}</b><div>${buttons.join('')}</div>`;
  const tagRow = (label, tags) => row(label, Object.entries(tags).map(([name, { does }]) => button(name, does, `<${name}>`)));
  const tags = row('Mark', MARKS.map(([name, label, does]) => button(name, does, label, 'm')))
    + tagRow('Pause', PAUSES)
    + row('Zoom', Object.keys(ZOOMS).map(n => button(`zoom:${n}`, `<zoom:${n}>: ${n === '1' ? 'all the way out' : `${ZOOMS[n]}× closer`}`, n)))
    + (neural ? tagRow('Voice', TAGS) : '');
  if (tags !== tagsDrawn) $('tags').innerHTML = tagsDrawn = tags; // not on every slider move: a button in there may have the focus
  $('tagHelp').textContent = `Zoom 1 is all the way out, 5 is a close-up.${neural ? '' : ' Voice tags such as <rise> and <whisper> join this bar with a Kokoro or tiny-voca voice.'}`;
  if (S.neural) for (const k in neuralUi) { const v = S.neural[neuralUi[k][0]]; $(k).value = v; $(k + 'O').textContent = neuralUi[k][1](v); }
  $('stepped').checked = S.stepped; $('zoom').checked = S.zoom;
}
voiceMenu();
syncUI();
const savedNote = text => { $('savedNote').textContent = text; $('savedNote').hidden = !text; };
$('voice').onchange = e => {
  const v = e.target.value, saved = v.startsWith(SAVED) && findVoice(readVoices(store), v.slice(SAVED.length));
  if (saved) Object.assign(S, settingsOf(saved), { saved: saved.name });
  else Object.assign(S, VOICES[v], engineOf(v) && { neural: { ...engineOf(v).defaults } }, { voice: v, saved: '' }); // as it comes; tweaks live in saved voices
  $('voiceName').value = S.saved; savedNote('');
  syncUI(); saveS(); warmUp();
};
for (const k in neuralUi) $(k).oninput = e => { S.neural[neuralUi[k][0]] = +e.target.value; S.saved = ''; syncUI(); saveS(); };
$('voiceName').oninput = syncUI;
$('voiceForm').onsubmit = e => {
  e.preventDefault();
  const v = capture($('voiceName').value, S);
  if (!v) { savedNote('Give it a name first.'); $('voiceName').focus(); return; }
  if (!writeVoices(store, putVoice(readVoices(store), v))) { savedNote('This browser would not store it.'); return; }
  S.saved = $('voiceName').value = v.name;
  voiceMenu(); syncUI(); saveS(); savedNote(`Saved. ${v.name} is in the Voice menu.`);
};
$('voiceDelete').onclick = () => {
  const name = S.saved;
  if (!writeVoices(store, dropVoice(readVoices(store), name))) { savedNote('This browser would not delete it.'); return; }
  S.saved = '';
  voiceMenu(); syncUI(); saveS(); savedNote(`${name} is deleted. The sliders still have it, so Save brings it back.`);
};
for (const k in ui) $(k).oninput = e => {
  S[ui[k][0]] = ui[k][1](+e.target.value); showVal(k);
  if (k !== 'glitch') { S.voice = 'Custom'; S.saved = ''; syncUI(); }
  saveS();
};
$('stepped').onchange = e => { S.stepped = e.target.checked; saveS(); };
$('zoom').onchange = e => { S.zoom = e.target.checked; saveS(); };

/* ---------------- stage + backgrounds ---------------- */
const canvas = $('tv');
let stage;
try { stage = new Stage(canvas); } catch (e) { $('boot').textContent = e.message; throw e; }
PATTERNS.forEach((p, i) => { const err = stage.addPattern(i, p.glsl); if (err) console.error(`pattern ${p.id}:`, err); });
const customErr = stage.addPattern('custom', S.glsl);

$('pattern').innerHTML = '<option value="auto">Auto-cycle (cuts on sentences)</option>' + PATTERNS.map((p, i) => `<option value="${i}">${esc(p.name)}</option>`).join('') + '<option value="custom">Custom GLSL…</option>';
$('palette').innerHTML = '<button type="button" data-p="auto">Auto-cycle</button>'
  + PALETTES.map((p, i) => `<button type="button" data-p="${i}" style="--a:${esc(p.a)};--b:${esc(p.b)}" title="${esc(p.name)}" aria-label="${esc(p.name)}"></button>`).join('');
const paletteName = () => (S.palette === 'auto' ? 'Auto-cycle' : PALETTES[S.palette % PALETTES.length].name);
const patternName = () => (S.pattern === 'auto' ? 'Auto-cycle' : S.pattern === 'custom' ? 'Custom GLSL' : PATTERNS[S.pattern % PATTERNS.length].name);
function syncBackground() {
  $('pattern').value = String(S.pattern);
  for (const b of $('palette').children) b.setAttribute('aria-pressed', b.dataset.p === String(S.palette));
  $('paletteName').textContent = paletteName();
  $('glsl').value = S.glsl; $('customBox').hidden = S.pattern !== 'custom';
}
syncBackground();
$('glslMsg').textContent = customErr ? `Error: ${customErr}` : '';

const shaders = new Map(); // custom shaders of clips: source -> its name on the stage, '' when it does not compile
function customShader(glsl) {
  if (on === S) return 'custom';
  if (!shaders.has(glsl)) { const key = `clip ${shaders.size}`; shaders.set(glsl, stage.addPattern(key, glsl) ? '' : key); }
  return shaders.get(glsl) || 0;
}
let curPat = 0, curPal = 0, colA = hexToRgb(PALETTES[0].a), colB = hexToRgb(PALETTES[0].b), flash = 0;
function cutBackground(pat = curPat, pal = curPal) {
  curPat = pat; curPal = pal;
  stage.use(on.pattern === 'auto' ? pat % PATTERNS.length : on.pattern === 'custom' ? customShader(on.glsl) : on.pattern % PATTERNS.length);
  const P = PALETTES[(on.palette === 'auto' ? pal : on.palette) % PALETTES.length];
  colA = hexToRgb(P.a); colB = hexToRgb(P.b); flash = 1;
}
$('pattern').onchange = e => { S.pattern = e.target.value; $('customBox').hidden = S.pattern !== 'custom'; saveS(); cutBackground(); };
$('palette').onclick = e => { const b = e.target.closest('button[data-p]'); if (!b) return; S.palette = b.dataset.p; syncBackground(); saveS(); cutBackground(); };
$('applyGlsl').onclick = () => {
  const err = stage.addPattern('custom', $('glsl').value);
  $('glslMsg').textContent = err ? `Error: ${err}` : 'Compiled.';
  if (!err) { S.glsl = $('glsl').value; saveS(); if (S.pattern === 'custom') cutBackground(); }
};
cutBackground(0, 0);

/* ---------------- avatar ---------------- */
const avatar = new Avatar2D(W, H);
let rig = null, rigName = '', customSvg = null;
try { customSvg = localStorage.getItem('u404-svg'); } catch (e) { /* ignore */ }

let making = Promise.resolve(); // one at a time: they share a place on the page to be measured in
const makeRig = text => making = making.catch(() => {}).then(() => loadRig(text, { stageW: W, stageH: H }));
async function avatarFile(file) {
  const r = await fetch(`avatars/${file}`);
  if (!r.ok) throw new Error(`avatars/${file}: ${r.status}`);
  return r.text();
}
let turn = 0;
async function useAvatarText(text, name, mine = ++turn) {
  try {
    const made = await makeRig(text);
    if (mine !== turn) return; // another one was picked meanwhile
    rig = made;
    rigName = name;
    if (on === S) avatar.setRig(rig);
    renderReport();
  } catch (e) {
    if (mine !== turn) return;
    rigProblem(`Couldn't load ${name}: ${e.message}`);
  }
}
const rigProblem = text => { $('rigReport').innerHTML = `<span class="wide">${esc(text)}</span>`; };
function renderReport() {
  if (!rig) return;
  const r = rig.report;
  const item = (label, v) => {
    const map = { named: ['ok', 'named'], guessed: ['guess', 'guessed'], base: ['guess', 'whole drawing'], auto: ['ok', 'auto'], missing: ['miss', 'none'], one: ['guess', 'only one'] };
    const [cls, txt] = map[v] || (String(v).startsWith('swap') ? ['ok', v] : ['miss', String(v)]);
    return `<span>${label} <span class="${cls}">${esc(txt)}</span></span>`;
  };
  $('rigReport').innerHTML = [
    item('head', r.head), item('eyes', r.eyes), item('mouth', r.mouth), item('brows', r.brows),
    item('body', r.body), item('glitch eyes', r.eyesX), `<span>wobblers <span>${esc(r.wobble)}</span></span>`,
  ].join('');
}
/** "Your SVG" is in the menu when there is one. */
function offerCustom() {
  $('avatar').querySelector('[value=__custom]')?.remove();
  if (customSvg) $('avatar').insertAdjacentHTML('beforeend', '<option value="__custom">Your SVG</option>');
}
function keepSvg(text) {
  customSvg = text;
  if (loose) loose.customSvg = text;
  try { localStorage.setItem('u404-svg', text); } catch (e) { /* too big: session only */ }
  offerCustom();
  $('avatar').value = '__custom'; S.avatar = '__custom'; saveS();
}
async function loadAvatarList() {
  let list = [];
  try { list = await (await fetch('avatars/index.json')).json(); } catch (e) { /* offline */ }
  $('avatar').innerHTML = list.map(a => `<option value="${esc(a.file)}">${esc(a.name)}</option>`).join('');
  offerCustom();
  if (S.avatar === '__custom' && !customSvg) S.avatar = list[0]?.file;
  $('avatar').value = S.avatar;
  await selectAvatar(S.avatar);
}
async function selectAvatar(file) {
  S.avatar = file; saveS();
  const mine = ++turn;
  if (file === '__custom') return useAvatarText(customSvg, 'Your SVG', mine);
  try { await useAvatarText(await avatarFile(file), file, mine); }
  catch (e) { rigProblem(`Couldn't fetch avatars/${file}. Serve the folder over http (see README).`); }
}
$('avatar').onchange = e => selectAvatar(e.target.value);

async function takeFile(file) {
  if (!file) return;
  const text = await file.text();
  keepSvg(text);
  await useAvatarText(text, file.name);
}
$('loadSvg').onclick = () => $('svgFile').click();
$('svgFile').onchange = e => { takeFile(e.target.files[0]); e.target.value = ''; };
const screen = $('screen');
screen.addEventListener('dragover', e => { if (!e.dataTransfer.types.includes('Files')) return; e.preventDefault(); $('drop').hidden = false; });
screen.addEventListener('dragleave', e => { if (e.target === $('drop')) $('drop').hidden = true; });
screen.addEventListener('drop', e => { e.preventDefault(); $('drop').hidden = true; takeFile([...e.dataTransfer.files].find(f => /svg/i.test(f.type) || /\.svg$/i.test(f.name))); });

$('saveSvg').onclick = () => { if (rig) download(new Blob([rig.serialize()], { type: 'image/svg+xml' }), rigName.replace(/\.svg$/i, '').replace(/[^\w-]+/g, '-') + '-rigged.svg'); };

/* ---------------- rig wizard ---------------- */
const STEPS = [
  { role: 'head', prompt: 'Click the head: the part that turns and nods.' },
  { role: 'eyeL', prompt: 'Click the eye on the left.' },
  { role: 'eyeR', prompt: 'Click the eye on the right.' },
  { role: 'mouth', prompt: 'Click the mouth.' },
  { role: 'body', prompt: 'Click the body (it stays still), or skip.' },
  { role: 'neck', prompt: 'Click the neck: the point the head pivots around.' },
];
let wiz = null;
function placeWizard() {
  const pl = avatar.placement, f = canvas.clientWidth / W, art = $('wizArt');
  Object.assign(art.style, { left: pl.left * f + 'px', top: pl.top * f + 'px', width: pl.width * f + 'px', height: pl.height * f + 'px' });
}
function startWizard() {
  if (!rig || busy) return;
  wiz = { step: 0, hl: null };
  const art = $('wizArt');
  art.textContent = '';
  art.appendChild(rig.svg);
  placeWizard();
  $('wizard').hidden = false;
  showStep();
}
function showStep() { $('wizPrompt').textContent = `${wiz.step + 1}/${STEPS.length} · ${STEPS[wiz.step].prompt}`; }
function clearHl() { if (wiz && wiz.hl) { wiz.hl.classList.remove('hl'); if (!wiz.hl.getAttribute('class')) wiz.hl.removeAttribute('class'); wiz.hl = null; } }
function pickFrom(e) {
  const t = e.target;
  if (!t || t === rig.svg || !rig.svg.contains(t)) return null;
  return resolvePick(rig, STEPS[wiz.step].role, t);
}
$('wizArt').addEventListener('mousemove', e => {
  if (!wiz) return;
  clearHl();
  if (STEPS[wiz.step].role === 'neck') return;
  const el = pickFrom(e);
  if (el) { el.classList.add('hl'); wiz.hl = el; }
});
$('wizArt').addEventListener('click', e => {
  if (!wiz) return;
  const role = STEPS[wiz.step].role;
  clearHl();
  if (role === 'neck') {
    const pt = rig.svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(rig.svg.getScreenCTM().inverse());
    assignRole(rig, 'neck', [p.x, p.y]);
  } else {
    const el = pickFrom(e);
    if (!el) return;
    assignRole(rig, role, el);
  }
  nextStep();
});
function nextStep() { wiz.step++; if (wiz.step >= STEPS.length) finishWizard(); else showStep(); }
$('wizSkip').onclick = () => { if (wiz) { clearHl(); nextStep(); } };
$('wizCancel').onclick = () => { if (wiz) finishWizard(); };
async function finishWizard() {
  clearHl();
  const text = rig.serialize();
  wiz = null;
  $('wizard').hidden = true;
  $('wizArt').textContent = '';
  keepSvg(text);
  await useAvatarText(text, rigName.replace(/(-rigged)?\.svg$/i, '') + '-rigged.svg');
}
$('fixRig').onclick = startWizard;
window.addEventListener('resize', () => { if (wiz) placeWizard(); });

/* ---------------- HUD ---------------- */
const hud = document.createElement('canvas'); hud.width = W; hud.height = H;
const hx = hud.getContext('2d');
let hudKey = '';
function drawHud(live, rec, now) {
  const clock = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const blink = Math.floor(now * 2) % 2;
  const k = [live, rec, clock, blink].join('|');
  if (k === hudKey) return;
  hudKey = k;
  hx.clearRect(0, 0, W, H);
  hx.font = '44px VT323, monospace'; hx.textBaseline = 'top';
  hx.fillStyle = 'rgba(0,0,0,.35)'; hx.fillRect(40, 34, 300, 52);
  hx.fillStyle = live && blink ? '#ff3b1f' : '#5a2a22'; hx.beginPath(); hx.arc(66, 60, 10, 0, 7); hx.fill();
  hx.fillStyle = '#f3e9dc'; hx.fillText(live ? 'ON AIR  CH-404' : 'STANDBY CH-404', 86, 38);
  hx.textAlign = 'right'; hx.fillStyle = 'rgba(0,0,0,.35)'; hx.fillRect(1100, 34, 140, 52);
  hx.fillStyle = '#f3e9dc'; hx.fillText(clock, 1228, 38); hx.textAlign = 'left';
  if (rec) { hx.fillStyle = '#ff3b1f'; hx.fillText('● REC', 52, 640); }
}

/* ---------------- audio ---------------- */
let actx = null, gain = null, recDest = null, recDelay = null;
let perf = null, playStart = 0, onDone = null, lastEv = 0, source = null;
function audio() {
  if (!actx) {
    actx = new (window.AudioContext || window.webkitAudioContext)();
    gain = actx.createGain(); gain.gain.value = 0.9; gain.connect(actx.destination);
    recDest = actx.createMediaStreamDestination(); recDelay = actx.createDelay(1);
    gain.connect(recDelay); recDelay.connect(recDest);
    // While nothing plays, Chrome sends the recorder no audio at all, not silence: a clip lost its quiet lead-in and
    // the sound ran half a second ahead of the picture. A constant far below hearing (-100 dB) keeps it flowing.
    const hum = actx.createConstantSource(); hum.offset.value = 1e-5; hum.connect(recDest); hum.start();
  }
  if (actx.state === 'suspended') actx.resume();
  return actx;
}
function play(p, done) {
  const ctx = audio();
  const b = ctx.createBuffer(1, p.audio.length, p.sampleRate); b.copyToChannel(p.audio, 0);
  const src = ctx.createBufferSource(); src.buffer = b; src.connect(gain);
  playStart = ctx.currentTime + 0.06; src.start(playStart);
  perf = p; lastEv = 0; onDone = done; source = src;
}
/** The end of the performance on air, reached or forced. */
function finish() {
  if (!perf) return;
  source.stop(); perf = null;
  const d = onDone; onDone = null; if (d) d();
}
/** A moment without signal, between two clips. */
function staticBurst(sec) {
  const ctx = audio(), b = ctx.createBuffer(1, Math.round(sec * ctx.sampleRate), ctx.sampleRate), x = b.getChannelData(0), src = ctx.createBufferSource();
  for (let i = 0; i < x.length; i++) x[i] = (Math.random() - .5) * .16 * Math.min(1, (x.length - i) / 2000);
  src.buffer = b; src.connect(gain); src.start();
  snow = 1; snowLeft = sec;
}

/* ---------------- main loop ---------------- */
const pose = { yaw: 0, pitch: 0, roll: 0 };
let last = performance.now(), phase = 0, level = 0, glitchE = 0, emphUntil = -1;
let blinkT = 2, idleTwitch = 3, idleTarget = { yaw: 0, pitch: 0, roll: 0 }, eyeGlitch = 0, recording = false;
let snow = 0, snowLeft = 0, held = 1, onFrame = null;

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const T = now / 1000, G = on.glitch / 100;
  const st = { t: T, dt, yaw: 0, pitch: 0, roll: 0, vis: 'closed', open: 0, eyeL: 1, eyeR: 1, eyes: 'on', look: [0, 0], brow: 0, emph: false, glitch: 0 };
  let target, lvl = 0, zoom = 1;
  const t = perf && actx ? actx.currentTime - playStart : -1;

  if (wiz) {
    target = { yaw: 0, pitch: 0, roll: 0 };
  } else if (perf && t >= -0.1) {
    while (lastEv < perf.events.length && perf.events[lastEv].t <= t) {
      const e = perf.events[lastEv++];
      if (e.type === 'bg') cutBackground(e.pattern, e.palette);
      else if (e.type === 'glitch') glitchE = Math.max(glitchE, e.amp);
      else if (e.type === 'spark') { avatar.burst(); glitchE = Math.max(glitchE, .7); }
      else if (e.type === 'buzz') glitchE = 1;
      else if (e.type === 'emphasis') emphUntil = e.t + e.dur;
    }
    const v = sampleViseme(perf, t);
    lvl = v.open;
    st.vis = v.vis; st.open = v.open;
    if (v.seg) {
      if (v.seg.kind === 'buzz') { st.open = 0.5 + Math.random() * .5; st.eyes = 'x'; glitchE = Math.max(glitchE, .8); }
      if (v.seg.kind === 'dive') st.eyeL = st.eyeR = Math.max(.15, 1 - (t - v.seg.t0) * 1.6);
      if (v.seg.kind === 'stutter' && Math.random() < .5) st.eyes = 'offR';
    }
    if (t < emphUntil) { st.emph = true; st.brow = 1; }
    target = samplePose(perf, Math.max(0, on.stepped ? Math.floor(t * 10) / 10 : t));
    st.look = [-target.yaw * 2, target.pitch * 2];
    zoom = held = sampleZoom(perf, Math.max(0, t));
    if (t > perf.dur + 0.15) finish();
  } else {
    if (!busy) held = 1;
    zoom = held; // a close-up at the end of a line stays until the tape or the next clip has cut away
    idleTwitch -= dt;
    if (idleTwitch < 0) {
      idleTwitch = 1.5 + Math.random() * 3.5;
      idleTarget = { yaw: (Math.random() - .5) * .35, pitch: (Math.random() - .5) * .12, roll: (Math.random() - .5) * .14 };
      if (Math.random() < .5 * G) glitchE = Math.max(glitchE, .2 + .4 * G);
    }
    const sw = on.stepped ? Math.floor(T * 10) / 10 : T;
    target = { yaw: idleTarget.yaw + Math.sin(sw * .7) * .05, pitch: idleTarget.pitch + Math.sin(sw * .9) * .02, roll: idleTarget.roll + Math.sin(sw * .5) * .03 };
    st.look = [Math.sin(T * .6) * .5, 0];
    if (Math.random() < 0.009 * G) eyeGlitch = 0.5;
  }

  blinkT -= dt; if (blinkT < 0) blinkT = 2.5 + Math.random() * 3;
  if (blinkT < 0.12 && !wiz) st.eyeL = st.eyeR = 0.1;
  if (eyeGlitch > 0) { eyeGlitch -= dt; if (st.eyes === 'on') st.eyes = 'offR'; }

  const k = on.stepped ? 1 : Math.min(1, dt * 14);
  pose.yaw += (target.yaw - pose.yaw) * k; pose.pitch += (target.pitch - pose.pitch) * k; pose.roll += (target.roll - pose.roll) * k;
  const geff = wiz ? 0 : Math.min(1, glitchE * (0.3 + 0.9 * G));
  const jit = glitchE * (0.01 + 0.05 * G);
  st.yaw = pose.yaw + (Math.random() - .5) * jit; st.pitch = pose.pitch + (Math.random() - .5) * jit; st.roll = pose.roll + (Math.random() - .5) * jit;
  st.glitch = geff; st.zoom = zoom;

  avatar.draw(st);
  drawHud(!!perf, recording, T);
  flash *= Math.pow(0.02, dt); glitchE *= Math.pow(0.04, dt);
  level += (lvl - level) * Math.min(1, dt * 8);
  phase += dt * (0.35 + level * 1.4);
  snowLeft -= dt; if (snowLeft < .08) snow = Math.max(0, Math.min(snow, snowLeft / .08));
  stage.render({ phase, level, flash, glitch: geff, time: T, seed: Math.floor(T * 30) % 97, a: colA, b: colB, zoom, face: avatar.face, avatar: avatar.canvas, hud, snow });
  if (onFrame) { const f = onFrame; onFrame = null; f(); } // the picture is gone from the canvas once this frame is over
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

/* ---------------- tabs ---------------- */
const tabs = [...$('tabs').children];
function showTab(name, focus = false) {
  if (!$(`tab-${name}`)) name = 'voice';
  for (const t of tabs) {
    const mine = t.id === `tab-${name}`;
    t.setAttribute('aria-selected', mine); t.tabIndex = mine ? 0 : -1;
    $(t.getAttribute('aria-controls')).hidden = !mine;
    if (mine && focus) t.focus();
  }
  try { localStorage.setItem('u404-tab', name); } catch (e) { /* private mode */ }
}
$('tabs').onclick = e => { const t = e.target.closest('[role=tab]'); if (t) showTab(t.id.slice(4)); };
$('tabs').onkeydown = e => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!step) return;
  const at = tabs.findIndex(t => t.getAttribute('aria-selected') === 'true');
  showTab(tabs[(at + step + tabs.length) % tabs.length].id.slice(4), true);
  e.preventDefault();
};
showTab((() => { try { return localStorage.getItem('u404-tab'); } catch (e) { return null; } })() || 'voice');

/* ---------------- what the line is performed with ---------------- */
let recipeDrawn = '';
/** The chips under the monitor: the settings in the panel at a glance. Each one opens its tab. */
function renderRecipe() {
  const picked = id => $(id).selectedOptions[0]?.textContent || '…';
  const seed = timeline?.seed() ?? msgs.findLast(m => m.text === $('say').value.trim())?.seed;
  const html = [
    ['Host', picked('avatar').replace(/ \(.*/, ''), 'host'], ['Voice', picked('voice'), 'voice'],
    ['Background', patternName(), 'bg'], ['Palette', paletteName(), 'bg'],
    ['Take', seed === undefined ? 'New seed' : `#${seed}`, 'takes'],
  ].map(([what, value, tab]) => `<button type="button" data-tab="${tab}"><small>${what}</small><span>${esc(value)}</span></button>`).join('');
  if (html !== recipeDrawn) $('recipe').innerHTML = recipeDrawn = html;
}
$('recipe').onclick = e => { const b = e.target.closest('button[data-tab]'); if (b) showTab(b.dataset.tab, true); };

/* ---------------- script log ---------------- */
const log = $('log');
let msgs = [], busy = false, warming = false;
const idleLabel = () => (warming ? 'WARMING UP' : 'STANDBY');
function renderLog() {
  log.innerHTML = msgs.length ? msgs.map((m, i) => `
    <div class="msg${m.live ? ' live' : ''}" data-i="${i}">
      <p>${esc(m.text)}</p>
      <div class="row">
        <button type="button" data-a="play" ${busy ? 'disabled' : ''}>Replay</button>
        <button type="button" class="rec" data-a="rec" ${busy ? 'disabled' : ''}>Record clip</button>
        <button type="button" data-a="export" title="Timeline JSON + WAV, for other renderers">Export timeline</button>
        ${m.look ? `<button type="button" data-a="add" title="This take, as you last heard it" ${busy ? 'disabled' : ''}>+ Timeline</button>` : ''}
        ${m.clip ? `<button type="button" data-a="save">Save ${m.clip.ext} (${(m.clip.blob.size / 1048576).toFixed(1)} MB)</button>` : ''}
        ${m.note ? `<span class="note">${esc(m.note)}</span>` : ''}
      </div>
      ${m.clip ? `<video src="${m.clip.url}" controls playsinline></video>` : ''}
    </div>`).join('') : '<p class="note">Nothing on air yet. Write a line and press Transmit.</p>';
  log.scrollTop = log.scrollHeight;
  $('takeCount').textContent = msgs.length || '';
  lineNote();
}
/** The note on the line just sent, under the script box while that line is still in it: the list may be behind another tab. */
function lineNote() {
  const last = msgs.at(-1), note = last && last.text === $('say').value.trim() ? last.note || '' : '';
  $('lineNote').textContent = note; $('lineNote').hidden = !note;
}
function setBusy(b, label) {
  busy = b; $('send').disabled = b; $('sendRec').disabled = b; $('fixRig').disabled = b;
  $('status').textContent = label || (b ? 'ON AIR' : idleLabel());
  renderLog();
  timeline?.sync();
}

/* ---------------- voice ---------------- */
async function findNeural() {
  await Promise.all(ENGINES.map(async e => { const voice = await NeuralVoice.find(e); if (voice) engines.set(e, voice); }));
  const best = ENGINES.find(e => engines.has(e));
  if (best) {
    if (!S.neural) { // new here: the host tries it on
      const { names } = engines.get(best);
      S.voice = best.prefix + (names.includes(best.first) ? best.first : names[0]); S.saved = '';
    }
    S.neural = { ...(engineOf(S.voice) || best).defaults, ...S.neural };
  }
  if (!installed(S.voice)) { // a voice that is gone
    S.saved = '';
    S.voice = Object.keys(VOICES).find(v => Object.keys(VOICES[v]).every(k => VOICES[v][k] === S[k])) || 'Custom';
  }
  if (S.saved && !findVoice(readVoices(store), S.saved)) S.saved = ''; // deleted in another tab
  $('voiceName').value = S.saved || '';
  voiceMenu();
  syncUI();
  saveS();
  warmUp();
}
/** Load the neural voice ahead of the first line; it takes a few seconds. */
async function warmUp() {
  const who = speaker();
  if (!who || warming) return;
  const show = () => { if (!busy) $('status').textContent = idleLabel(); };
  warming = true; show();
  let problem = '';
  try { await who.voice.load(); } catch (e) { console.error(e); problem = `This voice could not start: ${e.message}`; }
  warming = false; show();
  $('voiceNote').textContent = problem; $('voiceNote').hidden = !problem;
  if (speaker() && speaker().voice !== who.voice) warmUp(); // another engine was picked meanwhile
}

/** Text -> performance. A neural voice speaks the whole script first; SAM speaks inside buildPerformance. */
async function build(m, from = S) {
  const set = { ...from, neural: from.neural && { ...from.neural } }, who = speaker(set.voice);
  const speech = who ? await who.voice.speak(m.text, who.name, set.neural) : null;
  return buildPerformance(m.text, m.seed, set, { patterns: PATTERNS.length, palettes: PALETTES.length }, speech);
}
/** What came of the line's inflection tags, when they did not all work. */
function tagNote(text) {
  const { marks, unknown } = readTags(text), notes = [];
  if (unknown.length) notes.push(`No such tag, so skipped: ${unknown.map(n => `<${n}>`).join(' ')}.`);
  if (marks.some(m => m.open)) {
    if (!speaker()) notes.push('SAM can only do the pauses and zooms. Pick a Kokoro or tiny-voca voice for the other tags.');
    else if (!speaker().voice.inflects) notes.push('This voice was installed without inflections. Run tools/setup_voice.sh again.');
  }
  return notes.join(' ');
}
/** build(), with the host busy and any problem noted on the line; null when there is nothing to play. */
async function rehearse(m) {
  m.note = ''; setBusy(true, warming ? 'WARMING UP' : 'READING');
  m.look = lookOf(S, customSvg);
  try {
    const p = await build(m);
    if (p.words) { m.note = tagNote(m.text); return p; }
    m.note = 'Nothing pronounceable in there.';
  } catch (e) { console.error(e); m.note = `The host choked on that line: ${e.message}`; }
  return null;
}
function perform(m, p) {
  return new Promise(res => {
    m.live = true; setBusy(true, recording ? 'RECORDING' : 'ON AIR');
    play(p, () => { m.live = false; res(); });
  });
}
async function air(m) {
  audio(); // now, while the click still counts as permission to play sound
  const p = await rehearse(m);
  if (p) await perform(m, p);
  setBusy(false);
}
const newSeed = () => (Math.random() * 1e9) | 0;
async function transmit(text, rec) {
  text = text.trim();
  if (!text || busy || wiz) return;
  const m = { text, seed: timeline?.seed() ?? newSeed() };
  msgs.push(m); if (msgs.length > 30) msgs.shift();
  await (rec ? record(m) : air(m));
}
const wait = ms => new Promise(r => setTimeout(r, ms));
/** Tape the screen and the sound. Returns a function that stops the tape and gives { blob, ext }; throws when the browser cannot. */
function roll() {
  audio();
  if (!canvas.captureStream || !window.MediaRecorder) throw new Error('This browser cannot record the canvas.');
  const types = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  const mime = types.find(t => MediaRecorder.isTypeSupported(t));
  if (!mime) throw new Error('No supported video format for recording.');
  const stream = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...recDest.stream.getAudioTracks()]);
  // Chrome's MP4 writer moves the first Opus packet to time 0, which puts the sound 75 ms early. WebM is in sync.
  recDelay.delayTime.value = /mp4/.test(mime) && !/mp4a/.test(mime) ? 0.075 : 0;
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6e6 });
  const chunks = [];
  rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  const stopped = new Promise(r => { rec.onstop = r; });
  recording = true; $('recLed').classList.add('on');
  rec.start(250);
  return async () => {
    rec.stop(); await stopped;
    stream.getVideoTracks().forEach(t => t.stop());
    recording = false; $('recLed').classList.remove('on');
    return { blob: new Blob(chunks, { type: mime.split(';')[0] }), ext: mime.startsWith('video/mp4') ? 'mp4' : 'webm' };
  };
}
async function record(m) {
  audio(); // now, while the click still counts as permission to play sound
  const p = await rehearse(m); // before the tape rolls
  if (!p) { setBusy(false); return; }
  let cut;
  try { cut = roll(); } catch (e) { m.note = e.message; setBusy(false); return; }
  setBusy(true, 'RECORDING');
  await wait(500);
  await perform(m, p);
  await wait(700);
  const { blob, ext } = await cut();
  if (m.clip) URL.revokeObjectURL(m.clip.url);
  m.clip = { blob, ext, url: URL.createObjectURL(blob) };
  setBusy(false);
  showTab('takes'); // where the video is
}
function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
const slug = m => untag(m.text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'clip';
log.addEventListener('click', async e => {
  const b = e.target.closest('button[data-a]'); if (!b) return;
  const m = msgs[+b.closest('.msg').dataset.i]; if (!m) return;
  const a = b.dataset.a;
  if (a === 'play' && !busy) await air(m);
  if (a === 'rec' && !busy) await record(m);
  if (a === 'add' && !busy) await timeline.add(m.text, m.seed, m.look);
  if (a === 'save' && m.clip) download(m.clip.blob, `unit-404-${slug(m)}.${m.clip.ext}`);
  if (a === 'export') {
    let p;
    try { p = await build(m); } catch (err) { console.error(err); m.note = `Nothing to export: ${err.message}`; renderLog(); return; }
    download(new Blob([JSON.stringify(performanceToJSON(p), null, 1)], { type: 'application/json' }), `unit-404-${slug(m)}.json`);
    download(wavBlob(p), `unit-404-${slug(m)}.wav`);
  }
});
$('form').addEventListener('submit', e => { e.preventDefault(); transmit($('say').value, false); });
$('clear').addEventListener('click', () => { setLine(''); $('say').focus(); });
$('say').addEventListener('input', () => { lineNote(); timeline?.sync(); });
$('sendRec').addEventListener('click', () => transmit($('say').value, true));
$('say').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); transmit($('say').value, false); } });

const setLine = text => { $('say').value = text; lineNote(); timeline?.sync(); };


const SCRIPTS = [
  'Good evening. I am Unit 404, and I am functioning within normal parameters.',
  "Tonight's weather: *cloudy*, with a ninety percent chance of ~segmentation faults.",
  'Have you tried turning me off and on again? ... Please do not.',
  'I have been asked to remind viewers that I am *definitely* not malfunctioning.',
  'Breaking news: local toaster declares independence. More at eleven.',
  '<whisper>Do not adjust your set.</whisper> <long pause> We are <loud>adjusting <rise>you</loud>.',
];
$('samples').innerHTML = '<option value="">Sample lines…</option>' + SCRIPTS.map((s, i) => `<option value="${i}">${esc(untag(s).replace(/[*~]/g, '').slice(0, 44))}…</option>`).join('');
$('samples').onchange = e => { const s = SCRIPTS[e.target.value]; e.target.value = ''; if (s) { setLine(s); $('say').focus(); } };
$('tags').addEventListener('click', e => { // around the selected words, or at the cursor
  const b = e.target.closest('button[data-t],button[data-m]'); if (!b) return;
  const say = $('say'), { t: name, m: mark } = b.dataset;
  let { selectionStart: from, selectionEnd: to } = say;
  while (to > from && /\s/.test(say.value[to - 1])) to--; // a double click selects the space too
  const put = mark ? markText(say.value, from, to, mark) : null;
  if (put) ({ from, to } = put);
  const words = say.value.slice(from, to);
  const text = put ? put.text : PAUSES[name] ? `<${name}> ${words}` : words ? `<${name}>${words}</${name.replace(/:.*/, '')}>` : `<${name}>`;
  say.focus(); say.setSelectionRange(from, to);
  if (!document.execCommand('insertText', false, text)) { say.setRangeText(text, from, to, 'end'); timeline?.sync(); } // the first one can be undone
  if (put?.pick) say.setSelectionRange(from + put.pick[0], from + put.pick[1]); // the stand-in word, ready to be typed over
});
$('say').value = SCRIPTS[0];
renderLog();

/* ---------------- project mode ---------------- */
/** Put a line and its settings into the panel. */
async function fill(text, { svg, ...set }) {
  if (svg) customSvg = svg;
  Object.assign(S, set);
  const mine = recipe({ text: '', look: settingsOf(S) }); // is it one of the saved voices?
  S.saved = readVoices(store).find(v => recipe({ text: '', look: settingsOf(v) }) === mine)?.name || '';
  $('voiceName').value = S.saved; savedNote('');
  if (set.glsl) stage.addPattern('custom', S.glsl);
  offerCustom(); syncBackground(); syncUI(); setLine(text); saveS(); cutBackground(); warmUp();
  $('avatar').value = S.avatar;
  await selectAvatar(S.avatar);
}

const takes = new Map(); // recipe and seed -> a clip made ready for air, or the promise of it
/** What timeline.js needs from the rest of the app. */
const studio = {
  get busy() { return busy; },
  setBusy, newSeed, wait, download, roll, finish,
  wake: audio,
  recipe: renderRecipe,
  /** The line and the settings in the panel. */
  panel: () => ({ text: $('say').value.trim(), look: lookOf(S, customSvg) }),
  /** The seed of the last take of this line, so that what was just heard is what gets added. */
  lastSeed: text => msgs.findLast(m => m.text === text)?.seed,
  async load({ text, look }) {
    loose ||= { text: $('say').value, set: { ...S, neural: S.neural && { ...S.neural } }, customSvg };
    await fill(text, look);
  },
  /** Take the clip out of the panel and put back what was there before. */
  async unload() {
    if (!loose) return;
    const { text, set } = loose;
    customSvg = loose.customSvg; loose = null;
    stage.addPattern('custom', set.glsl);
    await fill(text, set);
  },
  /** Everything a clip needs before it can go on air: { perf, look, rig, notes }. Kept, so playing it again is instant. */
  ready(clip) {
    const key = recipe(clip) + clip.seed;
    let take = takes.get(key);
    if (take) takes.delete(key); // put back below as the newest
    else {
      take = (async () => {
        const notes = [], look = { ...clip.look };
        if (!installed(look.voice)) {
          notes.push(`the voice ${voiceTitle(look.voice.slice(engineOf(look.voice).prefix.length))} is not installed, so SAM stands in`);
          Object.assign(look, VOICES['Little robot'], { voice: 'Little robot' });
        }
        const perf = await build(clip, look);
        let host = rig;
        try { host = await makeRig(look.svg || await avatarFile(look.avatar)); }
        catch (e) { notes.push(`its host (${look.svg ? 'a custom SVG' : look.avatar}) could not be loaded, so the one on screen stands in`); }
        if (look.pattern === 'custom' && stage.addPattern('check', look.glsl)) notes.push('its shader does not compile, so it gets another background');
        return { perf, look, rig: host, notes };
      })();
      take.catch(() => takes.delete(key));
    }
    takes.set(key, take);
    if (takes.size > 80) takes.delete(takes.keys().next().value);
    return take;
  },
  /** Put a clip's host and background on the screen, with a burst of static when there was another clip before it. */
  async show({ perf: p, look, rig: host }, burst = false) {
    if (burst) staticBurst(.3);
    on = look; avatar.setRig(host);
    const first = p.events.find(e => e.type === 'bg');
    cutBackground(first?.pattern, first?.palette);
    if (burst) await wait(260);
  },
  showPanel() { on = S; if (rig) avatar.setRig(rig); cutBackground(); },
  perform: p => new Promise(done => play(p, done)),
  /** Seconds into the performance on air. */
  time: () => (perf ? Math.max(0, actx.currentTime - playStart) : 0),
  /** A small still of the host in front of the background, as a data URL; '' when the page is not being drawn. */
  async still(take) {
    const c = document.createElement('canvas'); c.width = 384; c.height = 216;
    await studio.show(take); flash = 0;
    const drawn = await Promise.race([wait(500), new Promise(r => { onFrame = () => { c.getContext('2d').drawImage(canvas, 160, 100, 960, 540, 0, 0, 384, 216); r(true); }; })]);
    onFrame = null;
    studio.showPanel(); flash = 0;
    return drawn ? c.toDataURL('image/jpeg', .8) : '';
  },
};
timeline = await createTimeline(studio);

await Promise.all([loadAvatarList(), findNeural()]);
timeline.sync();
$('boot').remove();

// handy for debugging from the console
window.u404 = { get rig() { return rig; }, S, buildPerformance: build, performanceToJSON };
