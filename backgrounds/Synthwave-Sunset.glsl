// Synthwave Sunset   /   unit 404
// The skyline moves with the voice.
// It brings its own colors: the palette only shows in the flash of a cut.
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
}
