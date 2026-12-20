# Project mode: plan

**Goal:** clips as recipes on a timeline: add, edit, reorder, play, export as one video.
**Architecture:** `src/project.js` holds the data and its rules (pure, tested in node). `src/timeline.js` is the strip. `src/main.js` learns to put any settings on air, not only the panel's, and hands `timeline.js` a small studio interface.
**Spec:** `docs/superpowers/specs/2026-12-19-project-mode-design.md`

## Constraints
- No dependencies, no build step. SAM takes stay identical.
- While a clip is in the panel, `u404` in localStorage keeps the panel's own settings.
- Everything read from a project file goes through `readProject()`.

## Tasks
1. **Data**, `src/project.js` + `tests/project.test.mjs`
   - `lookOf(S, svg)`: the settings a clip keeps; `svg` only for `__custom`, `glsl` only for a custom pattern
   - `insert / move / drop / patch(clips, …)`, `move` by gap index; `same(a, b)`: equal text and look
   - `class Shelf(projects, openId, save)`: `project`, `clips`, `edit(clips)`, `rename`, `create`, `remove`, `open`, `undo`, `refresh(id, {dur, thumb})` (not undoable); `save(changed, removedIds)`
   - `writeProject(project)` / `readProject(text)`; `database()`: `{ all, save }` on IndexedDB
2. **On air with any settings**, `src/main.js`, `src/stage.js`
   - `on` (settings on air) beside `S` (the panel); `show(look)`, `build(m, look)`, `play()` + `stop()`, `roll()` shared by clip and show recording
   - `uSnow` in the post pass, with a short hiss
3. **The strip**, `src/timeline.js`, `index.html`, `css/style.css`
4. **Checks and docs**: end to end in Brave, README

## Review focus (each gets a test)
- A project file with a hostile name, thumbnail, avatar path or garbage numbers
- Moving a clip to the gap right before or after itself: nothing changes, and no undo step
- Clicking a clip while a line is half typed: the line comes back
- A clip whose voice or host is gone: the show goes on, with a note
- Stop during an export: no file, everything usable again
