import { VOICES } from './speech.js';
import { NeuralVoice, NEURAL_DEFAULTS } from './neural.js';
import { TAGS, PAUSES, readTags, untag } from './inflect.js';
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
const saveS = () => { try { localStorage.setItem('u404', JSON.stringify(S)); } catch (e) { /* ignore */ } };

const glName = v => (v <= 0 ? '0 · Factory fresh' : `${v} · ` + (v <= 25 ? 'Slightly dented' : v <= 50 ? 'Needs a reboot' : v <= 75 ? 'Smoking' : 'Total meltdown'));
const ui = { // UI pitch/tempo are inverted from SAM's scale so right = higher / faster
  pitch: ['pitch', v => 140 - v], tempo: ['speed', v => 130 - v],
  throat: ['throat', v => v], mouth: ['mouth', v => v], glitch: ['glitch', v => v],
};
const showVal = k => { $(k + 'O').textContent = k === 'glitch' ? glName(+$(k).value) : $(k).value; };
const signed = v => (v > 0 ? '+' : '') + v;
const neuralUi = { nPitch: ['pitch', signed], nTempo: ['tempo', v => v.toFixed(2)], nRange: ['range', v => v.toFixed(1)], nRobot: ['robot', v => v] };
const NEURAL = 'neural:', SAVED = 'saved:';
const store = (() => { try { return localStorage; } catch (e) { return null; } })();
let neural = null; // the tiny-voca voice in voice/, when there is one
const neuralName = () => (neural && S.voice.startsWith(NEURAL) ? S.voice.slice(NEURAL.length) : null);
const installed = voice => !voice.startsWith(NEURAL) || !!neural?.names.includes(voice.slice(NEURAL.length));
function voiceMenu() {
  const group = (label, options) => (options.length ? `<optgroup label="${label}">${options.join('')}</optgroup>` : '');
  const title = n => (n.length > 2 ? n[0] + n.slice(1).toLowerCase() : n); // REX -> Rex, but F2 stays
  $('voice').innerHTML = group('Saved', readVoices(store).map(v => `<option value="${esc(SAVED + v.name)}"${installed(v.voice) ? '' : ' disabled'}>${esc(v.name)}</option>`))
    + group('tiny-voca', (neural?.names || []).map(n => `<option value="${esc(NEURAL + n)}">${esc(title(n))}</option>`))
    + group('SAM', [...Object.keys(VOICES), 'Custom'].map(v => `<option>${esc(v)}</option>`));
}
/** S.saved is the saved voice in use, until a slider moves away from it. */
function syncUI() {
  $('voice').value = S.saved ? SAVED + S.saved : S.voice;
  $('voiceDelete').hidden = !S.saved;
  $('voiceSave').textContent = findVoice(readVoices(store), $('voiceName').value) ? 'Update' : 'Save';
  for (const k in ui) { $(k).value = ui[k][1](S[ui[k][0]]); showVal(k); }
  $('neuralCtl').hidden = !neuralName(); $('samCtl').hidden = !!neuralName();
  $('tags').innerHTML = Object.entries({ ...(neuralName() ? TAGS : {}), ...PAUSES })
    .map(([name, { does }]) => `<button type="button" data-t="${name}" title="${esc(does)}">${esc(`<${name}>`)}</button>`).join('');
  if (S.neural) for (const k in neuralUi) { const v = S.neural[neuralUi[k][0]]; $(k).value = v; $(k + 'O').textContent = neuralUi[k][1](v); }
  $('stepped').checked = S.stepped; $('zoom').checked = S.zoom;
}
voiceMenu();
syncUI();
const savedNote = text => { $('savedNote').textContent = text; $('savedNote').hidden = !text; };
$('voice').onchange = e => {
  const v = e.target.value, saved = v.startsWith(SAVED) && findVoice(readVoices(store), v.slice(SAVED.length));
  if (saved) Object.assign(S, settingsOf(saved), { saved: saved.name });
  else Object.assign(S, VOICES[v], v.startsWith(NEURAL) && { neural: { ...NEURAL_DEFAULTS } }, { voice: v, saved: '' }); // as it comes; tweaks live in saved voices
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
$('palette').innerHTML = '<option value="auto">Auto-cycle</option>' + PALETTES.map((p, i) => `<option value="${i}">${esc(p.name)}</option>`).join('');
$('pattern').value = String(S.pattern); $('palette').value = String(S.palette);
$('glsl').value = S.glsl;
$('glslMsg').textContent = customErr ? `Error: ${customErr}` : '';
$('customBox').hidden = S.pattern !== 'custom';

let curPat = 0, curPal = 0, colA = hexToRgb(PALETTES[0].a), colB = hexToRgb(PALETTES[0].b), flash = 0;
function cutBackground(pat = curPat, pal = curPal) {
  curPat = pat; curPal = pal;
  stage.use(S.pattern === 'auto' ? pat % PATTERNS.length : S.pattern === 'custom' ? 'custom' : +S.pattern);
  const P = PALETTES[S.palette === 'auto' ? pal % PALETTES.length : +S.palette];
  colA = hexToRgb(P.a); colB = hexToRgb(P.b); flash = 1;
}
$('pattern').onchange = e => { S.pattern = e.target.value; $('customBox').hidden = S.pattern !== 'custom'; saveS(); cutBackground(); };
$('palette').onchange = e => { S.palette = e.target.value; saveS(); cutBackground(); };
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

async function useAvatarText(text, name) {
  try {
    rig = await loadRig(text, { stageW: W, stageH: H });
    rigName = name;
    avatar.setRig(rig);
    renderReport();
  } catch (e) {
    $('rigReport').textContent = `Couldn't load ${name}: ${e.message}`;
  }
}
function renderReport() {
  if (!rig) return;
  const r = rig.report;
  const item = (label, v) => {
    const map = { named: ['ok', 'named'], guessed: ['guess', 'guessed'], base: ['guess', 'whole drawing'], auto: ['ok', 'auto'], missing: ['miss', 'none'], one: ['guess', 'only one'] };
    const [cls, txt] = map[v] || (String(v).startsWith('swap') ? ['ok', v] : ['miss', String(v)]);
    return `<b>${label}</b> <span class="${cls}">${esc(txt)}</span>`;
  };
  $('rigReport').innerHTML = [
    item('head', r.head), item('eyes', r.eyes), item('mouth', r.mouth), item('brows', r.brows),
    item('body', r.body), item('glitch eyes', r.eyesX), `<b>wobblers</b> ${r.wobble}`,
  ].join(' · ');
}
async function loadAvatarList() {
  let list = [];
  try { list = await (await fetch('avatars/index.json')).json(); } catch (e) { /* offline */ }
  $('avatar').innerHTML = list.map(a => `<option value="${esc(a.file)}">${esc(a.name)}</option>`).join('') + (customSvg ? '<option value="__custom">Your SVG</option>' : '');
  if (S.avatar === '__custom' && !customSvg) S.avatar = list[0]?.file;
  $('avatar').value = S.avatar;
  await selectAvatar(S.avatar);
}
async function selectAvatar(file) {
  S.avatar = file; saveS();
  if (file === '__custom') return useAvatarText(customSvg, 'Your SVG');
  try { await useAvatarText(await (await fetch(`avatars/${file}`)).text(), file); }
  catch (e) { $('rigReport').textContent = `Couldn't fetch avatars/${file}. Serve the folder over http (see README).`; }
}
$('avatar').onchange = e => selectAvatar(e.target.value);

async function takeFile(file) {
  if (!file) return;
  const text = await file.text();
  customSvg = text;
  try { localStorage.setItem('u404-svg', text); } catch (e) { /* too big: session only */ }
  if (![...$('avatar').options].some(o => o.value === '__custom')) $('avatar').insertAdjacentHTML('beforeend', '<option value="__custom">Your SVG</option>');
  $('avatar').value = '__custom'; S.avatar = '__custom'; saveS();
  await useAvatarText(text, file.name);
}
$('loadSvg').onclick = () => $('svgFile').click();
$('svgFile').onchange = e => { takeFile(e.target.files[0]); e.target.value = ''; };
const screen = $('screen');
screen.addEventListener('dragover', e => { e.preventDefault(); $('drop').hidden = false; });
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
  customSvg = text;
  try { localStorage.setItem('u404-svg', text); } catch (e) { /* ignore */ }
  if (![...$('avatar').options].some(o => o.value === '__custom')) $('avatar').insertAdjacentHTML('beforeend', '<option value="__custom">Your SVG</option>');
  $('avatar').value = '__custom'; S.avatar = '__custom'; saveS();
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
let perf = null, playStart = 0, onDone = null, lastEv = 0;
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
  perf = p; lastEv = 0; onDone = done;
}

