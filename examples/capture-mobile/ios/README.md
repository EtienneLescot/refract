# Weather fixture for iOS Simulator

On macOS with Xcode, start a simulator running iOS 16 or later. Set `UDID`
to its full identifier from `xcrun simctl list devices`. From the repository
root, build and install this UIKit app, then pass a city and whole degrees Celsius.

```sh
bash examples/capture-mobile/ios/build.sh "$UDID"
xcrun simctl launch --terminate-running-process "$UDID" org.refract.sample "New York" 22
```

The background is blue below 10°C, green from 10°C through 21°C, and orange
from 22°C. The build uses a temporary directory and ad hoc signing.
