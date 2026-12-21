// Nested Squares   /   unit 404
// Three sets of squares that turn at their own speed, every other one the other way.
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  float m = 0.;
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    vec2 q = rot(t * (.25 + fi * .17) * (mod(fi, 2.) * 2. - 1.)) * p;
    float d = max(abs(q.x), abs(q.y));
    m = max(m, line(d * 4. - t * .8 + fi * .33, .07));
  }
  return mix(a, b, m);
}
