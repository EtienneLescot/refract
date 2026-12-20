# Weather fixture for Android Emulator

Use a fresh Android 14 AOSP emulator in an isolated Ubuntu CI job with `CI=true`.
Set `SERIAL` to that emulator's explicit `emulator-NNNN` ID. The script uses
the JDK, `zip`, Android SDK Platform 34, Build Tools 34.0.0 and platform-tools
from the [Ubuntu runner image](https://github.com/actions/runner-images/blob/main/images/ubuntu/Ubuntu2404-Readme.md#android).

```sh
bash examples/capture-mobile/android/build.sh "$SERIAL"
adb -s "$SERIAL" shell am start -W -S -n org.refract.sample/.MainActivity --es city Kyoto --ei degrees 22
```

The app renders a single fixed reading. The background is blue below 10°C,
green from 10°C through 21°C, and orange from 22°C. The build discards its
temporary test signing key and APK after installation. Keep the emulator
dedicated to this fixture because screenshots include the entire display.
