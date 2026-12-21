# Setting up the neural voices

Out of the box the hosts speak with SAM. Two kinds of neural voices can join him, and they run in the browser, on your own computer:

| | tiny-voca | Kokoro |
|---|---|---|
| Voices | F2 and M2, or one you trained | 20 American ones |
| [Tags](../README.md#how-a-word-is-said) like `<rise>` and `<whisper>` | only with a voice you trained | all of them |
| Size | about 60 MB | 165 MB |
| Needed for the setup | git, curl, zip, Python 3 | tiny-voca, Docker (an 8 GB image), [uv](https://docs.astral.sh/uv/) |

Kokoro needs tiny-voca installed first, because that one's phonemizer reads the text for it. These steps are tested on Linux with an Intel or AMD processor.

## 1. tiny-voca

In the `unit-404` folder:

```sh
git clone https://github.com/hazlema/tiny-voca.git ../tiny-voca
bash ../tiny-voca/extension/build.sh
bash tools/setup_voice.sh ../tiny-voca
```

This has to be the `hazlema` copy: the [original](https://github.com/n4ze3m/tiny-voca) does not have the `extension/` folder that the setup takes the files from.

The setup ends with "Inflections: off". That is fine: it is about the tags for a voice you trained yourself.

## 2. Kokoro

```sh
docker pull ghcr.io/remsky/kokoro-fastapi-gpu:v0.10.0
bash tools/setup_kokoro.sh
```

After the download it takes about half a minute on a fast computer, and does not need a graphics card. It exports [Kokoro](https://github.com/hexgrad/kokoro) with controls for the tags, makes it 8-bit and brings all voices to the same loudness. The [Docker image](https://github.com/remsky/Kokoro-FastAPI) and uv are for the setup only, so you can remove them afterwards.

**Reload the page,** and the voices are in the Voice menu. They are in the folder `voice/`, which git ignores.

## A voice you trained

Put its `model.onnx` and `config.json` in tiny-voca's `web/public/assets/`, build the extension again, and run `tools/setup_voice.sh` again. Do that also after adding pronunciations to `extension/words.txt`.

For the tags, the setup exports the voice once more, with controls for every single phoneme. That takes seconds and no training, but it needs tiny-voca's `.venv` (with `onnx`) and the checkpoint the voice came from, `runs/*/inference.pt`.

## The sliders

| Slider | |
|---|---|
| Pitch | semitones up or down |
| Tempo | speaking rate |
| Melody | how far the pitch swings: 0 = flat, 1 = as trained |
| Robot | 0 = the clean voice, 100 = monotone in a tin can |

## Good to know

- **Start the app with `start.sh`.** It sends the headers that let Kokoro use more than one thread. With another server it still speaks, about three times slower.
- **A word comes out wrong?** Add it to `voice/words.txt`. Words with two readings ("I read it yesterday") are up to luck.
- **`<soft>` and `<whisper>` with Kokoro:** it has no control for breath, so `<soft>` is only quieter, and `<whisper>` is made by taking the pitch away.
- **A phrase as one slide:** around several words, `<rise>` and `<fall>` make one long slide, which starts over in each sentence. `<bounce>` starts over at every word.
- **A voice that is not installed** is greyed out in the Voice menu, and SAM stands in for it in a show.
