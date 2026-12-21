// 2D rig renderer: draws a rig (from rig.js) into a transparent canvas, driven by a pose state.
// Head turns are faked with 2.5D parallax: features with higher data-depth slide further.

const MOUTH_SCALE = { // [width, height] multipliers for single-shape mouths
  mid: [1, .55], wide: [1.2, .4], round: [.72, .8], open: [1, 1], teeth: [1.1, .35], fv: [1, .25],
};

export class Avatar2D {
  constructor(w = 1280, h = 720) {
    this.W = w; this.H = h;
    this.canvas = document.createElement('canvas');
    this.canvas.width = w; this.canvas.height = h;
    this.ctx = this.canvas.getContext('2d');
    this.rig = null;
    this.wob = new Map();     // part -> {a, v}
    this.desync = new Map();  // part -> {x, y, r, life}
    this.sparks = [];
    this.prevRoll = 0; this.prevYaw = 0;
  }

  setRig(rig) {
    this.rig = rig;
    const { vb, fit } = rig;
    this.s = fit;
    this.ox = (this.W - vb.w * fit) / 2 - vb.x * fit;
    this.oy = this.H - vb.h * fit - vb.y * fit;
    this.wob.clear(); this.desync.clear(); this.sparks = [];
  }

  /** root-space -> canvas pixels (used by the rig wizard overlay) */
  get placement() {
    const { vb } = this.rig;
    return { left: this.ox + vb.x * this.s, top: this.oy + vb.y * this.s, width: vb.w * this.s, height: vb.h * this.s };
  }

  /** Middle of the head, as fractions of the canvas: what the camera zooms in on. */
  get face() {
    if (!this.rig) return [.5, .5];
    const { x, y, w, h } = this.rig.headBox;
    return [(this.ox + (x + w / 2) * this.s) / this.W, (this.oy + (y + h / 2) * this.s) / this.H];
  }

  burst() {
    if (!this.rig) return;
    const [x, y] = this.rig.spark;
    const u = this.rig.headBox.w;
    for (let i = 0; i < 46; i++) {
      this.sparks.push({ x, y, vx: (Math.random() - .3) * u * 1.6, vy: -Math.random() * u * 1.5 + u * .2, life: .25 + Math.random() * .45 });
    }
  }

  /**
   * st: { t, dt, yaw, pitch, roll, vis, open, eyeL, eyeR, eyes:'on'|'x'|'offR'|'q', look:[x,y],
   *       brow (0..1), emph (bool), glitch (0..1), zoom (1 = none, around the face) }
   */
  draw(st) {
    const ctx = this.ctx, rig = this.rig;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.W, this.H);
    if (!rig) return;
    const hb = rig.headBox, dt = st.dt || 0.016;

    // secondary motion: wobble springs kicked by head movement
    const dRoll = (st.roll - this.prevRoll) / dt, dYaw = (st.yaw - this.prevYaw) / dt;
    this.prevRoll = st.roll; this.prevYaw = st.yaw;
    for (const p of rig.parts) {
      if (p.role !== 'wobble') continue;
      const w = this.wob.get(p) || { a: 0, v: 0 };
      const k = 140 * p.stiffness, c = 7;
      w.v += (-k * w.a - c * w.v - (dRoll + dYaw * 0.5) * 2.2) * dt;
      w.a = Math.max(-0.7, Math.min(0.7, w.a + w.v * dt));
      this.wob.set(p, w);
    }

    // malfunction: parts briefly slip out of place
    for (const [p, d] of this.desync) { d.life -= dt; if (d.life <= 0) this.desync.delete(p); }
    if (st.glitch > 0.35 && Math.random() < st.glitch * 0.22) {
      const pool = rig.parts.filter(p => !p.isBase && !['body', 'backdrop', 'mouthShape'].includes(p.role));
      const p = pool[Math.floor(Math.random() * pool.length)];
      if (p) this.desync.set(p, { x: (Math.random() - .5) * hb.w * 0.16 * st.glitch, y: (Math.random() - .5) * hb.h * 0.1 * st.glitch, r: (Math.random() - .5) * 0.3 * st.glitch, life: 0.06 + Math.random() * 0.16 });
    }

    // local transform per part
    const L = new Map();
    for (const p of rig.parts) L.set(p, this.local(p, st, hb));

    // Zoomed here and not in the finished picture: the parts are larger than the screen needs, so close-ups stay sharp.
    const z = st.zoom || 1, [fx, fy] = this.face;
    ctx.setTransform(this.s * z, 0, 0, this.s * z, this.ox * z + fx * this.W * (1 - z), this.oy * z + fy * this.H * (1 - z));
    for (const p of rig.parts) {
      if (!p.img || !this.visible(p, st)) continue;
      ctx.save();
      const chain = [];
      for (let q = p; q; q = q.parent) chain.unshift(q);
      if (!p.isHead && !p.parent && p.isBase === undefined) { /* static root part */ }
      for (const q of chain) apply(ctx, q, L.get(q));
      if (p.role === 'eyesX' || (st.eyes === 'x' && !rig.parts.some(x => x.role === 'eyesX') && /^eye/.test(p.role))) ctx.globalAlpha = 0.6 + Math.random() * 0.4;
      ctx.drawImage(p.img, p.ib.x, p.ib.y, p.ib.w, p.ib.h);
      ctx.restore();
    }

