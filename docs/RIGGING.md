# Rigging an avatar

An avatar is a plain SVG. The rig is just **element ids**: name your layers, and the parts move. Anything you don't name stays put (or rides along with the head; see "What moves").

Works with Inkscape (`id` or layer label), Illustrator (layer/group names export as ids), Figma (frame/group names export as ids), or a text editor.

Recommended canvas: `viewBox="0 0 600 700"`, head in the upper two thirds, body running off the bottom edge. Any size works; the stage fits the whole drawing to the screen, bottom-aligned.

## The names

| id | What it does | Required? |
|---|---|---|
| `head` | Turns, nods, tilts. Everything inside it moves with it. | No. Without it, everything that isn't `body`/`backdrop` acts as the head. |
| `neck` | A tiny invisible shape marking the head's pivot point. | No. Default: bottom-center of the head. |
| `body` | Stays still (slight breathing). | No |
| `backdrop` | Stays still, drawn behind. | No |
| `eye-l`, `eye-r` | Blink (squash), look around, widen on emphasis. **l/r = left/right side of the image.** | Recommended |
| `brow-l`, `brow-r` | Lift and tilt on emphasized words. | No |
| `mouth` | A single mouth, squashed and stretched procedurally. **Draw it open**: closed = squashed to a line. | One of these two |
| `mouth-closed` `mouth-mid` `mouth-wide` `mouth-round` `mouth-open` `mouth-teeth` `mouth-fv` | A swap set: one shape per viseme, shown one at a time. | One of these two |
| `eyes-x` | Replaces both eyes during a buzz glitch (X_X, static, a "?" — your call). | No |
| `spark` | Where sparks fly from during glitches. | No |
| anything with `data-wobble` (or an id starting `antenna`) | Springy secondary motion: antennas, ears, hair, a loose bolt. | No |

Names are forgiving: `eye-l`, `eyeL`, `left_eye`, `Eye Left` all work. Matching ignores case, spaces, dashes and underscores. You can also use `data-role="eye-l"` if your tool mangles ids.

### Mouth swap sets

You don't need all seven. Missing shapes fall back to the closest one you drew (e.g. no `mouth-round`, so `mouth-open` is used).

**Preston Blair / Rhubarb sets work too:** `mouth-a` … `mouth-h`, `mouth-x`. They map as A→closed (M/B/P), B→teeth, C→mid/wide, D→open, E/F→round, G→fv, H→mid, X→rest.

Shapes that are hidden in your file (`visibility="hidden"`) are fine. The renderer controls visibility, so hide all but one to keep the file readable in an editor.

## Optional attributes

| attribute | on | meaning |
|---|---|---|
| `data-depth="0..1"` | any part | Parallax amount when the head turns. 0 = moves with the head outline, 1 = slides the most (features "in front"). Defaults: eyes and brows 1, mouth 0.9, wobblers 0.25. |
| `data-wobble="1"` | any group | Makes it springy; the number is stiffness (0.5 floppy, 2 stiff). |
| `data-pivot` | wobblers | `bottom` (default), `top`, `center`, `left`, `right`, or `x,y` in drawing coordinates. |

## What moves

- **Head turns are 2.5D:** the head skews and narrows a little, and parts slide sideways by their depth. Features in front slide more than the outline, which reads as a turn.
- **Hierarchy follows your groups:** a part nested inside another part moves with it. Face parts that aren't inside `head` still follow the head.
- **Z-order is document order**, but a part is always drawn above the part that contains it. Put things that should sit *behind* the head (like antennas) outside the `head` group, before it.
- **Unnamed content** goes on a base layer. If you have a `head`, the base layer is static; if you don't, the base layer *is* the head.

## Something in their hands

Draw it in the `body` group, after the clothes: it is then in front of the body and behind the chin. As a group of its own with `data-wobble` it shakes a little when the host moves:

```xml
<g id="body">
  <!-- the clothes -->
  <g id="paper" data-wobble="2.4" data-depth="0" data-pivot="300,760"> <!-- the paper and the hands --> </g>
</g>
```

`avatars/anna-paper.svg` is an example. The `<read>` tag in a script makes a host look down at it: the head drops, the lids half close and the eyes follow the lines. That works with any rig that has a head and eyes.

## No ids at all?

Drop it in anyway. The auto-rig guesses:
- **body:** top-level shapes in the bottom ~45% that span most of the width
- **backdrop:** a top-level shape covering ~the whole canvas
- **eyes:** the best-matched pair of similar shapes in the upper head, symmetric about the center (pupils and highlights inside them come along)
- **mouth:** a centered shape below the eyes

**Rig check** in the Host tab shows what was named, what was guessed (yellow), and what's missing. **Fix rig** walks you through six clicks (head, eyes, mouth, body, neck) and **Save rigged SVG** gives you the file back with ids written in, so you only do it once.

## Tips

- Group each feature: `<g id="eye-l">` holding the white, pupil and highlight. Then blink squashes all of it together.
- Keep eyes as separate shapes from the face, not cut out of it, or the hole stays behind when they blink.
- Leave a little drawing under the mouth (a dark shape) if your single `mouth` is a lip outline; squashing reveals what's behind it.
- Text works, but only with fonts installed on the viewer's machine. Convert text to paths for anything important.
- External images and scripts are stripped. Embedded `data:image/...` images are kept.
