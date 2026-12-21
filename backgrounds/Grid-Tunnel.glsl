// Grid Tunnel   /   unit 404
// A square tunnel of grid lines, flying in.
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  vec2 q = rot(sin(t * .3) * .25) * p;
  float d = max(abs(q.x) * .5625, abs(q.y));
  float z = .35 / max(d, .02) + t * 1.6;
  float m = max(line(z, .06), line(atan(q.y, q.x) / 6.28318 * 16., .05)) * smoothstep(.02, .25, d);
  return mix(a, b, m);
}
