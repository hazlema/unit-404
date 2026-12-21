// Twisted Checker   /   unit 404
// A turning checkerboard, twisted around the middle.
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  vec2 q = rot(t * .2 + length(p) * .6) * p * 3.;
  float m = step(0., sin(q.x * 3.14159) * sin(q.y * 3.14159));
  return mix(a, mix(a, b, .55), m);
}
