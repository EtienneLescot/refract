# One plan, two independent weather clients

[plan.json](plan.json) lists ten simulated weather readings. The apps show the
city and temperature and use three background colors. The iOS client uses
UIKit and the Android client uses Views. They share inputs and expected results.
Each client owns its implementation.

From the repository root, run `npm ci`. Inspect the selected states without a
device or mobile SDK.

```sh
node dist/packages/cli/index.js capture --root examples/capture-mobile --plan plan.json --platform android --states "oslo,paris" --out .parity/demo --dry-run --json
```

## Capture on dedicated test targets

Use separate CI runners with disposable virtual devices. The scripts install
`org.refract.sample` on the selected targets. The [workflow](../../.github/workflows/capture.yml)
configures a [running iPhone simulator](ios) and an [Android emulator](android).

```sh
# macOS, with a simulator already booted
bash examples/capture-mobile/run.sh ios "$SIM_UDID"

# Linux with Android SDK and a fresh emulator in CI
bash examples/capture-mobile/run.sh android emulator-5554
```

[prepare.mjs](prepare.mjs) translates the current state into each client's
inputs. Android receives launch arguments. The iOS app stays open and
acknowledges each new input through its own simulator data container.
The driver then captures the selected display after a short settling interval.
[verify.mjs](verify.mjs) checks the expected RGB values at four points
around the reading. This catches dimming caused by system dialogs. The test
also verifies that the central content differs across readings. This
is a property of the sample app. The capture engine knows nothing about weather.

Copy both output folders to `artifacts/mobile/{ios,android}` on one machine.
Generate the standalone comparison and open `artifacts/review/index.html`.

```sh
node dist/packages/cli/index.js gallery --after artifacts/mobile --out artifacts/review
```
