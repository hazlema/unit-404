# Performance timeline format

**Export timeline** on any line in the Takes tab saves two files: `*.wav` (16-bit mono; 22050 Hz with SAM, 24000 Hz with a neural voice) and `*.json`, described here. This is the contract between the speech/glitch engine and any renderer: the web stage, a Godot scene, a Blender driver script, whatever.

Everything a renderer needs is precomputed. No speech logic, no randomness: given the same JSON and WAV, every renderer shows the same take.

```jsonc
{
  "format": "unit404-performance",
  "version": 1,
  "text": "Resistance, is *futile*.",
  "seed": 123456789,          // with `settings`, reproduces this take exactly
  "settings": { "pitch": 60, "speed": 92, "throat": 190, "mouth": 190, "glitch": 45 },
  "sampleRate": 22050,        // 24000 with a neural voice
  "duration": 3.6616,         // seconds; matches the WAV

  "segments": [               // what is being said, when
    {
      "t0": 0.15, "t1": 0.71,
      "kind": "word",         // word | stutter | buzz | dive
      "word": "Resistance",
      "emphasis": false,
      "span": [0, 1],         // which part of the word this segment plays (0..1)
      "visemes": [            // over the whole word; map through `span`
        { "from": 0, "to": 0.08, "viseme": "open", "phoneme": "RX" }
      ]
    }
  ],

  "poses": [                  // head keyframes, radians
    { "t": 0.15, "dur": 0.12, "yaw": -0.08, "pitch": 0.03, "roll": 0.05 },
    { "t": 1.20, "dur": 0.02, "yaw": 0.1, "pitch": 0.06, "roll": -0.2, "shakeUntil": 1.55 }
  ],

  "zooms": [                  // camera: from t on, the picture is z times closer (1..1.1, with zoom tags up to 2.1)
    { "t": 2.10, "z": 1.04 },
    { "t": 2.17, "z": 1.08 },
    { "t": 2.95, "z": 1 }
  ],

  "reads": [                  // the host looks down and reads from a sheet of paper
    { "t0": 1.40, "t1": 2.95 }
  ],

  "events": [                 // instantaneous cues
    { "t": 0.15, "type": "bg", "pattern": 3, "palette": 5 },
    { "t": 0.90, "type": "glitch", "amp": 0.62 },
    { "t": 0.90, "type": "spark" },
    { "t": 1.20, "type": "buzz" },
    { "t": 2.10, "type": "emphasis", "dur": 0.48 },
    { "t": 2.60, "type": "dive" }
  ],

  "envelope": { "rate": 60, "values": [0, 0.12, 0.9] }  // loudness 0..1 per 1/60 s
}
```

With a neural voice, `settings.voice` is `"neural:<name>"` (tiny-voca) or `"kokoro:<name>"` and its sliders are in `settings.neural`; `phoneme` is an IPA symbol instead of a SAM code; a segment's `word` can hold words the voice runs together (`"I am"`); and the seed reproduces the timing and the glitches, while the breath noise in the voice differs a little from one rendering to the next. `text` is the script as typed, tags included; what they did is already in the sound, the timing and `zooms`.

## Sampling it

**Mouth at time `t`:**
1. Find the segment with `t0 <= t < t1`. None means silence: closed mouth.
2. `f = span[0] + (span[1] - span[0]) * (t - t0) / (t1 - t0)`. For `buzz` segments use `f = span[0]` (the mouth freezes).
3. The viseme whose `from <= f < to` is the shape. Openness = `envelope.values[floor(t * 60)]`. Below ~0.08, treat it as closed.

**Visemes:** `closed` (M B P), `mid`, `wide` (EE, EH), `round` (OO, OH, W), `open` (AH), `teeth` (S T D N CH), `fv` (F V).

**Head pose at `t`:** walk `poses` in order up to `t`. Each one eases from the current pose to its target over `dur` with ease-in-out, then holds. While `t < shakeUntil`, add a fast jitter (the web stage uses `yaw += sin(t*90)*0.04`, `roll += cos(t*77)*0.05`). For the 1985 look, sample at `floor(t*10)/10`.

**Zoom at `t`:** the `z` of the last entry in `zooms` at or before `t`, or 1. Do not ease: the jumps are the point. Scale the host and the background together around the middle of the head, and leave overlays alone.

**Reading at `t`:** from `t0` to `t1` the host looks down. Get there in 0.25 s (a read that starts at 0 is down already) and come back up in 0.2 s after `t1` (one that ends at `duration` stays down). The web stage adds 0.3 to the pitch, halves the yaw, half closes the lids, and moves the eyes down and along the lines.

**Segment kinds:**
- `word`: normal speech.
- `stutter`: a repeated chunk; flicker an eye or jerk the head.
- `buzz`: a looped grain (robotic hiccup); X eyes, freeze the mouth, max screen tear.
- `dive`: the voice slows and drops (power-down); droop the eyes and head.

**Events:** `bg` = cut the background (indexes into your own pattern/palette lists, modulo their length); `glitch` = screen-tear impulse of strength `amp` (decay it yourself, ~0.04 per second in the web stage); `spark` = particle burst; `emphasis` = brows up, eyes wide for `dur` seconds.

## Godot sketch

```gdscript
var perf = JSON.parse_string(FileAccess.get_file_as_string("res://take.json"))
$Audio.stream = load("res://take.wav")
$Audio.play()

func _process(_dt):
    var t = $Audio.get_playback_position() + AudioServer.get_time_since_last_mix()
    # mouth: find segment, map span, pick viseme; head: ease through poses; fire events crossed since last frame
```

For frame-perfect video, run the scene under Godot's Movie Maker mode (`--write-movie out.avi`). Then derive `t` from the frame count instead of the audio clock.
