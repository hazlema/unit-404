#!/usr/bin/env python3
"""Re-export a trained tiny-voca voice so that its inflections can be set phoneme by phoneme.

    cd /path/to/tiny-voca && .venv/bin/python /path/to/unit-404/tools/export_voice.py

tools/setup_voice.sh runs this for you. Nothing is retrained and nothing in the tiny-voca folder changes: the
pitch, length, loudness and voicing of every phoneme already pass through the model on their way to its vocoder,
and tiny-voca's own export (tiny_voca/export.py, which this builds on) only offers them for a sentence as a whole.

Besides the stock inputs, the model written to voice/assets/model.onnx takes, for N phonemes:
    bend     float32 [1, N, 3]  added to log F0 at the start, middle and end of the phoneme
    melody   float32 [1, N]     scales the pitch movement, on top of pitch_range (0 = flat)
    stretch  float32 [1, N]     scales the length
    gain     float32 [1, N]     natural log of a loudness factor
    bright   float32 [1, N]     0 = as it is .. 0.8 = the highs stand out, as in a raised voice
    breath   float32 [1, N]     0 = voice, 1 = whisper
Zeros (ones for melody and stretch) give exactly what the stock model gives.
"""

import json
import math
import sys
import warnings
from pathlib import Path

import torch
import torch.nn.functional as F

sys.path.insert(0, str(Path.cwd() / "src"))
from tiny_voca.export import INPUTS, OUTPUTS, Exportable, example_inputs  # noqa: E402
from tiny_voca.infer import load_model  # noqa: E402

EXTRA = ("bend", "melody", "stretch", "gain", "bright", "breath")
NEUTRAL = (0.0, 1.0, 1.0, 0.0, 0.0, 0.0)


def neutral(n):
    return tuple(torch.full((1, n, 3) if name == "bend" else (1, n), value) for name, value in zip(EXTRA, NEUTRAL))


