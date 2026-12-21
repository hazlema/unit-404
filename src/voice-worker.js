// Runs a neural voice off the main thread: the phonemizer (dizione, through Pyodide) and the model (ONNX Runtime
// Web), both from the voice/ folder. One worker runs one model: tiny-voca's or Kokoro's. Adapted from tiny-voca's web/public/worker.js, (c) Muhammed Nazeem, Apache-2.0:
// https://github.com/n4ze3m/tiny-voca. This one also returns the durations, and which written word is where.
//
// In:  { type: 'load', base, model }    model: '' for tiny-voca, else the folder of the model in voice/
//      { type: 'speak', id, voice, speed, shift, lift, range,
//        lines: [{ says: [word, …], emph: [bool, …], tags: [[{ name, id }, …], …] }] }
// Out: { type: 'status', text }, { type: 'ready', inflects }, { type: 'failed', message }
//      { type: 'spoken', id, pieces: [{ u, first, ids, durations, ends, audio, lifted }] }, { type: 'error', id, message }

const DATA = ['lexicon.tsv', 'align.json', 'g2p.json', 'g2p.npz', 'homographs.json'];
const UTTERANCE = 160; // phonemes; the model wanders off in sentences much longer than it was trained on
let read, session, config, inflect, names; // inflect: how to work out inflections, when the model takes them
let say = sayTiny, limit = () => Math.min(UTTERANCE, config.model.max_tokens - 12), tooLong = () => false;

const status = text => postMessage({ type: 'status', text });
async function get(url) {
  const r = await fetch(url, { cache: 'no-cache' }); // ask the server if it changed: setup_voice.sh may have run again
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r;
}
const bytes = async url => new Uint8Array(await (await get(url)).arrayBuffer());

async function loadPhonemizer(base) {
  importScripts(base + 'pyodide/pyodide.js');
  const py = await loadPyodide({ indexURL: base + 'pyodide/' });
  await py.loadPackage('numpy');
  const [source, ...files] = await Promise.all([bytes(base + 'assets/dizione.zip'), ...DATA.map(n => bytes(base + 'assets/phonemizer/' + n))]);
  py.FS.mkdirTree('/dizione-data');
  DATA.forEach((name, i) => py.FS.writeFile('/dizione-data/' + name, files[i]));
  py.unpackArchive(source.buffer, 'zip', { extractDir: '/dizione-src' });
  py.runPython(`
import json, os, sys
os.environ["DIZIONE_DATA"] = "/dizione-data"
sys.path.insert(0, "/dizione-src")
import dizione
from dizione.symbols import PHONE_SET, UNK

def phonemize(text):
    try:
        return dizione.phonemize(text)
    except ValueError:      # nothing to pronounce: an emoji, another script, signs only
        return None

def spoken_words(text):
    count, inside = 0, False
    result = phonemize(text)
    for symbol in result.symbols if result else ():
        phone = symbol in PHONE_SET or symbol == UNK
        count += phone and not inside
        inside = phone
    return count

def read(says, limit):
    """The sentence's phonemes, and after each written word the number of spoken words so far (left out over the limit)."""
    says = json.loads(says)
    result = phonemize(" ".join(says))
    if result is None:
        return "null"
    ends = [spoken_words(" ".join(says[:i + 1])) for i in range(len(says))] if len(result) <= limit else []
    return json.dumps({"ids": list(result.ids), "stress": list(result.stress), "ends": ends})

read('["Warm", "up."]', 100)
`);
  try { // your own pronunciations; a mistake in there must not stop the voice
    py.globals.set('own_words', await (await get(base + 'words.txt')).text());
    py.runPython('dizione.get().add_overrides(own_words)');
  } catch (e) { console.warn('voice/words.txt was not used:', e); }
  const call = py.globals.get('read');
  read = (says, limit) => JSON.parse(call(JSON.stringify(says), limit));
}

async function loadModel(base) {
  importScripts(base + 'ort/ort.wasm.min.js');
  config = await (await get(base + 'assets/config.json')).json();
  ort.env.wasm.wasmPaths = base + 'ort/';
  ort.env.wasm.numThreads = 1;
  session = await ort.InferenceSession.create(await bytes(base + 'assets/model.onnx'), { executionProviders: ['wasm'] });
  if (session.inputNames.includes('bend')) { // exported by tools/export_voice.py
    const [{ shape }, { phoneWords, phoneNames }] = await Promise.all([import('./inflect.js'), import('./neural.js')]);
    names = phoneNames(config);
    inflect = (piece, tags) => shape(piece, phoneWords(piece, names), tags, names);
  }
}

/**
 * Kokoro, exported by tools/export_kokoro.py. It reads up to 510 tokens at once, but starts to rush well before that.
 * More threads need a page that is "cross-origin isolated", see tools/serve.py; without it Kokoro runs on one.
 */