/* ---------------- main loop ---------------- */
const pose = { yaw: 0, pitch: 0, roll: 0 };
let last = performance.now(), phase = 0, level = 0, glitchE = 0, emphUntil = -1;
let blinkT = 2, idleTwitch = 3, idleTarget = { yaw: 0, pitch: 0, roll: 0 }, eyeGlitch = 0, recording = false;

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const T = now / 1000, G = S.glitch / 100;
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
    target = samplePose(perf, Math.max(0, S.stepped ? Math.floor(t * 10) / 10 : t));
    st.look = [-target.yaw * 2, target.pitch * 2];
    if (S.zoom) zoom = sampleZoom(perf, t);
    if (t > perf.dur + 0.15) { perf = null; const d = onDone; onDone = null; if (d) d(); }
  } else {
    idleTwitch -= dt;
    if (idleTwitch < 0) {
      idleTwitch = 1.5 + Math.random() * 3.5;
      idleTarget = { yaw: (Math.random() - .5) * .35, pitch: (Math.random() - .5) * .12, roll: (Math.random() - .5) * .14 };
      if (Math.random() < .5 * G) glitchE = Math.max(glitchE, .2 + .4 * G);
    }
    const sw = S.stepped ? Math.floor(T * 10) / 10 : T;
    target = { yaw: idleTarget.yaw + Math.sin(sw * .7) * .05, pitch: idleTarget.pitch + Math.sin(sw * .9) * .02, roll: idleTarget.roll + Math.sin(sw * .5) * .03 };
    st.look = [Math.sin(T * .6) * .5, 0];
    if (Math.random() < 0.009 * G) eyeGlitch = 0.5;
  }

  blinkT -= dt; if (blinkT < 0) blinkT = 2.5 + Math.random() * 3;
  if (blinkT < 0.12 && !wiz) st.eyeL = st.eyeR = 0.1;
  if (eyeGlitch > 0) { eyeGlitch -= dt; if (st.eyes === 'on') st.eyes = 'offR'; }

  const k = S.stepped ? 1 : Math.min(1, dt * 14);
  pose.yaw += (target.yaw - pose.yaw) * k; pose.pitch += (target.pitch - pose.pitch) * k; pose.roll += (target.roll - pose.roll) * k;
  const geff = wiz ? 0 : Math.min(1, glitchE * (0.3 + 0.9 * G));
  const jit = glitchE * (0.01 + 0.05 * G);
  st.yaw = pose.yaw + (Math.random() - .5) * jit; st.pitch = pose.pitch + (Math.random() - .5) * jit; st.roll = pose.roll + (Math.random() - .5) * jit;
  st.glitch = geff;

  avatar.draw(st);
  drawHud(!!perf, recording, T);
  flash *= Math.pow(0.02, dt); glitchE *= Math.pow(0.04, dt);
  level += (lvl - level) * Math.min(1, dt * 8);
  phase += dt * (0.35 + level * 1.4);
  stage.render({ phase, level, flash, glitch: geff, time: T, seed: Math.floor(T * 30) % 97, a: colA, b: colB, zoom, face: avatar.face, avatar: avatar.canvas, hud });
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

