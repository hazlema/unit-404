# Unit 404 broadcast

A malfunctioning-TV-host simulator. Type a line, and a rigged SVG avatar reads it on air:
- **SAM speech:** the 1982 Software Automatic Mouth, synthesized word by word in the browser.
- **Or a neural voice:** plug in a [tiny-voca](https://github.com/n4ze3m/tiny-voca) voice, your own included. It runs in the browser too.
- **Lip sync** from the voice's own phonemes.
- **Jerky head motion** with 2.5D parallax turns.
- **Stutter / buzz / power-down glitches**, cut into the audio and the animation together.
- **80s shader backgrounds**, including your own GLSL.
- **Clip recording.**

No build step, no dependencies to install.

## Run it

Any static server from the repo root (ES modules don't load from `file://`):

```sh
python3 -m http.server 8404
# then open http://localhost:8404
```

## Neural voice (optional)

Out of the box the host speaks with SAM. To add a tiny-voca voice you need a tiny-voca folder with a built browser extension in `extension/dist`: the model and phonemizer data in `assets/`, Pyodide with numpy in `pyodide/`, ONNX Runtime Web in `ort/`. The upstream tiny-voca repo does not include that extension yet. Then:

```sh
bash tools/setup_voice.sh /path/to/tiny-voca
```

That copies the model and its runtimes (about 60 MB) into `voice/`, and the voice shows up in the Voice menu after a reload. `voice/` is git-ignored, so a voice you trained stays with you. Run the script again after training a new one or adding pronunciations to tiny-voca's `extension/words.txt`.

| Slider | |
|---|---|
| Pitch | semitones up or down |
| Tempo | speaking rate |
| Melody | how far the pitch swings: 0 = flat, 1 = as trained |
| Robot | 0 = the clean voice, 100 = monotone in a tin can |

## Save a voice

Set the sliders, type a name under **Voice → Save as**, and it appears in the Voice menu. Saving under the same name updates it. Saved voices live in this browser's localStorage; a tiny-voca one is greyed out while that voice is not installed.

## Make your own host

Draw an SVG, name a few layers (`head`, `eye-l`, `eye-r`, `mouth`, …) and drop it on the TV. The full convention, mouth swap sets (including Preston Blair / Rhubarb A–H), wobbly antennas and parallax depth are covered in **[docs/RIGGING.md](docs/RIGGING.md)**.

No ids? It guesses, then **Fix rig** lets you correct it in six clicks, and **Save rigged SVG** keeps the result.

Sample avatars live in `avatars/`; add yours to `avatars/index.json` to list it in the picker.

## Script markup

| | |
|---|---|
| `*word*` or `*a few words*` | emphasis: pitch lift, brows up, background cut |
| `~word` | force a stutter on that word |
| `...` | long pause |
| `, ; :` | short pause |
| `. ! ?` | sentence end: background cut, question intonation on `?` |

The **Glitch level** dial (0–100) sets how often words break and how badly. Each line keeps its random seed, so **Replay** after moving the dial gives the same take with a different amount of broken.

## Backgrounds

Pick a pattern and palette, or leave both on auto-cycle (they cut on sentence ends and emphasis). **Custom GLSL** compiles live:

```glsl
vec3 bg(vec2 p, float t, float lvl, vec3 a, vec3 b) {
  // p: centered coords (y -1..1), t: time, lvl: voice loudness, a/b: palette
  return mix(a, b, line(length(p) * 6. - t * 2., .08));
}
```

Helpers: `line(v, w)`, `rot(angle)`, `hash(vec2)`. Built-ins live in `src/backgrounds.js`; add one there and it shows up in the menu and the auto-cycle.

## Layout

```
index.html            UI shell
src/speech.js         SAM wrapper, tokenizer, phoneme → viseme
src/neural.js         tiny-voca voice: script → sentences, word and mouth timing, robot effect
src/voice-worker.js   runs the tiny-voca phonemizer and model off the main thread
src/performance.js    text → audio + timeline (renderer-agnostic), JSON/WAV export
src/rig.js            SVG → rig: naming convention, auto-guess, per-part rasterization
src/avatar2d.js       draws a rig from a pose: parallax, blinks, mouths, wobble, glitches
src/stage.js          WebGL: background shader, compositing, CRT/glitch post pass
src/backgrounds.js    shader library + palettes
src/main.js           wiring: playback, recording, rig wizard, settings
avatars/              sample hosts (+ index.json)
docs/                 RIGGING.md, PERFORMANCE.md
tools/                gen_unit404.py (generates the LED mouth set), setup_voice.sh (installs a tiny-voca voice)
src/presets.js        saved voices (localStorage)
tests/                node --test
voice/                your tiny-voca voice (not in git)
```

## Other renderers

**Export timeline** saves the take as JSON + WAV: words, visemes, head poses, glitch events and the loudness envelope. A Godot (or anything) renderer can play the exact same performance without reimplementing speech or glitches. Format: **[docs/PERFORMANCE.md](docs/PERFORMANCE.md)**.

## Credits

SAM: the original by Don't Ask Software (1982), JavaScript port [sam-js](https://github.com/discordier/sam) by Christian Schiffler, loaded from jsDelivr. See its repository for licensing.

tiny-voca: by Muhammed Nazeem, Apache-2.0. `src/voice-worker.js` is adapted from its web demo.
