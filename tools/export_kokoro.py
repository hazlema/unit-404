#!/usr/bin/env python3
"""Export Kokoro so that its inflections can be set token by token. tools/setup_kokoro.sh runs this, in two steps:

    export_kokoro.py export OUT        inside the Kokoro image: OUT/full.onnx, OUT/config.json, OUT/voices/*.bin
    export_kokoro.py shrink OUT        on this computer (onnx, onnxruntime): OUT/model.onnx, 8-bit, tried out; every
                                       voice's loudness goes into OUT/config.json

A Kokoro that was set up before 21 December 2026 swallows short sentences ("Well."). To repair it where it is:

    uv run --no-project --python 3.12 --with onnx==1.19.1 python tools/export_kokoro.py mend voice/kokoro

Nothing is retrained. Kokoro works out a length for every token and a pitch curve before its decoder makes the sound;
its own export hides both. forward() below is KModel.forward_with_tokens with the settings of src/inflect.js put in
between, the same ones tools/export_voice.py gives a tiny-voca voice. For N tokens, the 0 at both ends included:

    input_ids  int64 [1, N]        style  float32 [1, 256]     speed, pitch_shift (log), pitch_range  float32 [1]
    bend       float32 [1, N, 3]   added to log F0 at the start, middle and end of the token
    melody, stretch, gain (log), bright, breath    float32 [1, N]

Out: audio [samples] at 24 kHz, and durations [N] in frames of 600 samples.
"""

import hashlib
import json
import os
import sys
from pathlib import Path

MODEL = Path("/app/api/src/models/v1_0")
VOICES = Path("/app/api/src/voices/v1_0")
WEIGHTS = "496dba118d1a58f5f3db2efc88dbdc216e0483fc89fe6e47ee1f2c53f18ad1e4"  # sha256 of kokoro-v1_0.pth
AMERICAN = """af_alloy af_aoede af_bella af_heart af_jessica af_kore af_nicole af_nova af_river af_sarah af_sky
              am_adam am_echo am_eric am_fenrir am_liam am_michael am_onyx am_puck am_santa""".split()
INPUTS = ("input_ids", "style", "speed", "pitch_shift", "pitch_range", "bend", "melody", "stretch", "gain", "bright", "breath")
MOST = 510  # tokens the model takes, without the two at the ends
SAMPLE = "ɡˈʊd ˈivnɪŋ. ɐ lˈOkᵊl tˈOstəɹ dəklˈɛɹz ˌɪndəpˈɛndᵊns. mˈɔɹ æt əlˈɛvᵊn."  # to compare the voices by
LOUD = -17  # dB while speaking: as loud as tiny-voca. Kokoro's voices are up to 8 dB below that, each at its own level.


def example(n):
    import numpy as np

    flat = lambda v, *shape: np.full(shape or (1, n), v, np.float32)
    return dict(input_ids=np.array([[0, *(43 + i % 40 for i in range(n - 2)), 0]], np.int64), style=flat(0, 1, 256), speed=flat(1, 1), pitch_shift=flat(0, 1),
                pitch_range=flat(1, 1), bend=flat(0, 1, n, 3), melody=flat(1), stretch=flat(1), gain=flat(0), bright=flat(0), breath=flat(0))


