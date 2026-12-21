# Unit 404 broadcast

A malfunctioning-TV-host simulator. Type a line, and a rigged SVG avatar reads it on air:
- **SAM speech:** the 1982 Software Automatic Mouth, synthesized word by word in the browser.
- **Or a neural voice:** plug in [Kokoro](#kokoro), or a [tiny-voca](https://github.com/n4ze3m/tiny-voca) voice, your own included. They run in the browser too.
- **Inflection tags** for the neural voices: `<rise>`, `<whisper>`, `<long pause>` and [more](#inflections).
- **Lip sync** from the voice's own phonemes.
- **Jerky head motion** with 2.5D parallax turns.
- **Jerky zoom:** the camera punches in on emphasis and shouts, creeps closer on whispers, and snaps back at the cut. Or direct it yourself with `<zoom:1>` to [`<zoom:5>`](#camera).
- **Stutter / buzz / power-down glitches**, cut into the audio and the animation together.
- **80s shader backgrounds**, including your own GLSL.
- **Clip recording**, one line at a time, or a whole show on the [timeline](#the-timeline).

No build step, no dependencies to install.

## Run it

```sh
sh start.sh
# then open http://localhost:8404
```

That is a small Python server (`tools/serve.py`). Any static server works, as long as it is one: ES modules don't load from `file://`. With another one, reload with Ctrl+Shift+R (Cmd+Shift+R on a Mac) after an update, or the browser may keep old scripts.

## Neural voices (optional)

Out of the box the host speaks with SAM. Two kinds of neural voices can join it. They run in the browser too, and take the [inflection tags](#inflections). Their files go into `voice/`, which is git-ignored; reload the page and they are in the Voice menu.

### tiny-voca

You need a tiny-voca folder with a built browser extension in `extension/dist`: the model and phonemizer data in `assets/`, Pyodide with numpy in `pyodide/`, ONNX Runtime Web in `ort/`. The upstream tiny-voca repo does not include that extension yet. Then:

```sh
bash tools/setup_voice.sh /path/to/tiny-voca
```

That copies about 60 MB, and a voice you trained stays with you. Run the script again after training a new one or adding pronunciations to tiny-voca's `extension/words.txt`.

For the tags it also exports the voice's checkpoint once more, with controls for every single phoneme. That takes seconds and no training, but it needs tiny-voca's `.venv` (with `onnx`) and the checkpoint the voice came from, `runs/*/inference.pt`. Without those the voice works as before, minus the tags.

### Kokoro

[Kokoro](https://github.com/hexgrad/kokoro) sounds better, and brings 20 American voices. It needs a tiny-voca voice installed first, as that one's phonemizer reads the text for it, plus Docker with the [Kokoro-FastAPI](https://github.com/remsky/Kokoro-FastAPI) image (8 GB) and [uv](https://docs.astral.sh/uv/). Those are for the setup only:

```sh
docker pull ghcr.io/remsky/kokoro-fastapi-gpu:v0.10.0
bash tools/setup_kokoro.sh
```

In under a minute that exports the model with controls for the tags, makes it 8-bit, brings all voices to the same loudness, and puts the lot (165 MB) into `voice/kokoro/`. After that the image can go; you need it again only to repeat the setup.

- **Use `start.sh`** (`tools/serve.py`), not another server: it sends the headers that allow more than one thread. Without them Kokoro still speaks, about three times slower.
- **A word comes out wrong?** Add it to `voice/words.txt`. Words with two readings ("I read it yesterday") are up to luck.
- **`<soft>`** is only quieter with Kokoro, which has no control for breath, and **`<whisper>`** is made by taking the pitch away.

### The sliders

| Slider | |
|---|---|
| Pitch | semitones up or down |
| Tempo | speaking rate |
| Melody | how far the pitch swings: 0 = flat, 1 = as trained |
| Robot | 0 = the clean voice, 100 = monotone in a tin can |

## Save a voice

Set the sliders, type a name under **Save as** in the Voice tab, and it appears in the Voice menu. Saving under the same name updates it. Saved voices live in this browser's localStorage; a neural one is greyed out while that voice is not installed.

## The screen

| | |
|---|---|
| **Script**, left | the line, the tag buttons, and Transmit. The chip beside the title says whose line it is: your own, a clip on the timeline, or a clip with changes not saved yet |
| **Monitor**, middle | the picture, Play all, and what the line is performed with: host, voice, background, palette, take. Click one to get to its setting |
| **Look and sound**, right | the Glitch level, and tabs for Voice, Background, Host and Takes. Takes are the lines you put on air, to replay, record or export |
| **Timeline**, bottom | the show, clip by clip |

The bar on top has the project's name, the **Project** menu (other projects, New, Open file, Save file, Delete), Undo and Export video.

## The timeline

The strip along the bottom builds a show out of clips:

- **Add to timeline** adds the line in the box with everything it is performed with: host, voice, background, glitch level. It goes at the end, or at the **+** you clicked. **+ Timeline** on a line under Takes adds that very take.
- **Click a clip** to load it into the script box and the tabs, change anything, and press **Update clip**. Click it again to get your own line and settings back.
- **Drag** clips to reorder them, or use Alt+← and Alt+→. Delete removes one. **New take** keeps the line and rolls other glitches. **Undo** takes back any of it.
- **Play all** runs the show, with a burst of static between clips. The same button stops it.
- **Export video** records the show as one file, live: a two-minute show takes two minutes. Keep the tab in front, as browsers do not draw hidden ones.

A clip is a recipe, not a recording, so it stays editable and takes next to no space. Projects live in this browser (IndexedDB). **Save file** writes one to a `.u404.json` to back up or pass on, **Open file** adds it as a new project. Custom SVGs and shaders travel inside the file; bundled hosts and neural voices do not, and where a voice is missing SAM stands in.

## Make your own host

Draw an SVG, name a few layers (`head`, `eye-l`, `eye-r`, `mouth`, …) and drop it on the monitor, or load it from the Host tab. The full convention, mouth swap sets (including Preston Blair / Rhubarb A–H), wobbly antennas and parallax depth are covered in **[docs/RIGGING.md](docs/RIGGING.md)**.

No ids? It guesses, and **Rig check** in the Host tab shows what it found. **Fix rig** lets you correct it in six clicks, and **Save rigged SVG** keeps the result.

Sample avatars live in `avatars/`; add yours to `avatars/index.json` to list it in the picker.

## Script markup

| | |
|---|---|
| `*word*` or `*a few words*` | emphasis: pitch lift, brows up, background cut, zoom in |
| `~word` | force a stutter on that word |
| `...` | long pause |
| `, ; :` | short pause |
| `. ! ?` | sentence end: background cut, question intonation on `?` |

### Inflections

With a neural voice, tags say *how* a word is spoken:

```
<rise>Really? You checked the list <slow>twice</slow>, and <whisper>nobody told me</whisper>. <long pause> Well.
```

A tag works on the next word. To cover more, close it: `<whisper>everything in here</whisper>`, as many sentences as you like. Tags are never read aloud.

| Tag | What it does | Try |
|---|---|---|
| `<rise>` | slides up: a question, disbelief | `<rise>Really?` |
| `<fall>` | slides down: final, disappointed | `Oh <fall>no.` |
| `<high>` | higher | `<high>Who, me?</high>` |
| `<low>` | lower | `<low>This is the basement.</low>` |
| `<flat>` | no melody, deadpan | `<flat>I am so excited.</flat>` |
| `<bounce>` | up and down on every word, sing-song | `<bounce>I know something you don't.</bounce>` |
| `<slow>` | slower | `Read my <slow>lips.` |
| `<fast>` | faster | `<fast>Terms and conditions apply.</fast>` |
| `<stretch>` | holds the stressed vowel | `That is <stretch>so good.` |
| `<loud>` | louder, pushed; the camera punches in | `<loud>Ho ho ho!</loud>` |
| `<soft>` | quieter, a little breathy | `<soft>Good night.</soft>` |
| `<whisper>` | whispered; the camera creeps closer | `<whisper>It was the toaster.</whisper>` |
| `<short pause>` | a beat (0.35 s) | `Wait <short pause> what?` |
| `<long pause>` | a dramatic one (1 s) | `And the winner is <long pause> nobody.` |

- **Stack them:** `<slow><low>Good evening.</low></slow>`. They add up, also with `*stars*` and `~stutters`.
- **Over a phrase,** `<rise>` and `<fall>` make one long slide, `<bounce>` starts over at every word. A slide starts over in each sentence.
- **Other spellings:** `<pause>` is `<short pause>`; `<whispers>` and `<whispering>` are `<whisper>`; `<slowly>` is `<slow>`; `<quickly>` is `<fast>`. Capitals don't matter.
- **Sounds that are not words,** like `<laugh>` or `<sigh>`, are not there: the voice never learned any. An unknown tag is skipped, with a note on the line. Writing it out works: `Ha ha ha!`
- **SAM** does the two pauses and the [zooms](#camera), and skips the rest.

The tags are also buttons under the text box: they go in at the cursor, or around the words you selected. So are the stars, the tilde and the dots (**Mark**): they work on the selected words or on the word the cursor is in, and a second click takes them off again.

To add or change one, edit `TAGS` in `src/inflect.js`: pitch contour, length, loudness, brightness and breath are numbers there.

### Camera

Zoom tags move the camera and leave the voice alone. They work with every voice, SAM included.

```
<zoom:2>Good evening. <zoom:4>The toaster has spoken. <zoom:1>More at eleven.
```

| Tag | How close |
|---|---|
| `<zoom:1>` | all the way out, the normal picture |
| `<zoom:2>` | 1.2× |
| `<zoom:3>` | 1.4× |
| `<zoom:4>` | 1.7× |
| `<zoom:5>` | 2.1×, a close-up |

- **It stays there** until the next zoom tag or the end of the line. Every line starts at `<zoom:1>`; a zoom tag in front of the first word starts it closer.
- **Closed, it goes back** to where it was: `I think <zoom:5>it's behind you</zoom>, Dave.` The buttons do this when you have words selected.
- **One zoom tag and the camera is yours:** the automatic zooms on shouts, stars and whispers stay off for that line.

The distances are `ZOOMS` in `src/inflect.js`.

### Glitches

The **Glitch level** dial (0–100) sets how often words break and how badly. Each line keeps its random seed, so **Replay** after moving the dial gives the same take with a different amount of broken. It also sets how often the camera misfires: a quick jump in and out for no reason, never at 0. **Jerky zoom** in the Host tab turns the automatic camera off; zoom tags still work.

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
src/neural.js         neural voices: script → sentences, word and mouth timing, robot effect
src/kokoro.js         phonemes in Kokoro's spelling, and its timing back in phonemes
src/inflect.js        inflection and zoom tags: the list, the parser, tag → phoneme settings; the Mark buttons
src/voice-worker.js   runs the phonemizer and a tiny-voca or Kokoro model off the main thread
src/performance.js    text → audio + timeline (renderer-agnostic), JSON/WAV export
src/rig.js            SVG → rig: naming convention, auto-guess, per-part rasterization
src/avatar2d.js       draws a rig from a pose: parallax, blinks, mouths, wobble, glitches
src/stage.js          WebGL: background shader, compositing, CRT/glitch post pass
src/backgrounds.js    shader library + palettes
src/presets.js        saved voices (localStorage)
src/project.js        projects and clips: the data, undo, files, storage (IndexedDB)
src/timeline.js       the timeline: the strip, the project menu, playing and exporting a show
src/main.js           wiring: playback, recording, rig wizard, settings, tabs
avatars/              sample hosts (+ index.json)
docs/                 RIGGING.md, PERFORMANCE.md
tools/                gen_unit404.py (generates the LED mouth set), setup_voice.sh (installs a tiny-voca voice),
                      export_voice.py (its model, with inflections), setup_kokoro.sh and export_kokoro.py (the same for
                      Kokoro), serve.py (the server)
tests/                node --test
voice/                your neural voices (not in git)
```

## Other renderers

**Export timeline** saves the take as JSON + WAV: words, visemes, head poses, glitch events and the loudness envelope. A Godot (or anything) renderer can play the exact same performance without reimplementing speech or glitches. Format: **[docs/PERFORMANCE.md](docs/PERFORMANCE.md)**.

## Credits

SAM: the original by Don't Ask Software (1982), JavaScript port [sam-js](https://github.com/discordier/sam) by Christian Schiffler, loaded from jsDelivr. See its repository for licensing.

tiny-voca: by Muhammed Nazeem, Apache-2.0. `src/voice-worker.js` is adapted from its web demo.

Kokoro: by hexgrad, Apache-2.0. `tools/export_kokoro.py` follows its `KModel`.
