// SVG -> rig. Finds parts by naming convention (docs/RIGGING.md), guesses what's missing,
// and rasterizes every part to its own bitmap so the renderer can transform them freely.

const SKIP = 'defs,clipPath,mask,symbol,pattern,marker,linearGradient,radialGradient,filter,style,title,desc,metadata,script';
const SHAPES = 'path,circle,ellipse,rect,polygon,polyline,line,image,use,text';
const norm = s => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

// role -> accepted names (after norm()). "l"/"left" means the LEFT SIDE OF THE IMAGE.
const ROLE_NAMES = {
  head: ['head'],
  body: ['body', 'torso', 'shoulders'],
  backdrop: ['backdrop', 'background', 'bg'],
  neck: ['neck', 'neckpivot', 'pivot'],
  eyeL: ['eyel', 'lefteye', 'eyeleft', 'leye'],
  eyeR: ['eyer', 'righteye', 'eyeright', 'reye'],
  browL: ['browl', 'leftbrow', 'browleft', 'eyebrowl', 'lefteyebrow', 'eyebrowleft'],
  browR: ['browr', 'rightbrow', 'browright', 'eyebrowr', 'righteyebrow', 'eyebrowright'],
  mouth: ['mouth'],
  eyesX: ['eyesx', 'eyesglitch', 'glitcheyes', 'deadeyes', 'xeyes'],
  spark: ['spark', 'sparks', 'sparkpoint'],
};
const ALIAS = {};
for (const r in ROLE_NAMES) for (const a of ROLE_NAMES[r]) ALIAS[a] = r;

// Mouth shape keys: our 7 visemes, plus Preston Blair / Rhubarb letters A–H and X.
const MOUTH_KEYS = ['closed', 'rest', 'mid', 'wide', 'round', 'open', 'teeth', 'fv', 'o', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'x'];
const PREFER = {
  closed: ['closed', 'rest', 'a', 'x'],
  teeth: ['teeth', 'b', 'mid', 'c'],
  mid: ['mid', 'c', 'h', 'b', 'rest'],
  wide: ['wide', 'c', 'mid', 'b'],
  open: ['open', 'd', 'c', 'mid'],
  round: ['round', 'o', 'e', 'f', 'mid'],
  fv: ['fv', 'g', 'teeth', 'b', 'closed', 'a'],
};
export const ROLE_IDS = { head: 'head', body: 'body', eyeL: 'eye-l', eyeR: 'eye-r', mouth: 'mouth', browL: 'brow-l', browR: 'brow-r', neck: 'neck' };

function roleOf(el) {
  for (const raw of [el.getAttribute('data-role'), el.id, el.getAttribute('inkscape:label')]) {
    const n = norm(raw);
    if (!n) continue;
    if (ALIAS[n]) return { role: ALIAS[n] };
    if (n.startsWith('mouth') && MOUTH_KEYS.includes(n.slice(5))) return { role: 'mouthShape', key: n.slice(5) };
  }
  return null;
}
const isWobble = el => el.hasAttribute('data-wobble') || /^(antenna|wobble|spring)/.test(norm(el.id));

