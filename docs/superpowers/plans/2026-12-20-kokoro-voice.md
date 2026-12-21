# Kokoro Voice Implementation Plan

**Goal:** Unit 404 speaks with 20 Kokoro voices that follow every inflection tag; REX and SAM unchanged.
**Architecture:** the worker that runs REX gets a second model behind it. Script splitting, phonemizer, tag shaping and assembly stay shared; a small pure module translates phonemes to Kokoro's tokens and its timing back.
**Tech stack:** ES modules, ONNX Runtime Web 1.31.1, Pyodide (there already); Python and Docker for setup only.
**Spec:** `docs/superpowers/specs/2026-12-20-kokoro-voice-design.md`
**Execution:** natively, in one session.

## Global constraints
- `voice/` is never committed. No build step, no installed dependencies; tests run with `node --test`.
- Voice ids: `kokoro:am_michael`, `neural:REX` (as now). Model, voices and runtime in `voice/kokoro/`.
- Weights: the installed image, `kokoro-v1_0.pth` with sha256 `496dba11…ad1e4`. Runtime files are pinned by sha256 as well.
- SAM's audio is the same, byte for byte, as before. REX's model adds random breath noise to every take, so there: same length, same timeline.

## Measured, and what follows from it
- Kokoro's durations lag the sound by about 50 ms; its own code corrects by 3 frames. So do we.
- A space is a token of 25..100 ms. Half goes to each neighbour, as in Kokoro's own code, or the mouth would shut between words.
- Silence around a sentence: Kokoro 400 ms before and 500+ after, REX 60 and 330. Kokoro is trimmed to match.

## Review focus
- A sentence longer than the model takes (510 tokens): cut at a comma, not a crash.
- A script with nothing to say (emoji): the usual note.
- Kokoro picked while REX is still warming up: Kokoro warms up next.
- The page served without the two headers: works, on one thread.
- A show with Kokoro clips on a computer without Kokoro: SAM stands in, with the usual note naming the voice.

## Tasks
- [x] **1. Phonemes to tokens and back, `src/kokoro.js`** (pure). Test: `tests/kokoro.test.mjs`.
  - `toTokens({ ids, stress }, names, vocab) -> { tokens, owner }`: 0 at both ends; stress mark before its sound; `eɪ aɪ ɔɪ oʊ aʊ tʃ dʒ` -> `A I Y O W ʧ ʤ`; `ɚ` -> `əɹ`, `ɜː` -> `ɜɹ`, but one `ɹ` where another follows; `ɾ` -> `T`, at the end of a word `t`; `ʔ` -> `t`; `n̩` -> `ᵊn`, after `ʔ` `n`; a space after punctuation. Every speech sound gets at least one token.
  - `perToken(settings, owner)`: the settings of `inflect.js` `shape()` per token; a sound's `bend` runs on over its tokens.
  - `emphasize(settings, words, emph, by, n)`: adds `by` to the bend of emphasized words; `settings` may be null.
  - `timing(frames, owner, ids, names) -> halves per phoneme` (300 samples each): spaces shared out, 6 halves moved from front to back.
  - `trim(audio, halves, ids, names) -> { audio, durations }`: at most 4 halves in front and 26 behind.
  - Found while measuring: `settle(...)` hands the silence Kokoro hides in the last sound before a mark to the mark; `level(audio, factor)` brings every voice to tiny-voca's loudness, with factors from the setup (`config.json`, `gains`).
- [x] **2. Setup, `tools/setup_kokoro.sh` and `tools/export_kokoro.py`.** Writes `voice/kokoro/{model.onnx, config.json, voices/*.bin, ort/*}`. `config.json`: `{ sample_rate: 24000, hop: 300, voices, vocab, model: { max_tokens } }`. Stops with a clear message when Docker, the image, uv or REX's phonemizer is missing. Leaves an existing `voice/kokoro/` alone until the new one is complete.
- [x] **3. Server, `tools/serve.py`, and `start.sh`.** `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: credentialless`, `Cache-Control: no-cache`. Check: headers, and the app is `crossOriginIsolated` with fonts and SAM loaded.
- [x] **4. Engines, `src/neural.js`, `src/presets.js`, `src/voice-worker.js`.** `ENGINES`, `engineOf(voice)`, `NeuralVoice.find(engine)`; saved voices and clips keep a Kokoro voice with its sliders (Robot starts at 0). Tests: `tests/neural.test.mjs`, `presets.test.mjs`, `project.test.mjs`.
- [x] **5. App, `src/main.js`.** Menu groups, notes, warming up, first visit.
- [x] **6. Checks in Brave:** each tag measured, transcription, mixed show exported, REX and SAM unchanged, no headers, every review focus line.
- [x] **7. README, credits.**
