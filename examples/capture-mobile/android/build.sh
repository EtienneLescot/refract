#!/usr/bin/env bash
set -euo pipefail

serial=${1:-}
if [[ ${CI:-} != true || $# -ne 1 || ! $serial =~ ^emulator-[0-9]+$ ]]; then
    echo "Use a fresh CI emulator: bash examples/capture-mobile/android/build.sh emulator-NNNN" >&2
    exit 2
fi

src=$(cd "$(dirname "$0")" && pwd)
sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:?Android SDK required}}
platform="$sdk/platforms/android-34/android.jar"
tools="$sdk/build-tools/34.0.0"
if [[ ! -f $platform || ! -x $tools/aapt2 ]]; then
    echo "Install Android SDK Platform 34 and Build Tools 34.0.0." >&2
    exit 2
fi

build=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/refract-android.XXXXXXXX")
trap 'rm -rf -- "$build"' EXIT

javac --release 8 -encoding UTF-8 -classpath "$platform" -d "$build" "$src/MainActivity.java"
"$tools/d8" --min-api 30 --lib "$platform" --output "$build" \
    "$build/org/refract/sample/MainActivity.class"
"$tools/aapt2" link -I "$platform" --manifest "$src/AndroidManifest.xml" -o "$build/base.apk"
zip -q -0 -j "$build/base.apk" "$build/classes.dex"
"$tools/zipalign" 4 "$build/base.apk" "$build/aligned.apk"

# A throwaway signing identity for this emulator job only.
keytool -genkeypair -noprompt -alias fixture -keyalg RSA -keysize 2048 -validity 2 \
    -dname "CN=Refract CI" -keystore "$build/ci.p12" -storetype PKCS12 \
    -storepass android -keypass android
"$tools/apksigner" sign --ks "$build/ci.p12" --ks-pass pass:android --key-pass pass:android \
    --out "$build/sample.apk" "$build/aligned.apk"
"$tools/apksigner" verify "$build/sample.apk"
"$sdk/platform-tools/adb" -s "$serial" install "$build/sample.apk"
