// Context Window   /   unit 404
// Words type themselves in at the bottom and scroll out of memory at the top. When the host speaks, lines of
// attention reach from behind its head to the words that matter.
// It brings its own colors: the palette only shows in the flash of a cut.
float edge(float i, float row) { return i + .56 * (hash(vec2(i, row)) - .5); }
float middle(float i, float row) { return .5 * (edge(i, row) + edge(i + 1., row)); }
float ending(float row) { float h = hash(vec2(row, 5.)); return h < .34 ? 4.6 + h * 24. : 99.; }
vec3 ink(float n) {
  return n < .42 ? vec3(.93, .47, .31) : n < .64 ? vec3(1., .72, .36) : n < .82 ? vec3(.97, .87, .74) : n < .92 ? vec3(.89, .42, .50) : vec3(.36, .78, .70);
}
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  const float H = .205, W = .56;
  vec2 head = vec2(0., .2);
  vec2 q = p * (1. + .035 * dot(p, p));
  float far = length((p - head) * vec2(.75, 1.));
  vec3 c = mix(vec3(.105, .075, .20), vec3(.022, .022, .07), smoothstep(.1, 1.7, far));
  c += vec3(.46, .16, .22) * exp(-2.8 * far) * (.3 + .6 * lvl);
  float s = t * .34 + 40.;
  float down = s - (q.y + 1.12) / H, row = floor(down), age = s - row - .5;
  float x = q.x / W + 9., i = floor(x);
  i += step(edge(i + 1., row), x) - step(x, edge(i, row));
  float l = edge(i, row), r = edge(i + 1., row), n = hash(vec2(i, row + 7.));
  float typed = (age - .5) * 9.4 + 4.6, last = ending(row);
  float memory = smoothstep(11.5, 4.5, age);
  vec2 cell = vec2((x - l) * W, (fract(down) - .5) * H);
  float wide = (r - l) * W - .022;
  vec2 d = abs(vec2(cell.x - .011 - wide * .5, cell.y)) - vec2(wide * .5, H * .37) + .016;
  float box = length(max(d, 0.)) + min(max(d.x, d.y), 0.) - .016;
  float lit = 0., beam = 0.;
  for (int k = 0; k < 6; k++) {
    float f = float(k), side = mod(f, 2.) * 2. - 1.;
    float beat = t * .55 + f * .37, id = floor(beat), w = fract(beat);
    float on = smoothstep(0., .12, w) * smoothstep(1., .72, w) * (.16 + 1.25 * lvl);
    float from = s + (.5 - w) / .55 * .34;
    float tr = floor(from) - 3. - floor(hash(vec2(id, f + 3.)) * 6.);
    float ti = floor(9. + side * (1.6 + 1.2 * hash(vec2(id, f + 11.))));
    on *= step(ti, ending(tr) - 1.);
    vec2 to = vec2((middle(ti, tr) - 9.) * W, (s - tr - .5) * H - 1.12);
    lit = max(lit, on * step(abs(ti - i) + abs(tr - row), .5));
    float u = clamp((q.x - head.x) / (to.x - head.x), 0., 1.);
    float arch = mix(head.y, to.y, u) + .34 * u * (1. - u) * (hash(vec2(id, f)) * 3. - .8);
    float slope = (to.y - head.y + .34 * (1. - 2. * u)) / (to.x - head.x);
    float gap = abs(q.y - arch) / sqrt(1. + slope * slope) + 9. * max(0., (q.x - to.x) * side) + 9. * max(0., -q.x * side);
    beam += on * (exp(-210. * gap) + .22 * exp(-26. * gap)) * smoothstep(.0, .5, u) * (.75 + .5 * sin(u * 26. - t * 9.));
  }
  vec3 hue = ink(n);
  if (x < typed && age > 0. && i < last - .5) {
    float body = smoothstep(.004, -.004, box), rim = smoothstep(.007, .0, abs(box));
    c = mix(c, mix(c, hue, .085 + .34 * lit), body * memory);
    c += hue * rim * memory * lit * .9;
    vec2 g = vec2((cell.x - .036) / .0165, cell.y / .0185 + 2.5);
    float letter = floor(g.x / 4.), room = floor((wide - .034) / .066);
    vec2 px = floor(vec2(mod(g.x, 4.), g.y));
    if (letter >= 0. && letter < room && px.x < 3. && px.y >= 0. && px.y < 5.) {
      float bit = step(.45, hash(vec2(px.x + letter * 5. + i * 31., px.y + row * 17.)));
      vec2 dot2 = abs(fract(g) - .5);
      c += hue * bit * step(max(dot2.x, dot2.y), .44) * memory * (.44 + 1. * lit);
    }
  }
  if (age > 0. && abs(x - min(typed, edge(last, row)) - .07) < .035 && abs(cell.y) < H * .31 && typed < 14.) c = vec3(1., .86, .66) * (.75 + .35 * lvl);
  c += vec3(1., .62, .34) * beam;
  return c;
}
