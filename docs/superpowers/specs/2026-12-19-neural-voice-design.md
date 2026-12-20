# A tiny-voca voice for Unit 404

Approved 2026-12-19.

**Why:** the host should be able to speak with our own trained tiny-voca voice (REX), and still be Unit 404: glitches, lip sync, replay, clips.

**Goals**
- tiny-voca voices join the Voice menu. SAM and its presets stay, with unchanged output.
- Controls for a tiny-voca voice: pitch, tempo, pitch range, and **Robot** (0 = clean, 100 = near-monotone through a tin can; starts at 33). Throat and Mouth are SAM only.
- Whole sentences are spoken at once; stutter, buzz and dive are cut in at word boundaries.
- Lip sync from the model's own phoneme durations.
- Same script markup, same seed-stable replay, recording, and timeline export.

**Non-goals:** streaming, changes to the tiny-voca project, hosting the voice.

**Constraints**
- This repo is public and the voice is private: voice files live in `voice/`, git-ignored, copied there by a script. Without them the app is SAM only.
- No build step, no installed dependencies, everything in the browser.

**Approaches**
1. *In the browser, in a worker* (picked): the engine tiny-voca's browser extension already uses. Nothing extra to start.
2. *Local Python server*: less to load in the page, but a second thing to run every time.
3. *Word by word, like SAM*: smallest change, but a neural voice loses its sentence melody and sounds chopped.

**Builder's calls**
- Emphasis: the sentence is rendered a second time 2.5 semitones higher. Pitch does not change the durations, so the emphasized word is swapped in sample for sample.
- "404" is read "four oh four".
- The first time a tiny-voca voice is found it becomes the selected one.
