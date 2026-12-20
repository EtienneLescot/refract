#!/usr/bin/env bash
set -euo pipefail

platform=$1
device=$2
case "$platform" in
  ios|android) ;;
  *) exit 2 ;;
esac
out="$PWD/artifacts/mobile"
bash "examples/capture-mobile/$platform/build.sh" "$device"
node dist/packages/cli/index.js capture --root examples/capture-mobile --plan plan.json \
  --platform "$platform" --target "$device" --out "$out" --json
node examples/capture-mobile/verify.mjs "$out/$platform"