/* ---------------- script log ---------------- */
const log = $('log');
let msgs = [], busy = false, warming = false;
const idleLabel = () => (warming ? 'WARMING UP' : 'STANDBY');
function renderLog() {
  log.innerHTML = msgs.length ? msgs.map((m, i) => `
    <div class="msg${m.live ? ' live' : ''}" data-i="${i}">
      <p>${esc(m.text)}</p>
      <div class="row">
        <button type="button" data-a="play" ${busy ? 'disabled' : ''}>▶ Replay</button>
        <button type="button" class="rec" data-a="rec" ${busy ? 'disabled' : ''}>● Record clip</button>
        <button type="button" data-a="export" title="Timeline JSON + WAV, for other renderers">Export timeline</button>
        ${m.clip ? `<button type="button" data-a="save">Save ${m.clip.ext} (${(m.clip.blob.size / 1048576).toFixed(1)} MB)</button>` : ''}
        ${m.note ? `<span class="note">${esc(m.note)}</span>` : ''}
      </div>
      ${m.clip ? `<video src="${m.clip.url}" controls playsinline></video>` : ''}
    </div>`).join('') : '<p class="note">Nothing on air yet. Type something below or pick a script.</p>';
  log.scrollTop = log.scrollHeight;
}
function setBusy(b, label) {
  busy = b; $('send').disabled = b; $('sendRec').disabled = b; $('fixRig').disabled = b;
  $('status').textContent = label || (b ? 'ON AIR' : idleLabel());
  renderLog();
}

