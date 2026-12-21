// Rings   /   unit 404
// Rings running outward, over slowly turning spokes.
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  float m = line(length(p) * 5. - t * 1.5, .1) + line(atan(p.y, p.x) / 6.28318 * 8. + t * .2, .04) * .5;
  return mix(a, b, min(1., m));
}
