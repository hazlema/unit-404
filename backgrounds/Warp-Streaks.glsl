// Warp Streaks   /   unit 404
// Stars streaking past at warp speed.
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  float ang = atan(p.y, p.x) / 6.28318 * 90.;
  float id = floor(ang);
  float h = hash(vec2(id, 1.));
  float z = fract(h * 7. + t * (.25 + h * .5));
  float r = length(p);
  float m = smoothstep(.12 + z * .5, 0., abs(r - z * 2.2)) * step(.45, hash(vec2(id, 3.))) * line(ang, .3);
  return mix(a, b, m) + b * .06 * (1. - r);
}
