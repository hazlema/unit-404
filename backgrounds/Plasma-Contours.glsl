// Plasma Contours   /   unit 404
// The old plasma effect, drawn as contour lines.
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  float v = sin(p.x * 3. + t) + sin(p.y * 4. - t * 1.3) + sin((p.x + p.y) * 3. + t * .7) + sin(length(p) * 5. - t * 2.);
  return mix(a, b, line(v * 1.5, .15) * .95) + b * .08 * sin(v);
}
