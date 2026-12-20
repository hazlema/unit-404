# Project mode: clips on a timeline

Approved in chat, 2026-12-19.

**Why.** Single lines work; now they should add up to a show (a holiday special) that can be rearranged, watched through and exported as one video.

**What a clip is.** Its recipe, not a recording: text, seed, host, voice with its sliders, background, palette, glitch level, zoom, stepped motion. A custom SVG or shader is copied into the clip. The sound is made again when it is needed.

| Approach | Trade-off |
|---|---|
| **Recipes (picked)** | editable, tiny, survive a reload; spoken again before playing |
| Finished videos | play at once, but cannot be edited, fill the browser's storage, and joining them needs a video encoder |
| Recipe plus cached video | best of both on paper, twice the state to keep in step |

**What you can do**
- Switch Project mode on: a strip appears under the TV. Off, the app is as it was.
- Add the current line at the end, or at the **+** you clicked; or add a take from the log, exactly as it was heard.
- Click a clip: it loads into the panel. Change anything, then **Update clip**. Changes not saved wait on the clip; clicking it again puts your own line and settings back.
- Drag to reorder (or Alt+arrows), duplicate, new take (new seed), delete, undo.
- Play one clip or all of them, with a burst of static between clips, and stop at any time.
- Export one video. It records live, so it takes as long as the show. The tab has to stay visible.
- Several named projects, kept in this browser; save one as a file and open it again.

**Constraints.** No build step, no dependencies. The panel's own settings must never be lost to a clip. A project file may come from somebody else: nothing in it is trusted.

**Not now:** trimming, transitions to choose from, music, overlapping clips, redo.

**Left to the builder:** layout details, storage (IndexedDB: custom SVGs outgrow localStorage).
