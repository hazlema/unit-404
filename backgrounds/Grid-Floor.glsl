// Grid Floor   /   unit 404
// A grid floor rolling in under a striped sky.
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  float y = p.y + .15;
  if (y < 0.) {
    float z = .4 / max(-y, .02);
    float m = max(line(z * 1.5 - t * 2., .05), line(p.x * z * 1.2, .04)) * smoothstep(.01, .2, -y);
    return mix(a, b, m);
  }
  return mix(a, b, line(y * 9. - t * .4, .05) * (1. - y) * .5);
}