async function loadKokoro(base, model) {
  const dir = base + model, styles = new Map();
  importScripts(dir + 'ort/ort.wasm.min.js');
  const [K, { shape }, { phoneWords, phoneNames }, own, tiny] = await Promise.all([import('./kokoro.js'), import('./inflect.js'), import('./neural.js'),
    get(dir + 'config.json').then(r => r.json()), get(base + 'assets/config.json').then(r => r.json())]);
  config = own; names = phoneNames(tiny);
  ort.env.wasm.wasmPaths = dir + 'ort/';
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(8, navigator.hardwareConcurrency || 1) : 1;
  session = await ort.InferenceSession.create(await bytes(dir + 'model.onnx'), { executionProviders: ['wasm'] });
  inflect = shape;
  limit = () => 250;
  tooLong = part => K.toTokens(part, names, config.vocab).tokens.length > config.model.max_tokens + 2;
  /** The style of a voice: 256 numbers for every length of text. */
  const style = async name => {
    if (!styles.has(name)) styles.set(name, new Float32Array(await (await get(`${dir}voices/${name}.bin`)).arrayBuffer()));
    return styles.get(name);
  };
  say = async (part, m, tags, emph) => {
    const { tokens, owner } = K.toTokens(part, names, config.vocab), n = tokens.length, words = phoneWords(part, names);
    const set = K.perToken(K.emphasize(shape(part, words, tags, names), words, emph, m.lift, part.ids.length) || K.neutral(part.ids.length), owner);
    const all = await style(config.voices[m.voice]), row = Math.max(0, n - 3) * 256, one = v => new ort.Tensor('float32', Float32Array.of(v), [1]);
    const out = await session.run({
      input_ids: new ort.Tensor('int64', BigInt64Array.from(tokens, BigInt), [1, n]), style: new ort.Tensor('float32', all.slice(row, row + 256), [1, 256]),
      speed: one(m.speed), pitch_shift: one(m.shift), pitch_range: one(m.range),
      ...Object.fromEntries(Object.entries(set).map(([k, v]) => [k, new ort.Tensor('float32', v, k === 'bend' ? [1, n, 3] : [1, n])])),
    });
    const timed = K.timing(Array.from(out.durations.data, Number), owner, part.ids, names);
    const cut = K.trim(out.audio.data, K.settle(out.audio.data, timed, part.ids, names, config.hop), part.ids, names, config.hop);
    return { audio: K.level(cut.audio, config.gains[config.voices[m.voice]]), durations: cut.durations, lifted: null };
  };
}

/** A sentence as pieces the model can take: [{ first, ids, stress, ends }]. Cut at the comma nearest the middle, else in the middle. */
function fit(says, first = 0) {
  const most = says.length > 1 ? limit() : config.model.max_tokens - 12;
  const r = read(says, most);
  if (!r) return [];
  if (r.ids.length <= most && !tooLong(r)) return [{ first, ...r }];
  if (says.length < 2) return []; // one endless "word"
  const middle = says.length / 2, commas = says.slice(0, -1).flatMap((s, i) => (/[,;:—]["'”’)]*$/.test(s) ? [i + 1] : []));
  const at = commas.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0] || Math.ceil(middle);
  return [...fit(says.slice(0, at), first), ...fit(says.slice(at), first + at)];
}

async function synthesize({ ids, stress }, { voice, speed, range }, shift, shaped) {
  const ints = a => new ort.Tensor('int64', BigInt64Array.from(a, BigInt), [1, a.length]);
  const float = v => new ort.Tensor('float32', Float32Array.of(v), [1]);
  const extra = {}, n = ids.length, flat = v => new Float32Array(n).fill(v);
  if (inflect) {
    const own = shaped || { bend: new Float32Array(3 * n), melody: flat(1), stretch: flat(1), gain: flat(0), bright: flat(0), breath: flat(0) };
    for (const k in own) extra[k] = new ort.Tensor('float32', own[k], k === 'bend' ? [1, n, 3] : [1, n]);
  }
  const out = await session.run({
    tokens: ints(ids), stress: ints(stress), voice: new ort.Tensor('int64', BigInt64Array.of(BigInt(voice)), [1]),
    speed: float(speed), pitch_shift: float(shift), pitch_range: float(range), ...extra,
  });
  return { audio: out.audio.data, durations: Array.from(out.durations.data, Number) };
}

async function sayTiny(part, m, tags, emph) {
  const shaped = inflect?.(part, tags);
  const { audio, durations } = await synthesize(part, m, m.shift, shaped);
  // Pitch does not touch the durations, so this take lines up with the first one.
  const lifted = emph.some(Boolean) ? (await synthesize(part, m, m.shift + m.lift, shaped)).audio : null;
  return { audio, durations, lifted };
}

async function speak(m) {
  const pieces = [];
  for (const [u, line] of m.lines.entries()) for (const part of fit(line.says)) {
    const mine = list => list.slice(part.first, part.first + part.ends.length);
    pieces.push({ u, first: part.first, ids: part.ids, ends: part.ends, ...await say(part, m, mine(line.tags), mine(line.emph)) });
  }
  postMessage({ type: 'spoken', id: m.id, pieces }, pieces.flatMap(p => (p.lifted ? [p.audio.buffer, p.lifted.buffer] : [p.audio.buffer])));
}

let queue = Promise.resolve(); // one request at a time on the model
onmessage = ({ data: m }) => {
  queue = queue.then(async () => {
    if (m.type === 'load') {
      status('WARMING UP');
      try { await (m.model ? loadKokoro(m.base, m.model) : loadModel(m.base)); await loadPhonemizer(m.base); postMessage({ type: 'ready', inflects: !!inflect }); }
      catch (e) { postMessage({ type: 'failed', message: String(e?.message || e) }); }
    } else {
      try { await speak(m); } catch (e) { postMessage({ type: 'error', id: m.id, message: String(e?.message || e) }); }
    }
  });
};
