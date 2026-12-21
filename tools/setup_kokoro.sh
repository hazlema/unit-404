#!/usr/bin/env bash
# Puts the Kokoro voices into voice/kokoro/, where the app looks for them. Run once:
#
#   bash tools/setup_kokoro.sh
#
# Needs a tiny-voca voice first (tools/setup_voice.sh; its phonemizer reads the text for Kokoro too), Docker with the
# Kokoro image, and uv. The model is exported in a throwaway container of that image, with inputs for the inflection
# tags; see tools/export_kokoro.py. Afterwards nothing of this is needed any more: the voices run in the browser.
# voice/ is git-ignored.
set -euo pipefail
IMAGE="${KOKORO_IMAGE:-ghcr.io/remsky/kokoro-fastapi-gpu:v0.10.0}"
ORT="https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist"
HERE="$(cd "$(dirname "$0")" && pwd)"
VOICE="$(dirname "$HERE")/voice"
stop() { echo "$1" >&2; exit 1; }

[ -s "$VOICE/assets/config.json" ] && [ -s "$VOICE/assets/dizione.zip" ] || stop "Set up a tiny-voca voice first: bash tools/setup_voice.sh /path/to/tiny-voca"
for need in docker uv curl sha256sum; do command -v "$need" >/dev/null || stop "This needs $need."; done
docker image inspect "$IMAGE" >/dev/null 2>&1 || stop "The Kokoro image is not here. Get it (8 GB) with: docker pull $IMAGE"

NEW="$VOICE/kokoro.new" # the old one stays until this one is complete
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK" "$NEW"' EXIT
rm -rf "$NEW"; mkdir -p "$NEW/ort"

echo "Fetching ONNX Runtime Web..."
while read -r sum name; do
  curl -fsSL "$ORT/$name" -o "$NEW/ort/$name"
  echo "$sum  $NEW/ort/$name" | sha256sum --check --quiet || stop "$name is not the file this was made for."
done <<'SUMS'
b8a78c408c40da65fdc8ba0846f7b2948e92a4c6d6b23cc8e4165e428ad95443 ort.wasm.min.js
30ed0b5cd1182ede931fea448afb567d4dc705ec957af09f108a2be5f770dac3 ort-wasm-simd-threaded.mjs
4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d ort-wasm-simd-threaded.wasm
SUMS

echo "Exporting Kokoro..."
uv pip install --quiet --target "$WORK/onnx" --python-version 3.12 --python-platform x86_64-manylinux_2_28 --no-deps onnx==1.19.1 protobuf==7.37.1 ml_dtypes==0.7.0
docker run --rm --network none --user "$(id -u):$(id -g)" -e HOME=/tmp -e CUDA_VISIBLE_DEVICES= -e PYTHONPATH=/app:/app/api:/onnx \
  -v "$WORK/onnx:/onnx:ro" -v "$HERE/export_kokoro.py:/export_kokoro.py:ro" -v "$NEW:/out" \
  --entrypoint /app/.venv/bin/python "$IMAGE" -W ignore /export_kokoro.py export /out >"$WORK/log" 2>&1 || { tail -20 "$WORK/log" >&2; stop "The export failed."; }

echo "Making it smaller..."
uv run --quiet --no-project --python 3.12 --with onnx==1.19.1 --with onnxruntime==1.32.0 python -W ignore "$HERE/export_kokoro.py" shrink "$NEW" 2> >(grep -v WARNING >&2 || true)

rm -rf "$VOICE/kokoro"; mv "$NEW" "$VOICE/kokoro"
du -sh "$VOICE/kokoro"