// User SVGs are untrusted: strip anything that could run code before it touches the DOM.
function sanitize(root) {
  root.querySelectorAll('script,foreignObject,iframe,object,embed').forEach(n => n.remove());
  for (const el of [root, ...root.querySelectorAll('*')]) {
    for (const a of [...el.attributes]) {
      const n = a.name.toLowerCase();
      if (n.startsWith('on')) el.removeAttribute(a.name);
      else if ((n === 'href' || n === 'xlink:href') && !/^(#|data:image\/)/i.test(a.value.trim())) el.removeAttribute(a.name);
    }
  }
}

function parseViewBox(svg) {
  const vb = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
  if (vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0) return { x: vb[0], y: vb[1], w: vb[2], h: vb[3] };
  const w = parseFloat(svg.getAttribute('width')) || 512, h = parseFloat(svg.getAttribute('height')) || 512;
  return { x: 0, y: 0, w, h };
}

const union = boxes => {
  const b = boxes.filter(Boolean);
  if (!b.length) return null;
  const x0 = Math.min(...b.map(r => r.x)), y0 = Math.min(...b.map(r => r.y));
  const x1 = Math.max(...b.map(r => r.x + r.w)), y1 = Math.max(...b.map(r => r.y + r.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
};
const center = b => [b.x + b.w / 2, b.y + b.h / 2];
const area = b => b.w * b.h;
const inside = (pt, b, m = 0) => pt[0] >= b.x - m && pt[0] <= b.x + b.w + m && pt[1] >= b.y - m && pt[1] <= b.y + b.h + m;

/**
 * Load an SVG string into a rig.
 * Returns { vb, fit, parts, head, mouthMode, mouthMap, report, svg, serialize() }.
 */
export async function loadRig(text, { stageW = 1280, stageH = 720 } = {}) {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const src = doc.documentElement;
  if (doc.querySelector('parsererror') || src.nodeName.toLowerCase() !== 'svg') throw new Error('That file is not a valid SVG.');
  sanitize(src);

  // Mount offscreen at 1 px per user unit so getBoundingClientRect gives root-space boxes.
  let holder = document.getElementById('u404-measure');
  if (!holder) {
    holder = document.createElement('div');
    holder.id = 'u404-measure';
    holder.style.cssText = 'position:fixed;left:-200000px;top:0;visibility:hidden;pointer-events:none;';
    document.body.appendChild(holder);
  }
  holder.textContent = '';
  const svg = document.importNode(src, true);
  const vb = parseViewBox(svg);
  const orig = { width: svg.getAttribute('width'), height: svg.getAttribute('height'), viewBox: svg.getAttribute('viewBox') };
  svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
  svg.setAttribute('width', vb.w);
  svg.setAttribute('height', vb.h);
  holder.appendChild(svg);
  const sr = svg.getBoundingClientRect();
  const kx = vb.w / (sr.width || vb.w), ky = vb.h / (sr.height || vb.h);
  const bbox = el => {
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) return null;
    return { x: (r.left - sr.left) * kx + vb.x, y: (r.top - sr.top) * ky + vb.y, w: r.width * kx, h: r.height * ky };
  };
  const boxOf = els => union(els.map(bbox));

  // Tag every element with its document-order index; z-order and clone lookup use it.
  const all = [...svg.querySelectorAll('*')].filter(el => !el.closest(SKIP));
  all.forEach((el, i) => el.setAttribute('data-u404', i));
  const idx = el => +el.getAttribute('data-u404');

  // 1) named parts
  const found = {}, mouthShapes = {}, wobbles = [];
  for (const el of all) {
    const r = roleOf(el);
    if (r && r.role === 'mouthShape') { if (!mouthShapes[r.key]) mouthShapes[r.key] = el; }
    else if (r && !found[r.role]) found[r.role] = { els: [el], how: 'named' };
    if (isWobble(el)) wobbles.push(el);
  }

  // 2) guesses for what's missing
  const leafs = [...svg.querySelectorAll(SHAPES)].filter(el => !el.closest(SKIP)).map(el => ({ el, b: bbox(el) })).filter(l => l.b && area(l.b) > 0);
  const vbArea = vb.w * vb.h;
  const claimed = () => Object.values(found).flatMap(f => f.els).concat(Object.values(mouthShapes));
  const isClaimed = el => claimed().some(c => c === el || c.contains(el) || el.contains(c));
  const topLevel = [...svg.children].filter(el => !el.matches(SKIP));

  if (!found.backdrop) {
    const bd = topLevel.filter(el => el.matches(SHAPES) && bbox(el) && area(bbox(el)) > 0.85 * vbArea);
    if (bd.length) found.backdrop = { els: bd, how: 'guessed' };
  }
  if (!found.body) {
    const body = topLevel.filter(el => {
      const b = bbox(el);
      return b && !isClaimed(el) && b.y > vb.y + 0.55 * vb.h && b.w > 0.4 * vb.w;
    });
    if (body.length) found.body = { els: body, how: 'guessed' };
  }
  const notStatic = l => !(found.body && found.body.els.some(e => e.contains(l.el))) && !(found.backdrop && found.backdrop.els.some(e => e.contains(l.el)));
  const headBox = found.head ? boxOf(found.head.els) : union(leafs.filter(notStatic).map(l => l.b)) || vb;
  const headArea = area(headBox), headCx = headBox.x + headBox.w / 2;

  // Grow a guessed feature to include its pupils / highlights / teeth.
  const expand = (el, avoid = []) => {
    const b = bbox(el), m = Math.max(b.w, b.h) * 0.3;
    const p = el.parentElement;
    if (p && p !== svg && p.tagName.toLowerCase() === 'g' && !avoid.some(a => p.contains(a))) {
      const kids = [...p.querySelectorAll(SHAPES)];
      if (kids.every(k => { const kb = bbox(k); return !kb || inside(center(kb), b, m); })) return [p];
    }
    const extra = leafs.filter(l => l.el !== el && idx(l.el) > idx(el) && area(l.b) < area(b) && inside(center(l.b), b) && !avoid.includes(l.el)).map(l => l.el);
    return [el, ...extra];
  };

  let eyeMidY = null;
  if (!found.eyeL || !found.eyeR) {
    const cand = leafs.filter(l => notStatic(l) && !isClaimed(l.el)
      && inside(center(l.b), headBox)
      && area(l.b) > 0.0008 * headArea && area(l.b) < 0.09 * headArea
      && center(l.b)[1] < headBox.y + 0.7 * headBox.h);
    let best = null;
    for (let i = 0; i < cand.length; i++) for (let j = i + 1; j < cand.length; j++) {
      const A = cand[i].b, B = cand[j].b, ra = area(A) / area(B);
      if (ra > 1.7 || ra < 1 / 1.7) continue;
      const [ax, ay] = center(A), [bx, by] = center(B), avgW = (A.w + B.w) / 2, avgH = (A.h + B.h) / 2;
      if (Math.abs(ay - by) > 0.35 * avgH || Math.abs(ax - bx) < 1.1 * avgW) continue;
      const sym = 1 - Math.min(1, Math.abs((ax + bx) / 2 - headCx) / (0.25 * headBox.w));
      const score = Math.sqrt(area(A) * area(B)) * sym * (1 - Math.min(1, Math.abs(ay - by) / avgH));
      if (score > 0 && (!best || score > best.score)) best = { score, l: ax < bx ? cand[i] : cand[j], r: ax < bx ? cand[j] : cand[i] };
    }
    if (best) {
      if (!found.eyeL) found.eyeL = { els: expand(best.l.el, [best.r.el]), how: 'guessed' };
      if (!found.eyeR) found.eyeR = { els: expand(best.r.el, [best.l.el]), how: 'guessed' };
    }
  }
  if (found.eyeL && found.eyeR) eyeMidY = (center(boxOf(found.eyeL.els))[1] + center(boxOf(found.eyeR.els))[1]) / 2;

  const haveMouthSet = Object.keys(mouthShapes).length >= 2;
  if (!found.mouth && !haveMouthSet) {
    const axisX = found.eyeL && found.eyeR ? (center(boxOf(found.eyeL.els))[0] + center(boxOf(found.eyeR.els))[0]) / 2 : headCx;
    const minY = eyeMidY != null ? eyeMidY + 0.12 * headBox.h : headBox.y + 0.5 * headBox.h;
    const cand = leafs.filter(l => notStatic(l) && !isClaimed(l.el)
      && inside(center(l.b), headBox) && center(l.b)[1] > minY
      && Math.abs(center(l.b)[0] - axisX) < 0.2 * headBox.w
      && area(l.b) > 0.0008 * headArea && area(l.b) < 0.2 * headArea && l.b.w >= 0.5 * l.b.h);
    let best = null;
    for (const l of cand) {
      // centered, and close under the eyes (so a neck or collar doesn't win)
      const score = Math.sqrt(area(l.b)) * (1 - Math.abs(center(l.b)[0] - axisX) / (0.2 * headBox.w)) * Math.max(0.1, 1 - (center(l.b)[1] - minY) / headBox.h);
      if (!best || score > best.score) best = { score, l };
    }
    if (best) found.mouth = { els: expand(best.l.el), how: 'guessed' };
  }

  // 3) parts
  const parts = [];
  const add = (role, els, extra = {}) => { const p = { role, els, z: Math.min(...els.map(idx)), ...extra }; parts.push(p); return p; };
  for (const r of ['backdrop', 'body', 'head', 'eyeL', 'eyeR', 'browL', 'browR', 'mouth', 'eyesX']) if (found[r]) add(r, found[r].els, { how: found[r].how });
  const shapeParts = {};
  for (const k in mouthShapes) shapeParts[k] = add('mouthShape', [mouthShapes[k]], { key: k });
  for (const el of wobbles) if (!parts.some(p => p.els.includes(el))) add('wobble', [el]);

  const inPart = el => parts.some(p => p.els.some(e => e === el || e.contains(el)));
  const baseLeaf = all.find(el => el.matches(SHAPES) && !inPart(el));
  const base = { role: 'base', els: [svg], z: baseLeaf ? idx(baseLeaf) : -1, isBase: true };
  parts.unshift(base);

  // The head is the named head part, or else the unclaimed "base" content acts as the head.
  const head = parts.find(p => p.role === 'head') || base;
  head.isHead = true;

  // parents: nearest part whose elements contain ours; face parts fall back to the head
  for (const p of parts) {
    if (p.isBase) continue;
    let par = null, best = Infinity;
    for (const q of parts) {
      if (q === p || q.isBase) continue;
      if (q.els.some(e => e !== p.els[0] && e.contains(p.els[0]))) {
        const d = q.els[0].querySelectorAll('*').length;
        if (d < best) { best = d; par = q; }
      }
    }
    if (!par && !['head', 'body', 'backdrop'].includes(p.role) && p !== head) par = head;
    p.parent = par;
  }

  // boxes, pivots, depth
  const unclaimedLeafs = leafs.filter(l => !inPart(l.el));
  base.box = union(unclaimedLeafs.map(l => l.b)) || vb;
  for (const p of parts) if (!p.isBase) p.box = boxOf(p.els) || { x: vb.x, y: vb.y, w: 1, h: 1 };
  const neckBox = found.neck ? boxOf(found.neck.els) : null;
  const bodyPart = parts.find(p => p.role === 'body');
  const mouthBoxes = union([parts.find(p => p.role === 'mouth')?.box, ...Object.values(shapeParts).map(p => p.box)]);
  for (const p of parts) {
    const b = p.box;
    const dp = p.els[0].getAttribute && p.els[0].getAttribute('data-depth');
    if (p.isHead) p.pivot = neckBox ? center(neckBox) : bodyPart ? [b.x + b.w / 2, Math.min(b.y + b.h, bodyPart.box.y + bodyPart.box.h * 0.1)] : [b.x + b.w / 2, b.y + b.h];
    else if (p.role === 'body' || p.role === 'backdrop') p.pivot = [b.x + b.w / 2, b.y + b.h];
    else if (p.role === 'mouth' || p.role === 'mouthShape') p.pivot = center(mouthBoxes || b);
    else if (p.role === 'wobble') {
      const piv = (p.els[0].getAttribute('data-pivot') || 'bottom').trim();
      const xy = piv.split(/[\s,]+/).map(Number);
      p.pivot = xy.length === 2 && xy.every(Number.isFinite) ? xy
        : piv === 'top' ? [b.x + b.w / 2, b.y] : piv === 'center' ? center(b) : piv === 'left' ? [b.x, b.y + b.h / 2] : piv === 'right' ? [b.x + b.w, b.y + b.h / 2] : [b.x + b.w / 2, b.y + b.h];
      p.stiffness = parseFloat(p.els[0].getAttribute('data-wobble')) || 1;
    } else p.pivot = center(b);
    const def = { eyeL: 1, eyeR: 1, browL: 1, browR: 1, eyesX: 1, mouth: 0.9, mouthShape: p.parent && p.parent.role === 'mouth' ? 0 : 0.9, wobble: 0.25 }[p.role];
    p.depth = dp != null && dp !== '' && Number.isFinite(+dp) ? +dp : (def ?? (p.isHead || p.isBase ? 0 : 0.5));
  }

  // mouth mode + viseme map
  const keys = Object.keys(shapeParts);
  let mouthMode = 'none';
  const mouthMap = {};
  if (keys.length >= 2) {
    mouthMode = 'swap';
    for (const v in PREFER) {
      const k = PREFER[v].find(x => shapeParts[x]) || keys[0];
      mouthMap[v] = shapeParts[k];
    }
  } else if (found.mouth || keys.length === 1) mouthMode = 'scale';
  if (mouthMode === 'scale' && !found.mouth && keys.length === 1) { const p = shapeParts[keys[0]]; p.role = 'mouth'; }
  const sparkBox = found.spark ? boxOf(found.spark.els) : null;
  const hb = head.box;

  // 4) rasterize each part (with every other part's elements hidden)
  const fit = Math.min(stageW * 0.92 / vb.w, stageH / vb.h);
  const scale = Math.min(fit * 1.6, 2400 / Math.max(vb.w, vb.h));
  await Promise.all(parts.map(p => raster(svg, p, parts, scale, vb, idx)));
  holder.textContent = '';
  const live = svg; // kept detached; the wizard re-mounts a copy

  const report = {
    head: found.head ? found.head.how : 'base',
    eyes: found.eyeL && found.eyeR ? (found.eyeL.how === 'named' && found.eyeR.how === 'named' ? 'named' : 'guessed') : (found.eyeL || found.eyeR ? 'one' : 'missing'),
    mouth: mouthMode === 'swap' ? `swap set (${keys.length})` : found.mouth ? found.mouth.how : keys.length === 1 ? 'named' : 'missing',
    brows: found.browL || found.browR ? 'named' : 'missing',
    body: found.body ? found.body.how : 'missing',
    neck: found.neck ? 'named' : 'auto',
    eyesX: found.eyesX ? 'named' : 'missing',
    wobble: parts.filter(p => p.role === 'wobble').length,
  };

  const serialize = () => {
    const c = live.cloneNode(true);
    for (const el of [c, ...c.querySelectorAll('[data-u404]')]) el.removeAttribute('data-u404');
    for (const k in orig) { if (orig[k] == null) c.removeAttribute(k); else c.setAttribute(k, orig[k]); }
    let s = new XMLSerializer().serializeToString(c);
    if (!s.startsWith('<?xml')) s = '<?xml version="1.0" encoding="UTF-8"?>\n' + s;
    return s;
  };

  return {
    vb, fit, parts: parts.sort((a, b) => a.z - b.z), head, mouthMode, mouthMap, report, svg: live, idx,
    headBox: hb, spark: sparkBox ? center(sparkBox) : [hb.x + hb.w * 0.8, hb.y + hb.h * 0.15],
    serialize,
  };
}

async function raster(svg, part, parts, scale, vb, idx) {
  const c = svg.cloneNode(true);
  const q = el => (el === svg ? c : c.querySelector(`[data-u404="${idx(el)}"]`));
  const hide = el => { const n = q(el); if (n) n.style.visibility = 'hidden'; };
  if (part.isBase) {
    for (const p of parts) if (!p.isBase) p.els.forEach(hide);
  } else {
    c.style.visibility = 'hidden';
    for (const e of part.els) { const n = q(e); if (n) n.style.visibility = 'visible'; }
    for (const p of parts) {
      if (p === part || p.isBase) continue;
      for (const e of p.els) if (part.els.some(pe => pe !== e && pe.contains(e))) hide(e);
    }
  }
  const b = part.isBase ? vb : part.box;
  const pad = Math.max(4, 0.12 * Math.max(b.w, b.h));
  const box = part.isBase ? { x: vb.x - pad, y: vb.y - pad, w: vb.w + 2 * pad, h: vb.h + 2 * pad } : { x: b.x - pad, y: b.y - pad, w: b.w + 2 * pad, h: b.h + 2 * pad };
  const pw = Math.max(1, Math.round(box.w * scale)), ph = Math.max(1, Math.round(box.h * scale));
  c.setAttribute('viewBox', `${box.x} ${box.y} ${box.w} ${box.h}`);
  c.setAttribute('width', pw);
  c.setAttribute('height', ph);
  c.setAttribute('preserveAspectRatio', 'none');
  c.removeAttribute('style');
  if (!part.isBase) c.style.visibility = 'hidden';
  const xml = new XMLSerializer().serializeToString(c);
  const url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const cv = document.createElement('canvas');
    cv.width = pw; cv.height = ph;
    cv.getContext('2d').drawImage(img, 0, 0, pw, ph);
    part.img = cv;
  } catch (e) {
    part.img = null;
  } finally {
    URL.revokeObjectURL(url);
  }
  part.ib = box; // root-space rectangle the bitmap covers
}

/**
 * Wizard support: give `el` the conventional id for `role` (clearing it from any other element)
 * and return the new SVG text. For 'neck', pass a root-space point instead of an element.
 */
export function assignRole(rig, role, elOrPoint) {
  const svg = rig.svg, id = ROLE_IDS[role];
  const prev = svg.querySelector(`#${id}`);
  if (role === 'neck') {
    if (prev) prev.remove();
    const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    c.setAttribute('id', 'neck'); c.setAttribute('cx', elOrPoint[0].toFixed(2)); c.setAttribute('cy', elOrPoint[1].toFixed(2));
    c.setAttribute('r', '0.5'); c.setAttribute('fill', 'none');
    svg.appendChild(c);
  } else {
    if (prev && prev !== elOrPoint) prev.removeAttribute('id');
    elOrPoint.setAttribute('id', id);
  }
  return rig.serialize();
}

/** Pick a sensible element for `role` from a clicked leaf (climb to its feature group). */
export function resolvePick(rig, role, leaf) {
  const svg = rig.svg, vbArea = rig.vb.w * rig.vb.h;
  const boxArea = el => { const b = el.getBBox ? safeBBox(el) : null; return b ? b.width * b.height : 0; };
  let el = leaf;
  if (!el || el === svg) return null;
  if (role === 'head' || role === 'body') {
    // climb to the highest ancestor that isn't (nearly) the whole drawing
    while (el.parentElement && el.parentElement !== svg && boxArea(el.parentElement) < 0.85 * vbArea) el = el.parentElement;
    return el;
  }
  const a0 = boxArea(leaf) || 1;
  while (el.parentElement && el.parentElement !== svg && el.parentElement.tagName.toLowerCase() === 'g' && boxArea(el.parentElement) <= 3.5 * a0) el = el.parentElement;
  return el;
}
function safeBBox(el) { try { return el.getBBox(); } catch (e) { return null; } }