/* ---------------- voice ---------------- */
async function findNeural() {
  neural = await NeuralVoice.find();
  if (neural) {
    if (!S.neural) { S.voice = NEURAL + neural.names[0]; S.saved = ''; } // new here: the host tries it on
    S.neural = { ...NEURAL_DEFAULTS, ...S.neural };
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
  if (!neuralName() || warming) return;
  const show = () => { if (!busy) $('status').textContent = idleLabel(); };
  warming = true; show();
  let problem = '';
  try { await neural.load(); } catch (e) { console.error(e); problem = `This voice could not start: ${e.message}`; }
  warming = false; show();
  $('voiceNote').textContent = problem; $('voiceNote').hidden = !problem;
}

/** Text -> performance. A neural voice speaks the whole script first; SAM speaks inside buildPerformance. */
async function build(m) {
  const set = { ...S, neural: S.neural && { ...S.neural } }, name = neuralName();
  const speech = name ? await neural.speak(m.text, name, set.neural) : null;
  return buildPerformance(m.text, m.seed, set, { patterns: PATTERNS.length, palettes: PALETTES.length }, speech);
}
/** What came of the line's inflection tags, when they did not all work. */
function tagNote(text) {
  const { marks, unknown } = readTags(text), notes = [];
  if (unknown.length) notes.push(`No such tag, so skipped: ${unknown.map(n => `<${n}>`).join(' ')}.`);
  if (marks.some(m => m.open)) {
    if (!neuralName()) notes.push('SAM can only do the pauses. Pick a tiny-voca voice for the other tags.');
    else if (!neural.inflects) notes.push('This voice was installed without inflections. Run tools/setup_voice.sh again.');
  }
  return notes.join(' ');
}
/** build(), with the host busy and any problem noted on the line; null when there is nothing to play. */
async function rehearse(m) {
  m.note = ''; setBusy(true, warming ? 'WARMING UP' : 'READING');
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
async function transmit(text, rec) {
  text = text.trim();
  if (!text || busy || wiz) return;
  const m = { text, seed: (Math.random() * 1e9) | 0 };
  msgs.push(m); if (msgs.length > 30) msgs.shift();
  await (rec ? record(m) : air(m));
}
const wait = ms => new Promise(r => setTimeout(r, ms));
async function record(m) {
  audio();
  if (!canvas.captureStream || !window.MediaRecorder) { m.note = 'This browser cannot record the canvas.'; setBusy(false); return; }
  const types = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
  const mime = types.find(t => MediaRecorder.isTypeSupported(t));
  if (!mime) { m.note = 'No supported video format for recording.'; setBusy(false); return; }
  const p = await rehearse(m); // before the tape rolls
  if (!p) { setBusy(false); return; }
  const stream = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...recDest.stream.getAudioTracks()]);
  // Chrome's MP4 writer moves the first Opus packet to time 0, which puts the sound 75 ms early. WebM is in sync.
  recDelay.delayTime.value = /mp4/.test(mime) && !/mp4a/.test(mime) ? 0.075 : 0;
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6e6 });
  const chunks = [];
  rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  const stopped = new Promise(r => { rec.onstop = r; });
  recording = true; $('recLed').classList.add('on'); setBusy(true, 'RECORDING');
  rec.start(250);
  await wait(500);
  await perform(m, p);
  await wait(700);
  rec.stop(); await stopped;
  stream.getVideoTracks().forEach(t => t.stop());
  recording = false; $('recLed').classList.remove('on');
  const ext = mime.startsWith('video/mp4') ? 'mp4' : 'webm';
  const blob = new Blob(chunks, { type: mime.split(';')[0] });
  if (m.clip) URL.revokeObjectURL(m.clip.url);
  m.clip = { blob, ext, url: URL.createObjectURL(blob) };
  setBusy(false);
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
  if (a === 'save' && m.clip) download(m.clip.blob, `unit-404-${slug(m)}.${m.clip.ext}`);
  if (a === 'export') {
    let p;
    try { p = await build(m); } catch (err) { console.error(err); m.note = `Nothing to export: ${err.message}`; renderLog(); return; }
    download(new Blob([JSON.stringify(performanceToJSON(p), null, 1)], { type: 'application/json' }), `unit-404-${slug(m)}.json`);
    download(wavBlob(p), `unit-404-${slug(m)}.wav`);
  }
});
$('form').addEventListener('submit', e => { e.preventDefault(); transmit($('say').value, false); });
$('clear').addEventListener('click', () => { $('say').value = ''; $('say').focus(); });
$('sendRec').addEventListener('click', () => transmit($('say').value, true));
$('say').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); transmit($('say').value, false); } });

