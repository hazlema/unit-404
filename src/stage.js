// WebGL stage: background shader -> avatar -> HUD -> CRT/glitch post pass. The camera zoom moves the first two.

const VS = `attribute vec2 a;varying vec2 vUv;void main(){vUv=a*.5+.5;gl_Position=vec4(a,0.,1.);}`;

const BG_HEAD = `precision highp float;
varying vec2 vUv;
uniform float uT, uLvl, uFlash;
uniform vec3 uA, uB;
uniform vec2 uRes;
uniform vec3 uCam;
float line(float v, float w) { float f = abs(fract(v) - .5); return smoothstep(w, w * .4, f); }
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
`;
const BG_MAIN = `
void main() {
  vec2 p = ((vUv - uCam.xy) / uCam.z + uCam.xy - .5) * vec2(uRes.x / uRes.y, 1.) * 2.;
  vec3 c = bg(p, uT, uLvl, uA, uB);
  c += uFlash * .6 * uB;
  gl_FragColor = vec4(c, 1.);
}`;
const BG_LINES = BG_HEAD.split('\n').length - 1;

const BLIT_FS = `precision highp float;varying vec2 vUv;uniform sampler2D uTex;uniform vec3 uCam;void main(){gl_FragColor=texture2D(uTex,(vUv-uCam.xy)/uCam.z+uCam.xy);}`;

const POST_FS = `precision highp float;
varying vec2 vUv;
uniform sampler2D uTex;
uniform float uT, uG, uSeed, uSnow;
float h(float n) { return fract(sin(n * 91.345 + uSeed) * 43758.5453); }
void main() {
  vec2 uv = vUv;
  float band = floor(uv.y * 28.), r = h(band + floor(uT * 24.));
  uv.x += (r - .5) * .09 * uG * step(.55, r);
  uv.x += sin(uv.y * 900. + uT * 40.) * .0012 * uG;
  float ca = .0016 + uG * .012;
  vec3 c = vec3(texture2D(uTex, uv + vec2(ca, 0)).r, texture2D(uTex, uv).g, texture2D(uTex, uv - vec2(ca, 0)).b);
  vec2 q = floor(vUv * vec2(320., 180.));                                  // no signal: coarse grain, with a bar rolling through
  float grain = fract(sin(dot(q, vec2(12.9898, 78.233)) + floor(uT * 30.) * 7.31) * 43758.5453);
  c = mix(c, vec3(grain * (.55 + .45 * step(.3, fract(vUv.y + uT * 3.)))), uSnow);
  float roll = fract(uT * .07);
  c *= 1. - .06 * smoothstep(.05, 0., abs(uv.y - roll));
  c *= .84 + .16 * sin(vUv.y * 720. * 3.14159);
  c += (h(vUv.x * 1000. + vUv.y * 7. + uT) - .5) * (.05 + uG * .12);
  vec2 v = vUv - .5;
  c *= 1. - dot(v, v) * .85;
  gl_FragColor = vec4(c, 1.);
}`;

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = this.gl = canvas.getContext('webgl', { antialias: false, alpha: false, premultipliedAlpha: false });
    if (!gl) throw new Error('WebGL is not available in this browser.');
    this.W = canvas.width; this.H = canvas.height;
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    this.blit = this.program(BLIT_FS);
    this.post = this.program(POST_FS);
    this.bgPrograms = new Map();
    this.current = null;
    // offscreen target
    this.fbTex = this.texture();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.W, this.H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    this.fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.fbTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.layerTex = [];
  }

  texture() {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  shader(type, src) {
    const gl = this.gl, s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { const log = gl.getShaderInfoLog(s); gl.deleteShader(s); throw new Error(log || 'compile failed'); }
    return s;
  }

  program(fs) {
    const gl = this.gl, p = gl.createProgram();
    gl.attachShader(p, this.shader(gl.VERTEX_SHADER, VS));
    gl.attachShader(p, this.shader(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'a');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link failed');
    const u = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); u[info.name] = gl.getUniformLocation(p, info.name); }
    return { p, u };
  }

  /** Compile a background pattern. Returns null on success, or a readable error (line numbers match your snippet). */
  addPattern(key, glsl) {
    try {
      const prog = this.program(BG_HEAD + glsl + BG_MAIN);
      const old = this.bgPrograms.get(key);
      if (old) this.gl.deleteProgram(old.p);
      this.bgPrograms.set(key, prog);
      return null;
    } catch (e) {
      return String(e.message).replace(/ERROR: 0:(\d+)/g, (m, l) => `line ${Math.max(1, l - BG_LINES)}`).trim();
    }
  }
  use(key) { if (this.bgPrograms.has(key)) this.current = this.bgPrograms.get(key); }

  /** f: {phase, level, flash, glitch, time, seed, a:[r,g,b], b:[r,g,b], zoom, face:[x,y], avatar:canvas, hud:canvas, snow:0..1}; `face` (0..1, y down) is where it zooms to */
  render(f) {
    const gl = this.gl, cam = [f.face[0], 1 - f.face[1], f.zoom];
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
    gl.viewport(0, 0, this.W, this.H);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.disable(gl.BLEND);
    if (this.current) {
      const { p, u } = this.current;
      gl.useProgram(p);
      gl.uniform1f(u.uT, f.phase); gl.uniform1f(u.uLvl, f.level); gl.uniform1f(u.uFlash, f.flash);
      gl.uniform3fv(u.uA, f.a); gl.uniform3fv(u.uB, f.b); gl.uniform2f(u.uRes, this.W, this.H);
      gl.uniform3fv(u.uCam, cam);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    } else { gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); }

    // layers (premultiplied alpha)
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.blit.p);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    [f.avatar, f.hud].forEach((cv, i) => {
      if (!this.layerTex[i]) this.layerTex[i] = this.texture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.layerTex[i]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
      gl.uniform1i(this.blit.u.uTex, 0);
      gl.uniform3fv(this.blit.u.uCam, cv === f.hud ? [0, 0, 1] : cam);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    });
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.disable(gl.BLEND);

    // post
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.W, this.H);
    gl.useProgram(this.post.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fbTex);
    gl.uniform1i(this.post.u.uTex, 0);
    gl.uniform1f(this.post.u.uT, f.time); gl.uniform1f(this.post.u.uG, f.glitch); gl.uniform1f(this.post.u.uSeed, f.seed); gl.uniform1f(this.post.u.uSnow, f.snow);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

export const hexToRgb = h => { const n = parseInt(h.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