def export(out):
    os.environ["HF_HUB_OFFLINE"] = "1"  # everything is in the image
    import warnings

    import torch
    from kokoro import KModel

    digest = hashlib.sha256((MODEL / "kokoro-v1_0.pth").read_bytes()).hexdigest()
    if digest != WEIGHTS:
        sys.exit(f"The weights in this image are not the Kokoro v1.0 this was made for (sha256 {digest}).")

    class Inflectable(torch.nn.Module):
        def __init__(self, k):
            super().__init__()
            self.k = k

        def forward(self, input_ids, style, speed, pitch_shift, pitch_range, bend, melody, stretch, gain, bright, breath):
            k, s, n = self.k, style[:, 128:], input_ids.shape[1]
            lengths = torch.full((1,), n, dtype=torch.long)
            mask = torch.gt(torch.arange(n)[None] + 1, lengths[:, None])
            d = k.predictor.text_encoder(k.bert_encoder(k.bert(input_ids, attention_mask=(~mask).int())).transpose(-1, -2), s, lengths, mask)
            length = torch.sigmoid(k.predictor.duration_proj(k.predictor.lstm(d)[0])).sum(-1) / speed
            durations = torch.round(length * stretch).clamp(min=1).long()[0]
            index = torch.repeat_interleave(torch.arange(n), durations)
            frames = index.shape[0]
            alignment = torch.zeros((n, frames))
            alignment[index, torch.arange(frames)] = 1
            f0, energy = k.predictor.F0Ntrain(d.transpose(-1, -2) @ alignment[None], s)

            # Two pitch values per frame. Whose is each, and how far into its token?
            points = f0.shape[-1]
            at = torch.arange(points)
            owner = index[torch.div(at, 2, rounding_mode="floor")]
            start = (torch.cumsum(durations, 0) - durations).float()
            x = (((at.float() + 0.5) / 2 - start[owner]) / durations[owner].float()).clamp(0, 1)
            own = bend[0][owner]
            bent = torch.where(x < 0.5, own[:, 0] + (own[:, 1] - own[:, 0]) * 2 * x, own[:, 1] + (own[:, 2] - own[:, 1]) * (2 * x - 1))
            f0 = f0[0]
            voiced = f0 > 40
            pitch = torch.log(f0.clamp(min=1))
            mean = (pitch * voiced.float()).sum() / voiced.float().sum().clamp(min=1)
            pitch = mean + (pitch - mean) * pitch_range * melody[0][owner] + bent + pitch_shift
            # Without a pitch the decoder makes the sound from hiss: a whisper.
            f0 = torch.where(voiced, torch.exp(pitch), f0) * (breath[0][owner] < 0.5).float()
            asr = k.text_encoder(input_ids, lengths, mask) @ alignment[None]
            audio = k.decoder(asr, f0[None], energy, style[:, :128]).reshape(-1)

            # Loudness and brightness, in straight lines from point to point (300 samples): no steps, no clicks.
            sample = torch.arange(audio.shape[0])
            point = torch.div(sample, 300, rounding_mode="floor").clamp(max=points - 1)
            ramp = (sample % 300).float() / 300

            def smooth(values):
                values = values[0][owner]
                return values[point] * (1 - ramp) + torch.cat((values[1:], values[-1:]))[point] * ramp

            bright = smooth(bright)
            audio = (audio - bright * torch.cat((audio[:1] * 0, audio[:-1]))) / (1 - bright)
            return audio * torch.exp(smooth(gain)), durations

    (out / "voices").mkdir(parents=True, exist_ok=True)
    for name in AMERICAN:  # one style per length of text: 510 x 256
        torch.load(VOICES / f"{name}.pt", map_location="cpu", weights_only=True).numpy().astype("<f4").tofile(out / "voices" / f"{name}.bin")
    kokoro = KModel(repo_id="hexgrad/Kokoro-82M", config=str(MODEL / "config.json"), model=str(MODEL / "kokoro-v1_0.pth"), disable_complex=True).eval()
    config = {"sample_rate": 24000, "hop": 300, "voices": AMERICAN, "vocab": kokoro.vocab, "model": {"max_tokens": MOST}}
    (out / "config.json").write_text(json.dumps(config, ensure_ascii=False), encoding="utf-8")
    per_token = {name: {1: "tokens"} for name in ("input_ids", *INPUTS[5:])}
    with torch.no_grad(), warnings.catch_warnings():
        warnings.simplefilter("ignore")  # the exporter's remarks on Kokoro's own layers
        torch.onnx.export(Inflectable(kokoro).eval(), tuple(torch.from_numpy(v) for v in example(40).values()), str(out / "full.onnx"),
                          input_names=list(INPUTS), output_names=["audio", "durations"], opset_version=17, dynamo=False,
                          dynamic_axes=per_token | {"audio": {0: "samples"}, "durations": {0: "tokens"}})