class Inflectable(Exportable):
    """``Exportable`` with the prosody of every token adjustable. ``forward`` follows the one it replaces step by step."""

    def forward(self, tokens, stress, voice, speed, pitch_shift, pitch_range, bend, melody, stretch, gain, bright, breath, noise=None):
        m = self.model
        c = m.config
        token_mask = torch.ones_like(tokens, dtype=torch.bool)
        hidden = m.encoder(m.tokens(tokens) + m.stress(stress) + m.voices(voice)[:, None], token_mask)
        output = m.duration(hidden, token_mask)
        frames = torch.round((torch.exp(output[..., 0].clamp(0, math.log1p(400))) - 1) / speed * stretch).long().clamp_min(1)
        present = m.phone_tokens[tokens] | (output[..., 1] > 0)
        durations = torch.where(present, frames, torch.zeros_like(frames))
        ends = durations.cumsum(1)
        total = ends[0, -1]
        frame = torch.arange(total, device=tokens.device)[None]
        index = (ends[:, None, :] <= frame[:, :, None]).sum(-1)
        owned = durations.gather(1, index).clamp_min(1)
        offset = frame - (ends.gather(1, index) - durations.gather(1, index))
        relative = (offset.to(hidden.dtype) + 0.5) / owned
        features = torch.stack((relative, 1 - relative, torch.log1p(owned.to(hidden.dtype)) / 4), dim=-1)
        expanded = hidden.gather(1, index[..., None].expand(-1, -1, hidden.shape[-1]))
        expanded = expanded + m.frame_position(features) + m.frame_voices(voice)[:, None]
        frame_mask = torch.ones_like(frame, dtype=torch.bool)
        prosody_hidden = m.prosody_stack(expanded, frame_mask)
        prosody = m.prosody_head(prosody_hidden)
        vowel = m.vowel_tokens[tokens].gather(1, index)
        voicing = torch.where(vowel, prosody[..., 1].clamp_min(2.0), prosody[..., 1])
        voiced = (voicing > 0).to(prosody.dtype)
        mean = (prosody[..., 0] * voiced).sum(1, keepdim=True) / voiced.sum(1, keepdim=True).clamp_min(1)
        # The sentence's own melody, then the bend: a line from start to middle to end of the phoneme.
        own = bend.gather(1, index[..., None].expand(-1, -1, 3))
        bent = torch.where(relative < 0.5, own[..., 0] + (own[..., 1] - own[..., 0]) * 2 * relative,
                           own[..., 1] + (own[..., 2] - own[..., 1]) * (2 * relative - 1))
        pitch = mean + (prosody[..., 0] - mean) * pitch_range * melody.gather(1, index) + bent
        condition = torch.stack((pitch.clamp(-2.0, 1.5), voiced, prosody[..., 2].clamp(-4.5, 3.0)), dim=-1)
        acoustic = m.acoustic_stack(prosody_hidden + m.prosody_projection(condition), frame_mask)
        f0 = (c.pitch_reference_hz * torch.exp(pitch + pitch_shift)).clamp(c.f0_min, c.f0_max)
        self._breath = self._smooth(breath.gather(1, index))
        audio = self._vocoder(acoustic, f0, total, noise)
        # Brightness: part of the previous sample is taken off, which thins out the lows; the division brings them back.
        bright = self._smooth(bright.gather(1, index))
        audio = (audio - bright * F.pad(audio, (1, 0))[:, :-1]) / (1 - bright)
        return audio * torch.exp(self._smooth(gain.gather(1, index))), durations

    def _smooth(self, frames):
        """One value per frame -> one per sample, in straight lines from frame to frame: no steps, no clicks."""
        following = torch.cat((frames[:, 1:], frames[:, -1:]), dim=1)
        return (frames[..., None] * (1 - self.ramp) + following[..., None] * self.ramp).reshape(1, -1)

    def _pulses(self, f0):
        """A whisper is the same mouth with air instead of vocal cords: hiss goes into the filters that shape the
        pulses, so the vowels stay. The hiss is thin at the bottom, as in a real whisper."""
        pulses = super()._pulses(f0)
        white = torch.randn_like(pulses)
        hiss = 0.8 * (white - 0.75 * F.pad(white, (1, 0))[:, :-1])
        return pulses * (1 - self._breath) + hiss * self._breath


def matching_checkpoint(config):
    """The checkpoint the installed voice was made from: same voices, same training step."""
    for path in sorted(Path("runs").glob("*/inference.pt")):
        state = torch.load(path, map_location="cpu", weights_only=True)
        if state.get("step") == config["step"] and list(state["config"]["speakers"]) == config["voices"]:
            return path
    return None


def main():
    assets = Path(__file__).resolve().parent.parent / "voice" / "assets"
    config = json.loads((assets / "config.json").read_text(encoding="utf-8"))
    checkpoint = matching_checkpoint(config)
    if not checkpoint:
        sys.exit(f"No runs/*/inference.pt here matches the installed voice ({', '.join(config['voices'])}, step {config['step']}).")
    model = load_model(checkpoint, "cpu", check_frontend=False)
    inputs = example_inputs()
    inputs = (*inputs, *neutral(inputs[0].shape[1]))
    axes = {name: {1: "tokens"} for name in ("tokens", "stress", "durations", *EXTRA)} | {"audio": {1: "samples"}}
    fresh = assets / "model.onnx.new"
    with torch.no_grad(), warnings.catch_warnings():
        warnings.simplefilter("ignore")  # the exporter's remarks on tiny-voca's own layers
        torch.onnx.export(Inflectable(model).eval(), inputs, str(fresh), input_names=[*INPUTS, *EXTRA], output_names=list(OUTPUTS),
                          dynamic_axes=axes, opset_version=17, do_constant_folding=True, dynamo=False)
    fresh.replace(assets / "model.onnx")
    print(f"Inflections: on ({checkpoint}, step {config['step']})")


if __name__ == "__main__":
    main()
