# Neural Voice Implementation Plan

**Goal:** Unit 404 speaks with a tiny-voca voice, with SAM unchanged.
**Spec:** `docs/superpowers/specs/2026-12-19-neural-voice-design.md`
**Executed:** natively, in one session.

## Global constraints
- `voice/` is never committed. No new dependencies; tests run with `node --test`.
- With no `speech` argument, `buildPerformance` gives byte-identical audio and timeline to commit 9426da5.

## Review focus
- Text with nothing to say (emoji, other scripts): a note, not a crash.
- Words the phonemizer merges ("have been") or multiplies ("404"): every word still maps to audio.
- Decimals and abbreviations ("3.5", "Dr. Smith") do not end a sentence.
- A second Transmit while the voice is still loading: ignored, as while on air.
- A voice that was selected but is no longer installed: back to SAM.

## Tasks
- [x] **1. Script and timing, `src/neural.js` (pure part).** `parseScript(text) -> [{chunks: [{w, say, emph, force}], end, q, x, long}]`; `units(piece, config) -> [{chunks, from, to, vis}]`; `robot(samples, rate, amount)`; `assemble(script, pieces, config, amount) -> {sampleRate, toks}`. Test: `tests/neural.test.mjs`.
- [x] **2. Timeline, `src/performance.js`.** `buildPerformance(text, seed, S, counts, speech = null)`; performances carry `sampleRate`. Test: `tests/performance.test.mjs`, plus the SAM baseline.
- [x] **3. Worker, `src/voice-worker.js`, and `tools/setup_voice.sh <tiny-voca folder>`.** In: `load`, `speak {id, utterances, lift, voice, speed, shift, range}`. Out: `status`, `ready`, `spoken {id, pieces}`, `error`.
- [x] **4. Wiring, `src/main.js`, `index.html`, `css/style.css`.** Menu, sliders, async prepare before playing, recording or exporting. Checked in Chrome.
- [x] **5. Docs:** README, PERFORMANCE.md.
