#!/usr/bin/env bash
set -euo pipefail

udid=${1:-}
if [[ $# -ne 1 || ! $udid =~ ^[[:xdigit:]]{8}(-[[:xdigit:]]{4}){3}-[[:xdigit:]]{12}$ ]]; then
    echo "Usage: bash examples/capture-mobile/ios/build.sh SIMULATOR_UDID" >&2
    exit 2
fi

src=$(cd "$(dirname "$0")" && pwd)
build=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/refract-ios.XXXXXXXX")
app="$build/Refract.app"
mkdir "$app"
cp "$src/Info.plist" "$app/Info.plist"

xcrun --sdk iphonesimulator clang \
    -target "$(uname -m)-apple-ios16.0-simulator" \
    -isysroot "$(xcrun --sdk iphonesimulator --show-sdk-path)" \
    -fobjc-arc -fmodules -fmodules-cache-path="$build/modules" \
    -framework UIKit -framework Foundation "$src/main.m" -o "$app/Refract"
codesign --force --sign - --timestamp=none "$app"
xcrun simctl install "$udid" "$app"
