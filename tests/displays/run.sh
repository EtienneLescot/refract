#!/usr/bin/env bash
set -euo pipefail

case "$1" in
  macos)
    xcrun swiftc tests/displays/window.swift -o "$RUNNER_TEMP/window"
    handle="$RUNNER_TEMP/window-id"
    "$RUNNER_TEMP/window" "$handle" &
    child=$!
    trap 'kill "$child" 2>/dev/null || true' EXIT
    for _ in {1..100}; do test -s "$handle" && break; sleep .1; done
    target=$(cat "$handle")
    ;;
  wayland)
    export XDG_RUNTIME_DIR
    XDG_RUNTIME_DIR=$(mktemp -d)
    export WLR_BACKENDS=headless WLR_RENDERER=pixman WLR_LIBINPUT_NO_DEVICES=1
    printf '%s\n' 'output * bg #1ab366 solid_color' > "$XDG_RUNTIME_DIR/sway.conf"
    sway -c "$XDG_RUNTIME_DIR/sway.conf" &
    child=$!
    trap 'kill "$child" 2>/dev/null || true' EXIT
    for _ in {1..100}; do
      sock=$(find "$XDG_RUNTIME_DIR" -maxdepth 1 -name 'wayland-*' -type s -print -quit)
      test -n "$sock" && break
      sleep .1
    done
    test -n "$sock"
    export WAYLAND_DISPLAY
    WAYLAND_DISPLAY=$(basename "$sock")
    target='10,10 300x200'
    ;;
  *) exit 2 ;;
esac
node dist/packages/cli/index.js capture --plan tests/displays/plan.json \
    --platform "$1" --target "$target" --out artifacts/displays --json
node tests/displays/check.mjs "artifacts/displays/$1/surface.png"