def mend(out):
    """Kokoro's decoder takes the angle of (x, y), which the exporter writes as atan(y / x). In near silence the 8-bit model
    rounds both to 0, and 0 / 0 is not a number. In a browser that often spreads over the whole sentence, the more so the
    shorter it is, and nothing is heard. So divide by next to nothing instead: the angle is then 0, as it should be."""
    import numpy as np
    import onnx
    from onnx import helper, numpy_helper

    model = onnx.load(out / "model.onnx")
    graph = model.graph
    if any(i.name == "angle_tiny" for i in graph.initializer):
        return print("Already mended.")
    angles = {i for n in graph.node if n.op_type == "Atan" for i in n.input}
    found = [i for i, n in enumerate(graph.node) if n.op_type == "Div" and n.output[0] in angles]
    if not found:
        sys.exit("The model works out its angles in another way than expected: check that short sentences are spoken.")
    graph.initializer.extend(numpy_helper.from_array(np.array(v, np.float32), name) for name, v in (("angle_zero", 0), ("angle_tiny", 1e-20)))
    for i in reversed(found):
        x = graph.node[i].input[1]
        graph.node[i].input[1] = f"{x}_safe"
        graph.node.insert(i, helper.make_node("Where", [f"{x}_is_zero", "angle_tiny", x], [f"{x}_safe"]))
        graph.node.insert(i, helper.make_node("Equal", [x, "angle_zero"], [f"{x}_is_zero"]))
    onnx.save(model, out / "model.new")
    (out / "model.new").replace(out / "model.onnx")


def shrink(out):
    import numpy as np
    import onnxruntime
    from onnxruntime.quantization import QuantType, quantize_dynamic

    quantize_dynamic(out / "full.onnx", out / "model.onnx", weight_type=QuantType.QUInt8, op_types_to_quantize=["MatMul", "Gemm", "Conv"])
    (out / "full.onnx").unlink()
    mend(out)
    session = onnxruntime.InferenceSession(str(out / "model.onnx"), providers=["CPUExecutionProvider"])
    style = np.fromfile(out / "voices" / "am_michael.bin", "<f4").reshape(-1, 256)
    for n in (3, 25, MOST + 2):  # other lengths than the one it was exported with
        audio, durations = session.run(None, example(n) | {"style": style[n - 3][None]})
        if not np.isfinite(audio).all() or len(audio) != 600 * durations.sum() or np.abs(audio).max() < 0.01:
            sys.exit(f"The exported model does not speak ({n} tokens).")
    config = json.loads((out / "config.json").read_text(encoding="utf-8"))
    ids = np.array([[0, *(config["vocab"][c] for c in SAMPLE), 0]], np.int64)
    config["gains"] = {}
    for name in AMERICAN:
        style = np.fromfile(out / "voices" / f"{name}.bin", "<f4").reshape(-1, 256)[ids.shape[1] - 3][None]
        audio = session.run(["audio"], example(ids.shape[1]) | {"input_ids": ids, "style": style})[0]
        loudness = np.sqrt((audio[: len(audio) // 240 * 240].reshape(-1, 240) ** 2).mean(1))
        speaking = loudness[loudness > 0.05 * loudness.max()]
        config["gains"][name] = round(float(10 ** (LOUD / 20) / np.sqrt((speaking**2).mean())), 2)
    (out / "config.json").write_text(json.dumps(config, ensure_ascii=False), encoding="utf-8")
    print(f"Kokoro: {len(AMERICAN)} voices, {(out / 'model.onnx').stat().st_size / 1e6:.0f} MB")


if __name__ == "__main__":
    {"export": export, "shrink": shrink, "mend": mend}[sys.argv[1]](Path(sys.argv[2]))
