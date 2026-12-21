// Sliding Lattice   /   unit 404
// Two sets of lines that slide across each other.
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  vec2 q = rot(.6 + sin(t * .2) * .3) * p * 3.;
  return mix(a, b, max(line(q.x + t, .08), line(q.y * .5 - t * .7, .06) * .7));
}
