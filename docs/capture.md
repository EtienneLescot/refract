# Automatic captures

Refract schedules states and saves evidence. Your application or test runner
owns navigation, fixtures, login, permissions and the definition of “ready”.
A native window, simulator and remote test session can expose the same state
through completely different mechanisms.

Pick the starting point that matches your setup.

- **Existing Refract project** — add a `capture` object to each relevant entry
  in `parity.config.json`. The CLI passes through each complete record from
  `states.json`. See the [desktop example](../examples/capture-desktop).
- **Capture only** — use `--plan <file>`. A standalone plan contains named
  targets and states. No source tree, UI API, shared core, rubric or static
  gates are required. See the [mobile example](../examples/capture-mobile).
  JSON and YAML are supported. The [schema](../schema/capture-plan.schema.json)
  reuses the same driver settings as a full project.

The [native workflow](../.github/workflows/capture.yml) packages two examples
in `offline-galleries`. Each includes `index.html`, `_report.json` and `images/`.
Share the HTML file on its own for visual review. Keep the directory together
for an agent that resolves the paths in the report.

## Take a first screenshot

On an isolated test session, open an application at a known state. Save the
following as `capture.json`. The client IDs are yours to choose. The driver
selects the capture mechanism.

```json
{
  "platforms": {
    "phone": { "driver": "android" },
    "notebook": { "driver": "windows" }
  },
  "states": [{ "id": "ready", "group": "Startup", "surface": "Ready" }]
}
```

Provide the actual device serial or window ID on the appropriate host. First
inspect the plan. `--dry-run` validates the selection without writing files,
contacting a device, running hooks or checking the host's installed tools.

```sh
parity capture --plan capture.json --platform phone --target emulator-5554 --out after --dry-run --json
parity capture --plan capture.json --platform phone --target emulator-5554 --out after
parity capture --plan capture.json --platform notebook --target 0x2409A --out after
parity gallery --after after --out review
```

The two IDs are examples. Open `review/index.html` locally. For separate CI
machines, collect the client folders under one parent first. Each run reserves
a **new** `<out>/<platform>` directory. Reusing the same parent with a different
client is fine. For a repeat, use a fresh destination so an old image can never
stand in for a failed capture.

## Automate a sequence

Give each driver a `prepare` hook that exits successfully only when the app
has reached the state. Without this hook the native and WebDriver drivers accept
one pre-staged state per run. A custom `command` can navigate and capture itself.

```json
{
  "platforms": {
    "tablet": {
      "driver": "ios-simulator",
      "prepare": ["node", "qa/open-state.mjs"],
      "cleanup": ["node", "qa/reset.mjs"],
      "timeoutMs": 30000
    }
  },
  "states": [
    { "id": "draft", "preconditions": { "online": false } },
    { "id": "synced", "preconditions": { "online": true } }
  ]
}
```

In a full project put only the settings object from `platforms.tablet` above
at `platforms.tablet.capture`. The hook filenames are placeholders for your
existing test scripts. The [weather hook](../examples/capture-mobile/prepare.mjs)
passes launch arguments to Android and waits for UIKit to acknowledge each
update in the simulator. The [palette editor](../examples/capture-desktop/hook.py)
returns a window ID when the selected palette is visible.

```sh
parity capture --plan sequence.json --platform tablet --target "$SIMULATOR_UDID" --out run-2 --states "draft,sync*" --json
```

`--states` accepts exact IDs and trailing-star prefixes separated by commas.
The runner preserves manifest order and de-duplicates matches. Unknown selectors
abort planning. Without a filter it runs all states. A selected `--target` takes
precedence over the static `target` setting. When a new window opens per state,
have the hook write the current ID into `REFRACT_TARGET_FILE`. It cannot change
an explicitly pinned target.

## Choose a driver

| Driver | Explicit target | Prerequisite |
| --- | --- | --- |
| `windows` | Application HWND | Windows PowerShell, Win32 PrintWindow |
| `macos` | Window number | Screen capture permissions and screencapture |
| `x11` | Window XID | xwininfo, ImageMagick import, X11 or Xvfb |
| `wayland` | Region like `10,10 300x200` | grim and a compositor supporting screencopy |
| `android` | ADB serial | Android platform tools and an authorized device or emulator |
| `ios-simulator` | Simulator UDID | Xcode on macOS and a running iOS Simulator |
| `webdriver` | Existing session URL ending in `/session/<id>` | W3C screenshot endpoint, e.g. Appium |
| `command` | Optional opaque value | Your executable writes the PNG to `REFRACT_OUTPUT` |

See [desktop constraints](desktop.md) and [mobile setup](mobile.md). A driver
never falls back from an unavailable window to a full desktop. Android and
iOS Simulator capture the whole device display. Wayland captures a rectangle
including anything on top of it. For negative coordinates pass the value with
an equals sign, for example `--target="-120,30 800x600"`. Use a dedicated test device or virtual display
and keep notifications, tokens and personal data off screen.

