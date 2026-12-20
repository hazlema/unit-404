// Background shader library. Each pattern is a GLSL function:
//   vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b)
// p   : centered coords, y in [-1, 1], x scaled by aspect ratio
// t   : time (speeds up while the robot is talking)
// lvl : current voice loudness 0..1
// a, b: palette colors (dark, bright)
// Helpers available: line(v, w), rot(angle), hash(vec2)

// Add new ones at the end, here and in PALETTES: settings and clips remember them by position.
export const PATTERNS = [
  { id: 'sunburst', name: 'Sunburst', glsl: `
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  vec2 q = rot(t * .4) * p;
  float k = atan(q.y, q.x) / 6.28318 * 28.;
  return mix(a, b, line(k, .12) * smoothstep(0., .35, length(p)));
}` },
  { id: 'tunnel', name: 'Grid tunnel', glsl: `
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  vec2 q = rot(sin(t * .3) * .25) * p;
  float d = max(abs(q.x) * .5625, abs(q.y));
  float z = .35 / max(d, .02) + t * 1.6;
  float m = max(line(z, .06), line(atan(q.y, q.x) / 6.28318 * 16., .05)) * smoothstep(.02, .25, d);
  return mix(a, b, m);
}` },
  { id: 'squares', name: 'Nested squares', glsl: `
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  float m = 0.;
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    vec2 q = rot(t * (.25 + fi * .17) * (mod(fi, 2.) * 2. - 1.)) * p;
    float d = max(abs(q.x), abs(q.y));
    m = max(m, line(d * 4. - t * .8 + fi * .33, .07));
  }
  return mix(a, b, m);
}` },
  { id: 'lattice', name: 'Sliding lattice', glsl: `
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  vec2 q = rot(.6 + sin(t * .2) * .3) * p * 3.;
  return mix(a, b, max(line(q.x + t, .08), line(q.y * .5 - t * .7, .06) * .7));
}` },
  { id: 'plasma', name: 'Plasma contours', glsl: `
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  float v = sin(p.x * 3. + t) + sin(p.y * 4. - t * 1.3) + sin((p.x + p.y) * 3. + t * .7) + sin(length(p) * 5. - t * 2.);
  return mix(a, b, line(v * 1.5, .15) * .95) + b * .08 * sin(v);
}` },
  { id: 'warp', name: 'Warp streaks', glsl: `
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  float ang = atan(p.y, p.x) / 6.28318 * 90.;
  float id = floor(ang);
  float h = hash(vec2(id, 1.));
  float z = fract(h * 7. + t * (.25 + h * .5));
  float r = length(p);
  float m = smoothstep(.12 + z * .5, 0., abs(r - z * 2.2)) * step(.45, hash(vec2(id, 3.))) * line(ang, .3);
  return mix(a, b, m) + b * .06 * (1. - r);
}` },
  { id: 'floor', name: 'Grid floor', glsl: `
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  float y = p.y + .15;
  if (y < 0.) {
    float z = .4 / max(-y, .02);
    float m = max(line(z * 1.5 - t * 2., .05), line(p.x * z * 1.2, .04)) * smoothstep(.01, .2, -y);
    return mix(a, b, m);
  }
  return mix(a, b, line(y * 9. - t * .4, .05) * (1. - y) * .5);
}` },
  { id: 'rings', name: 'Rings', glsl: `
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  float m = line(length(p) * 5. - t * 1.5, .1) + line(atan(p.y, p.x) / 6.28318 * 8. + t * .2, .04) * .5;
  return mix(a, b, min(1., m));
}` },
  { id: 'checker', name: 'Twisted checker', glsl: `
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  vec2 q = rot(t * .2 + length(p) * .6) * p * 3.;
  float m = step(0., sin(q.x * 3.14159) * sin(q.y * 3.14159));
  return mix(a, mix(a, b, .55), m);
}` },
  // Brings its own neon colors: the palette only shows in the flash of a cut. The skyline moves with the voice.
  { id: 'synthwave', name: 'Synthwave sunset', glsl: `
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  vec3 neon = vec3(.06, .874, .946);
  vec3 dark = vec3(.061, .054, .20);
  vec3 warm = vec3(.97, .146, .53);
  float y = p.y + .39;
  float light = exp(-2.15 * abs(y));
  vec3 c = mix(dark, vec3(.335, .133, .55), light);
  vec2 cell = p * vec2(24., 24.);
  float star = hash(floor(cell));
  float dot1 = 1. - smoothstep(.0, .085, length(fract(cell) - .5));
  c += vec3(.56, .72, .98) * dot1 * step(.932, star) * (.8 + .2 * cos(t * 3. + star * 150.));
  float d = length(vec2(p.x * .93, y - .19));
  c += exp(-12. * abs(d - .994)) * warm * .33;
  if (d < .99) {
    c = mix(warm, vec3(1., .61, .24), smoothstep(.08, 1.5, y));
    c = mix(c, vec3(.21, .072, .39), step(fract(y * 11.0 - t * .23), clamp(.78 - y, 0., .85)));
  }
  float area = abs(p.x) * 7.6;
  float row = floor(area);
  float hh = .075 + .25 * hash(vec2(row, 85.)) + .33 * lvl * abs(sin(row * 23. + t * 3.5)) + .05 * sin(row + t);
  if (y < hh && y > 0.) {
    float meter = step(fract(area), .88) * step(fract(y * 27.), .81);
    c = mix(c, mix(vec3(.11, .156, .445), neon, .55 * smoothstep(-.1, .42, y)), meter * .99);
  }
  if (y < .0) {
    float z = 1. / (.08 - y);
    float track = max(line(p.x * z * 2.8, .042), line(z * 1.17 + t * .92, .047)) * smoothstep(.0, .12, -y);
    c = mix(dark, neon * .8, track * .76);
  }
  c += exp(-48. * abs(y)) * vec3(.42, .55, .64);
  return c;
}` },
];

export const PALETTES = [
  { name: 'Teal signal', a: '#0c1b2e', b: '#2bd3c4' },
  { name: 'Tomato', a: '#2a0d1e', b: '#ff5a36' },
  { name: 'Lime', a: '#0f2412', b: '#c8f169' },
  { name: 'Amber', a: '#251a05', b: '#ffc43d' },
  { name: 'Sky', a: '#160a2c', b: '#58b7ff' },
  { name: 'Bubblegum', a: '#2b0b0b', b: '#ff8fb1' },
  { name: 'Rust', a: '#06221f', b: '#ff6b3d' },
  { name: 'Newsprint', a: '#1e1e1e', b: '#e8e1d4' },
];

export const CUSTOM_TEMPLATE = `// Write your own background. Must define:
//   vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b)
// p: centered coords (y -1..1), t: time, lvl: voice loudness 0..1
// a, b: palette colors. Helpers: line(v, w), rot(angle), hash(vec2)
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  float r = length(p) * (1. + lvl * .6);
  float spokes = line(atan(p.y, p.x) / 6.28318 * 12. + t * .3, .06);
  float rings = line(r * 6. - t * 2., .08);
  return mix(a, b, max(spokes, rings) * smoothstep(.05, .4, r));
}
`;
