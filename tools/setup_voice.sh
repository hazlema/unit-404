#!/usr/bin/env bash
# Puts a tiny-voca voice into voice/, where the app looks for it.
#
#   bash tools/setup_voice.sh /path/to/tiny-voca
#
# Takes the model, phonemizer and runtimes from tiny-voca's built browser extension (build it first with
# "bash extension/build.sh" over there). Run it again after training a new voice or editing extension/words.txt.
# voice/ is git-ignored: a voice you trained stays on this computer.
set -euo pipefail
FROM="${1:?usage: bash tools/setup_voice.sh /path/to/tiny-voca}/extension/dist"
TO="$(cd "$(dirname "$0")/.." && pwd)/voice"
for need in assets/model.onnx assets/config.json assets/dizione.zip assets/phonemizer/lexicon.tsv ort/ort.wasm.min.js pyodide/pyodide.js; do
  [ -s "$FROM/$need" ] || { echo "Missing $FROM/$need. Build it first: bash extension/build.sh in the tiny-voca folder." >&2; exit 1; }
done
mkdir -p "$TO"
cp -r "$FROM/assets" "$FROM/ort" "$FROM/pyodide" "$TO/"
if [ -f "$FROM/words.txt" ]; then cp "$FROM/words.txt" "$TO/"; else : > "$TO/words.txt"; fi
python3 -c 'import json, sys; print("Voices:", ", ".join(json.load(open(sys.argv[1]))["voices"]))' "$TO/assets/config.json"
du -sh "$TO"