### Existing WebDriver or Appium session

The `webdriver` driver sends one [screenshot request](https://appium.io/docs/en/latest/reference/api/webdriver/#getscreenshot)
per state and decodes the Base64 PNG. The test runner creates, navigates and
closes the session. For an existing physical iOS test setup, use an Appium
session with screenshot support or a custom command. Supply the session URL
via `--target`, for example `http://127.0.0.1:4723/session/abc123`. The URL must
have no query, embedded credentials or fragment. Redirects are rejected.
For provider authentication, use a trusted wrapper and keep secrets out of
manifests, command lines, logs and images.

### Custom tools

Use `"driver": "command"` and `"command": ["node", "qa/capture.mjs"]` for an
in-process snapshot, a test framework or a platform with no built-in driver.
The command must exit with zero and write one PNG to `REFRACT_OUTPUT`.
The shorthand `"capture": "qa/my-adapter"` in a full project names one
executable file relative to the project root. Use an array to pass arguments.

Commands run directly with the project root as the working directory.
Arguments are literal. Hooks inherit the caller's environment. Review the
plan and code before running on a trusted machine. The CLI never runs these
commands during `check`, `audit`, `context`, `gallery` or `capture --dry-run`.

| Variable | Value for this invocation |
| --- | --- |
| `REFRACT_PLATFORM` | Project-defined client ID |
| `REFRACT_STATE_ID` | Exact state ID |
| `REFRACT_STATE_FILE` | Path to the complete current JSON record, including arbitrary preconditions |
| `REFRACT_WORK_DIR` | Private temporary directory shared across this state's steps |
| `REFRACT_TARGET` | Explicit target, or the ID returned by preparation for subsequent steps |
| `REFRACT_TARGET_FILE` | Optional text file for returning a single resolved target ID |
| `REFRACT_OUTPUT` | Temporary absolute path for the driver's PNG |

### Optional Playwright reference

A web baseline can use the same state IDs as the native apps. This example
opens one trusted local HTML fixture per state. It uses a separate test
directory with `playwright-core` and Chrome installed. Refract itself has
no browser dependency.

Save this as `web.json` in the test directory.

```json
{
  "platforms": {
    "web": { "driver": "command", "command": ["node", "baseline.mjs"] }
  },
  "states": [{ "id": "ready" }]
}
```

Save the following as `baseline.mjs`. The fixture `views/ready.html` marks
a visible element with `data-ready` once rendering is complete. Replace that
condition with the readiness signal your application uses.

```js
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { chromium } from "playwright-core"

const { REFRACT_STATE_ID: id, REFRACT_OUTPUT: path } = process.env
const browser = await chromium.launch({ channel: "chrome", headless: true })
try {
  const page = await browser.newPage({ offline: true })
  await page.goto(pathToFileURL(resolve("views", `${id}.html`)).href)
  await page.locator("[data-ready]").waitFor({ timeout: 5000 })
  await page.screenshot({ path, animations: "disabled" })
} finally {
  await browser.close()
}
```

```sh
parity capture --plan web.json --platform web --out baseline
parity gallery --reference baseline/web --after after --out review
```

Here `after` contains the native client folders. The viewer uses
`baseline/web/ready.png` as a shared reference for that state. Add
`--before before` to include an earlier native run too.

## Read the result

1. Refract runs `prepare` when present. Optional `settleMs` adds a short delay
   after readiness for animations. Prefer an explicit acknowledgement.
2. The selected driver writes a new frame. Refract checks PNG boundaries,
   dimensions, CRCs and decoding. The limits are 64 MiB and 40 megapixels.
3. Refract invokes `cleanup` after each attempt, including preparation and
   capture failures. Each command or request has its own 30-second timeout by
   default. Override with `timeoutMs` or `--timeout` in milliseconds. Hooks
   that launch background apps must arrange their shutdown.
4. Only successful states publish `<out>/<platform>/<stateId>.png`. Other
   states report the failing phase and continue. `_capture.json` lives beside
   the images. It does not include raw preconditions or the target field.
   A tool's diagnostic text may include sensitive information. Review logs
   before sharing them.

Exit **0** means all requests succeeded or the dry run was valid. Exit **2**
means at least one harness failure or an invalid plan. A saved PNG can still
show the wrong content. The demo clients include application-specific checks
for that reason. Refract leaves product verdicts to reviewers and product tests.

For one set of images run `parity gallery --after run-2 --out review`.
For two runs add `--before run-1`. A failed capture remains visible in the
gallery even when it produced no file. An existing project's gallery includes
the whole declared matrix. For a filtered subset, run `gallery` from a
directory without a project manifest to discover only supplied results.