const SCRIPTS = [
  'Good evening. I am Unit 404, and I am functioning within normal parameters.',
  "Tonight's weather: *cloudy*, with a ninety percent chance of ~segmentation faults.",
  'Have you tried turning me off and on again? ... Please do not.',
  'I have been asked to remind viewers that I am *definitely* not malfunctioning.',
  'Breaking news: local toaster declares independence. More at eleven.',
  '<whisper>Do not adjust your set.</whisper> <long pause> We are <loud>adjusting <rise>you</loud>.',
];
$('chips').innerHTML = SCRIPTS.map((s, i) => `<button type="button" data-s="${i}">${esc(untag(s).replace(/[*~]/g, '').slice(0, 28))}…</button>`).join('');
$('chips').addEventListener('click', e => { const b = e.target.closest('button[data-s]'); if (b) { $('say').value = SCRIPTS[+b.dataset.s]; $('say').focus(); } });
$('tags').addEventListener('click', e => { // around the selected words, or at the cursor
  const b = e.target.closest('button[data-t]'); if (!b) return;
  const say = $('say'), name = b.dataset.t;
  let { selectionStart: from, selectionEnd: to } = say;
  while (to > from && /\s/.test(say.value[to - 1])) to--; // a double click selects the space too
  const words = say.value.slice(from, to);
  say.focus(); say.setSelectionRange(from, to);
  const text = PAUSES[name] ? `<${name}> ${words}` : words ? `<${name}>${words}</${name}>` : `<${name}>`;
  if (!document.execCommand('insertText', false, text)) say.setRangeText(text, from, to, 'end'); // the first one can be undone
});
$('say').value = SCRIPTS[0];
renderLog();

await Promise.all([loadAvatarList(), findNeural()]);
$('boot').remove();

// handy for debugging from the console
window.u404 = { get rig() { return rig; }, S, buildPerformance: build, performanceToJSON };
