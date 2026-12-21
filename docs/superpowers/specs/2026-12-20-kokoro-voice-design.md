# Kokoro voices for Unit 404

Approved 2026-12-20.

**Why:** the host needs a better voice than tiny-voca's REX for the news show, and it has to follow the inflection tags. Kokoro can: its timing and pitch curve can be steered per phoneme, with the numbers already in `src/inflect.js`.

**Goals**
- Kokoro voices join the Voice menu. REX, SAM, saved voices and old shows stay and sound as they do now.
- Every inflection tag works on Kokoro, on single words, as do emphasis, stutter, lip sync, glitches, zooms, replay, recording and the timeline.
- Same sliders as REX: pitch, tempo, melody, robot.
- A 5-second line is ready in about a second on this computer.

**Non-goals:** Kokoro in the designer or for people who clone the repo (they get SAM, as now), voice blends, the graphics card, British voices, streaming.

**Constraints**
- No sidecar: everything runs in the page. Python is needed once, for setup.
- No build step. The model and voices live in `voice/kokoro/`, git-ignored like the rest of `voice/`.
- The weights come from the Kokoro image already on this computer, not from the Hugging Face account that was taken over in November 2026.
- tiny-voca must be set up first: its phonemizer and Pyodide in `voice/` are used for Kokoro too.

**Approaches**
1. *Re-exported Kokoro in the browser* (picked): the tags steer the model itself. Costs a setup step and about 180 MB on disk.
2. *Stock Kokoro from Hugging Face*: no setup, works anywhere, but tags would be faked on the finished audio, and there is no whisper.
3. *Calling the Kokoro container*: fastest, but a second program to keep running.

**Measured** (throwaway test, Brave, 8-bit model, am_michael)

| | 5-second line | speed |
|---|---|---|
| CPU, 1 thread | 3.4 s | 1.4x real time |
| CPU, 8 threads | 1.0 s | 4.8x real time |
| Graphics card, full 325 MB model | 0.5 s | 9.6x real time |

By ear, 8-bit is as good as full size, so 8-bit on the CPU it is.

**How it works**
- `tools/setup_kokoro.sh` runs once. In a throwaway container of the installed Kokoro image it exports the model with the inputs REX's has (`bend`, `melody`, `stretch`, `gain`, `bright`, `breath`, plus `pitch_shift` and `pitch_range`) and phoneme durations as output, makes it 8-bit, and copies the voices. It also downloads a pinned ONNX Runtime Web (1.31.1): REX's copy (1.20.1) got no faster with more threads. REX keeps its own.
- The worker REX uses gets a second model behind it. Script splitting, the phonemizer, `words.txt`, tag shaping, visemes and assembly are shared.
- A small table turns the phonemizer's symbols into Kokoro's (`eɪ` -> `A`, `tʃ` -> `ʧ`, a stress mark before the sound). One phoneme can become several Kokoro tokens; their durations are added up again, so lip sync and glitches need no changes.
- `start.sh` starts `tools/serve.py`: the same static server on port 8404, plus the two headers that allow more than one thread. Without them Kokoro still works, on one thread. Fonts and SAM allow these headers.

**Builder's calls**
- The 20 American voices, listed by name under "Kokoro". British ones are left out: the phonemizer only knows American pronunciation. So are the image's extra voices (`v0`, `inno`), which are not in the official v1.0 list.
- The selected voice does not change by itself. Kokoro's sliders start neutral, Robot at 0.
- Emphasis is a pitch lift inside the same take. REX speaks the sentence twice for it.
- `<whisper>` switches the pitch off. `<soft>` is only quieter: Kokoro has no control for breath.
- Up to 8 threads.

**Known limits**
- The phonemizer agrees with Kokoro's own on about 96% of sounds in ten test lines; most of the rest are near-identical vowels. It does get some words wrong ("I read the news yesterday" comes out as "reed", "OpenAI" as "open-eye"). `words.txt` fixes names, not words with two readings.
- Repeating the setup needs the Kokoro image. After setup, the container and image can go.

**Checks**
- Unit tests: the symbol table, tokens and durations there and back, tags landing on the right tokens, voice names in saved voices and shows.
- In Brave: every tag measured on the audio, lip sync against the durations, a mixed REX/Kokoro/SAM show exported, and REX and SAM output unchanged.
- By transcription: a paragraph comes back as written. By ear: the user.