    // sparks (drawn in head space so they leave from the head)
    if (this.sparks.length) {
      ctx.save();
      apply(ctx, rig.head, L.get(rig.head));
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      const g = hb.w * 0.004 * 60;
      for (const s of this.sparks) {
        s.life -= dt; s.vy += g * 9 * dt;
        const x0 = s.x, y0 = s.y;
        s.x += s.vx * dt; s.y += s.vy * dt;
        ctx.strokeStyle = `rgba(255,${190 + Math.random() * 60 | 0},120,${Math.max(0, Math.min(1, s.life * 3))})`;
        ctx.lineWidth = hb.w * 0.008;
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(s.x, s.y); ctx.stroke();
      }
      this.sparks = this.sparks.filter(s => s.life > 0);
      ctx.restore();
    }
  }

  visible(p, st) {
    const rig = this.rig;
    if (p.role === 'mouthShape') {
      if (rig.mouthMode !== 'swap') return false;
      const v = st.open < 0.08 ? 'closed' : st.vis;
      return rig.mouthMap[v] === p;
    }
    const hasX = rig.parts.some(x => x.role === 'eyesX');
    if (p.role === 'eyesX') return st.eyes === 'x';
    if ((p.role === 'eyeL' || p.role === 'eyeR') && st.eyes === 'x') return hasX ? false : Math.random() < 0.5;
    if (p.role === 'eyeR' && st.eyes === 'offR') return false;
    return true;
  }

  local(p, st, hb) {
    const L = { tx: 0, ty: 0, rot: 0, sx: 1, sy: 1, sk: 0 };
    if (p.isHead) {
      L.rot = st.roll;
      L.tx = st.yaw * hb.w * 0.05;
      L.ty = st.pitch * hb.h * 0.10;
      L.sx = 1 - Math.min(0.25, Math.abs(st.yaw) * 0.10);
      L.sk = st.yaw * 0.10;
    } else if (p.role === 'body') {
      L.sy = 1 + Math.sin(st.t * 1.7) * 0.006;
    } else if (p.role !== 'backdrop' && !p.isBase) {
      // parallax relative to the parent
      L.tx = st.yaw * hb.w * 0.12 * p.depth;
      L.ty = st.pitch * hb.h * 0.10 * p.depth;
    }
    switch (p.role) {
      case 'eyeL': case 'eyeR':
        L.tx += st.look[0] * p.box.w * 0.12;
        L.ty += st.look[1] * p.box.h * 0.10;
        L.sy = p.role === 'eyeL' ? st.eyeL : st.eyeR;
        if (st.emph) { L.sx = 1.08; L.sy *= 1.08; }
        if (st.eyes === 'x' && !this.rig.parts.some(x => x.role === 'eyesX')) L.sy *= 0.4;
        break;
      case 'browL': case 'browR':
        L.ty -= st.brow * hb.h * 0.035;
        L.rot = (p.role === 'browL' ? -1 : 1) * st.brow * 0.12;
        break;
      case 'mouth':
        if (this.rig.mouthMode === 'scale') {
          if (st.vis === 'closed' || st.open < 0.08) { L.sy = 0.12; }
          else { const [w, h] = MOUTH_SCALE[st.vis] || MOUTH_SCALE.mid; L.sx = w; L.sy = 0.12 + h * Math.min(1, st.open * 1.2) * 0.95; }
        } else if (this.rig.mouthMode === 'swap') L.sy = 0.92 + 0.16 * st.open;
        break;
      case 'mouthShape':
        if (!p.parent || p.parent.role !== 'mouth') L.sy = 0.92 + 0.16 * st.open;
        break;
      case 'wobble': {
        const w = this.wob.get(p);
        if (w) L.rot += w.a;
        break;
      }
    }
    const d = this.desync.get(p);
    if (d) { L.tx += d.x; L.ty += d.y; L.rot += d.r; }
    return L;
  }
}

function apply(ctx, p, L) {
  if (!L) return;
  const [px, py] = p.pivot || [0, 0];
  ctx.translate(px + L.tx, py + L.ty);
  if (L.rot) ctx.rotate(L.rot);
  if (L.sk) ctx.transform(1, L.sk, 0, 1, 0, 0);
  if (L.sx !== 1 || L.sy !== 1) ctx.scale(L.sx, L.sy);
  ctx.translate(-px, -py);
}
