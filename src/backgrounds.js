// The backgrounds: one .glsl file each in backgrounds/, found and loaded by themselves. A file has a GLSL function:
//   vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b)
// p   : centered coords, y in [-1, 1], x scaled by aspect ratio
// t   : time (speeds up while the robot is talking)
// lvl : current voice loudness 0..1
// a, b: palette colors (dark, bright)
// Helpers available: line(v, w), rot(angle), hash(vec2)

const FOLDER = 'backgrounds/';

/** The ones that come with the app. Leave the order alone: old settings and clips have a position in this list for a
    name, and the auto-cycle picks by position. It is no list to add to: new files are found, and come after these. */
export const KNOWN = ['Sunburst', 'Grid-Tunnel', 'Nested-Squares', 'Sliding-Lattice', 'Plasma-Contours', 'Warp-Streaks', 'Grid-Floor', 'Rings',
  'Twisted-Checker', 'Synthwave-Sunset', 'Aurora-Lake', 'Dial-Tone', 'Midnight-Run', 'Vector-Rush', 'Context-Window'].map(n => `${n}.glsl`);

/** A file in backgrounds/, nowhere else. */
const isFile = v => typeof v === 'string' && /^[^./\\\x00-\x1f][^/\\\x00-\x1f]{0,200}\.glsl$/i.test(v);
/** Aurora-Lake.glsl -> Aurora Lake */
export const nameOf = file => file.replace(/\.glsl$/i, '').replace(/[-_]+/g, ' ').trim() || file;
/** A `pattern` that was stored -> 'auto', 'custom' or a file name. It used to be a number. */
export const patternOf = v => (/^\d{1,3}$/.test(v) ? KNOWN[v % KNOWN.length] : v === 'custom' || isFile(v) ? v : 'auto');

/** The order in the menu, and for the auto-cycle: the known ones, then the others by name. */
export const inOrder = files => [...KNOWN.filter(f => files.includes(f)), ...files.filter(f => !KNOWN.includes(f)).sort((a, b) => a.localeCompare(b, 'en'))];

/** A number that looks random and is always the same for the same two: 0 to 1, ends not included. */
function dice(n, s) {
  let h = n >>> 0;
  for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619);
  for (const m of [2246822507, 3266489909]) h = Math.imul(h ^ (h >>> 15), m);
  return (((h ^ (h >>> 16)) >>> 0) + .5) / 2 ** 32;
}
/** For the auto-cycle: a random number (0 to 1) -> the position of a file. Every file gets its share, and one that is new
    takes that from all others alike: the rest of the cuts in the shows you have stay as they are. */
export function dealFrom(files) {
  const known = files.filter(f => KNOWN.includes(f)), others = files.filter(f => !KNOWN.includes(f));
  return r => {
    const n = Math.floor(r * 2 ** 32), draw = (name, share) => -Math.log(dice(n, name)) / share;
    let best = known.length ? draw('', known.length) : Infinity, pick = known[Math.floor(r * known.length)];
    for (const f of others) { const d = draw(f, 1); if (d < best) { best = d; pick = f; } }
    return Math.max(0, files.indexOf(pick));
  };
}

const unescaped = s => s.replace(/&#(x?)([0-9a-f]+);/gi, (m, x, n) => String.fromCodePoint(parseInt(n, x ? 16 : 10))).replace(/&amp;/g, '&');
const decoded = s => { try { return decodeURIComponent(s); } catch (e) { return s; } };
/** A server's page about a folder -> the .glsl files right in it. Every server writes that page its own way, so only the links count. */
export function filesIn(html, folder) {
  const at = new URL(folder), found = new Set();
  for (const [, a, b, c] of html.matchAll(/\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) {
    let to;
    try { to = new URL(unescaped(a ?? b ?? c), at); } catch (e) { continue; }
    const cut = to.pathname.lastIndexOf('/') + 1, file = decoded(to.pathname.slice(cut));
    if (to.host === at.host && decoded(to.pathname.slice(0, cut)) === decoded(at.pathname) && isFile(file)) found.add(file);
  }
  return [...found];
}

async function read(path) {
  const r = await fetch(path, { cache: 'no-store' }); // a reload has to show what is in the folder now; 'no-cache' misses an older file put back
  if (!r.ok) throw new Error(r.status);
  return r.text();
}
/** All backgrounds, in order: { file, glsl }, or { file, error } when one is there but cannot be read. A server that does not list folders gets asked for the known ones. */
export async function loadBackgrounds(get = read, page = document.baseURI) {
  let files = [];
  try { files = filesIn(await get(FOLDER), new URL(FOLDER, page)); } catch (e) { /* no listing */ }
  const all = await Promise.all(inOrder(files.length ? files : KNOWN).map(async file => {
    try { return { file, glsl: await get(FOLDER + encodeURIComponent(file)) }; } catch (e) { return { file, error: e.message }; }
  }));
  return files.length ? all : all.filter(b => !b.error);
}

// Add new ones at the end: settings and clips remember them by position.
export const PALETTES = [
  { name: 'Teal signal', a: '#0c1b2e', b: '#2bd3c4' },
  { name: 'Tomato', a: '#2a0d1e', b: '#ff5a36' },
  { name: 'Lime', a: '#0f2412', b: '#c8f169' },
  { name: 'Amber', a: '#251a05', b: '#ffc43d' },
  { name: 'Sky', a: '#160a2c', b: '#58b7ff' },
  { name: 'Bubblegum', a: '#2b0b0b', b: '#ff8fb1' },
  { name: 'Rust', a: '#06221f', b: '#ff6b3d' },
  { name: 'Newsprint', a: '#1e1e1e', b: '#e8e1d4' },
];

export const CUSTOM_TEMPLATE = `// Write your own background. Must define:
//   vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b)
// p: centered coords (y -1..1), t: time, lvl: voice loudness 0..1
// a, b: palette colors. Helpers: line(v, w), rot(angle), hash(vec2)
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  float r = length(p) * (1. + lvl * .6);
  float spokes = line(atan(p.y, p.x) / 6.28318 * 12. + t * .3, .06);
  float rings = line(r * 6. - t * 2., .08);
  return mix(a, b, max(spokes, rings) * smoothstep(.05, .4, r));
}
`;
