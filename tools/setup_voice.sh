#!/usr/bin/env bash
# Puts a tiny-voca voice into voice/, where the app looks for it.
#
#   bash tools/setup_voice.sh /path/to/tiny-voca
#
# Takes the model, phonemizer and runtimes from tiny-voca's built browser extension (build it first with
# "bash extension/build.sh" over there). Run it again after training a new voice or editing extension/words.txt.
# Where the voice's checkpoint and tiny-voca's Python environment are there too, the model is exported once more, so
# that the inflection tags (<rise>, <whisper>, ...) work; see tools/export_voice.py.
# voice/ is git-ignored: a voice you trained stays on this computer.
set -euo pipefail
TINY="${1:?usage: bash tools/setup_voice.sh /path/to/tiny-voca}"
HERE="$(cd "$(dirname "$0")" && pwd)"
FROM="$TINY/extension/dist"
TO="$(dirname "$HERE")/voice"
for need in assets/model.onnx assets/config.json assets/dizione.zip assets/phonemizer/lexicon.tsv ort/ort.wasm.min.js pyodide/pyodide.js; do
  [ -s "$FROM/$need" ] || { echo "Missing $FROM/$need. Build it first: bash extension/build.sh in the tiny-voca folder." >&2; exit 1; }
done
mkdir -p "$TO"
cp -r "$FROM/assets" "$FROM/ort" "$FROM/pyodide" "$TO/"
if [ -f "$FROM/words.txt" ]; then cp "$FROM/words.txt" "$TO/"; else : > "$TO/words.txt"; fi
python3 -c 'import json, sys; print("Voices:", ", ".join(json.load(open(sys.argv[1]))["voices"]))' "$TO/assets/config.json"
( cd "$TINY" && [ -x .venv/bin/python ] && .venv/bin/python -B "$HERE/export_voice.py" ) \
  || echo "Inflections: off. They need the voice's runs/*/inference.pt and tiny-voca's .venv (with onnx); all else works."
du -sh "$TO"
