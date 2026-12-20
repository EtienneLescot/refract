# Mobile screenshots

Prepare the intended app state on a dedicated test device before capture.
Both drivers capture the visible display, including system overlays and
notifications. They leave app navigation and device startup to your test
setup. Each capture targets one explicit identifier and fails if that target
is unavailable.

## Android

Install [Android SDK Platform Tools](https://developer.android.com/tools/adb)
and put `adb` on your PATH. Run `adb devices` and copy the serial from a row
marked `device`, such as `emulator-5554`. The `android` driver works with
an authorized device or emulator. It runs `adb -s SERIAL exec-out screencap -p`
and writes the PNG bytes directly to the host.

## iOS Simulator

Use macOS with [Xcode and Simulator](https://developer.apple.com/documentation/xcode/interacting-with-devices-using-the-command-line).
Run `xcrun simctl list devices` and copy the full UDID of the running simulator.
The `ios-simulator` driver rejects names and the ambiguous `booted` alias.
It uses [simctl screenshot](https://developer.apple.com/library/archive/documentation/IDEs/Conceptual/iOS_Simulator_Guide/InteractingwiththeiOSSimulator/InteractingwiththeiOSSimulator.html)
to save the PNG on the Mac. Physical iPhones are outside this driver's scope.
