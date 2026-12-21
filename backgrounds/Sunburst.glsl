// Sunburst   /   unit 404
// Rays from the middle, turning.
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  vec2 q = rot(t * .4) * p;
  float k = atan(q.y, q.x) / 6.28318 * 28.;
  return mix(a, b, line(k, .12) * smoothstep(0., .35, length(p)));
}
