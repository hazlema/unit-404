# Working on the app

Plain JavaScript modules: no build step and no dependencies. Change a file, reload the page.

```sh
sh start.sh      # the app, on http://localhost:8404
node --test      # the tests
```

## Where things are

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
src/backgrounds.js    finds and loads the backgrounds; palettes
src/presets.js        saved voices (localStorage)
src/profiles.js       profiles: the Profile tab and the window that makes them
src/cast.js           where profiles are kept: projects/profiles.json, or the browser (IndexedDB)
src/project.js        projects and clips: the data, undo, the file format, names
src/shows.js          where projects are kept: the folder projects/, or the browser (IndexedDB)
src/timeline.js       the timeline: the strip, the projects in the top bar, playing and exporting a show
src/main.js           wiring: playback, recording, rig wizard, settings, tabs
avatars/              the hosts (+ index.json)
backgrounds/          the backgrounds, one .glsl file each
docs/                 the guides, and the picture in the README
tools/                serve.py (the server, and its API for projects/), newsroom.py (shows made by an agent: the guide,
                      and the checks), facts.mjs and facts.json (what it knows about tags and voices), setup_voice.sh
                      and export_voice.py (install a tiny-voca voice, with inflections), setup_kokoro.sh and
                      export_kokoro.py (the same for Kokoro), gen_unit404.py (generates the LED mouth set)
tests/                node --test
voice/                your neural voices (not in git)
projects/             your shows (not in git)
```

## Tags and zooms

To add or change a tag, edit `TAGS` in `src/inflect.js`: pitch contour, length, loudness, brightness and breath are numbers there. The zoom distances are `ZOOMS` in the same file. Then run `node tools/facts.mjs`, which writes the tags and voices down for the server. Tests check that this was done and that the README lists every tag.

## Backgrounds

The app finds the files in `backgrounds/` through the server's folder listing. On a server that does not list folders, such as GitHub Pages, only the 15 that come with the app are found.

Clips remember a background by its file name. After you rename or delete the file, they play with the first one in the menu, and a note says so. A new file joins the auto-cycle: in existing shows it takes over a few of the cuts, and the rest stay as they are.

## Shows made by an agent

`GET /api/guide` is written fresh for every request by `tools/newsroom.py`, from the hosts, voices, backgrounds and profiles that are there. `POST /api/shows` takes a name and a list of clips, checks all of it, and answers with every mistake at once, so that an agent can fix them in one go. The result is an ordinary project. The page looks for new files every three seconds and works out the lengths and pictures of the clips itself.

A host that is a second drawing of somebody else has `"as"` in `avatars/index.json`, with the file of the first one. It gets the same voice when nothing else is known.

## Projects

Every project is `projects/<name>.u404.json`. Any other `.json` in there is on the list too, and one that is not a show says so when it is opened. The API for the folder is described at the top of `tools/serve.py`; it only answers the app itself, on the computer it runs on.

When another program changes the project that is open, the app loads it again. When both changed it, both are kept, the app's version under the next free name.

With another server than `tools/serve.py` there is no such API, and projects and profiles live in the browser (IndexedDB). They are copied into the folder the next time the app runs from `start.sh` at the same address. Such a server also needs a Ctrl+Shift+R after an update, or the browser may keep old scripts.
