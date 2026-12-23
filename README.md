# Refract

*One spec, refracted into pure native apps.*

Refract helps teams check that features, interactions, and visual design stay
consistent across apps while respecting each platform’s conventions.

[![CI](https://github.com/EtienneLescot/refract/actions/workflows/ci.yml/badge.svg)](https://github.com/EtienneLescot/refract/actions/workflows/ci.yml) [![Native captures](https://github.com/EtienneLescot/refract/actions/workflows/capture.yml/badge.svg?branch=main)](https://github.com/EtienneLescot/refract/actions/workflows/capture.yml) · [Capture guide](docs/capture.md) · [Français](README.fr.md) · [Agent guide](SKILL.md) · [MIT](LICENSE)

A note saved offline should survive reopening on iOS and Android. The gesture
to dismiss the keyboard can differ. The app might use a toolbar button on iOS
and system Back on Android. If a change breaks draft recovery on one client,
the review should flag the lost note and accept both gestures.

Describe the state, link it to specific checks in each client, then run
`parity` in a pull request. People and coding agents see the same results.
The report points to a rule, a source location or a differing
JSON field. Keep your native APIs, UI code and existing integration tools. Clients
can share a core or have entirely separate implementations.

## Try it in a minute

Use Node.js 22.14 or newer and npm. From a checkout, `npm ci` installs and builds
the CLI. The first example needs no mobile SDK.

```sh
git clone https://github.com/EtienneLescot/refract.git
cd refract
npm ci
npm run parity -- check --root examples/mini-mobile --strict
npm run parity -- context resume_draft --root examples/mini-mobile
```

Try the deliberate regression in a separate JSON converter. The command should
exit with code 1 and show `0.35` expected versus `3.5` actual at `/metres/1`.
Remove `--inject-bug` to see all three cases pass.

```sh
node dist/packages/cli/index.js diff-core --root examples/mini-json --matrix lengths.json --cand "node convert.mjs --inject-bug" --tolerance 1e-12 --json
```

| Example | What it demonstrates | Expected result |
| --- | --- | --- |
| [Offline notes](examples/mini-mobile) | SwiftUI and Compose with independent storage. System Back is an explicit exception to a toolbar requirement. | Both clients pass. The test changes the Android read key and isolates the failure. |
| [Unit conversion](examples/mini-json) | One executable, three golden JSON outputs, no UI or project manifest. | Three passes. An optional error affects centimetres only. |
| [Three desktop clients](examples/mini-3os) | SwiftUI, Win32 and GTK4 source fixtures, two model executables and a gallery. | Two static findings plus one model defect in two of eight cases. |

## Capture real screens

Refract takes a list of states and a target. Your test code decides how to
reach each state and when it is ready. Refract saves one validated PNG per
state, records any failures and builds an offline review. Use an existing
project or a [standalone plan](examples/capture-mobile/plan.json).

Try a dry run first. This command works on any host and opens no windows.

```sh
npm run parity -- capture --root examples/capture-mobile --plan plan.json --platform ios --states "oslo,paris" --out .parity/demo --dry-run --json
```

| Run the examples | What the tests verify |
| --- | --- |
| [Desktop palette editor](examples/capture-desktop) | Ten layouts and selections in a live window on Windows and Linux/X11. |
| [Mobile weather apps](examples/capture-mobile) | The same ten inputs on independent UIKit and Android clients. |
| [Timeline scrubbing](examples/sequence-scrubbing) | Animated `.mp4` sequences, contact sheets, metrics assertions, Smart Carry-Over `parity gate`, and synchronized `<video>` gallery. |

![Android and iOS displaying the same weather reading in Refract’s offline gallery](docs/mobile-review.png)

The [capture guide](docs/capture.md) covers Windows, macOS, X11, Wayland,
Android, iOS Simulator, existing WebDriver sessions and custom commands.
To see the results, open a successful [native capture run](https://github.com/EtienneLescot/refract/actions/workflows/capture.yml)
and download `offline-galleries` in the Artifacts section. Extract the archive
and open `desktop/index.html` or `mobile/index.html`. The [workflow](.github/workflows/capture.yml)
shows how to collect evidence from separate runners.

## Add it to your project

To use the tagged source as a development dependency, run these commands from
the application repository. Git and a TypeScript build run during installation.

```sh
npm install --save-dev "git+https://github.com/EtienneLescot/refract.git#v0.2.0"
npx parity init
npx parity check --strict
npx parity audit --strict
```

`init` creates a working sample, the five schemas, a review rubric and a
[CI workflow](templates/github-actions/parity.yml). It checks for file conflicts
before writing. The first green run covers only the sample. Replace the sample
platform, source files, state and checks with a real flow before enabling the gate.
Keep `parity.config.json` and `parity/` under version control.

1. Give each client an ID and a source root, such as `ios` and `android`.
2. Describe an observable state. Name the controls, conditions and exceptions.
3. Link a command or catalog ID to the source patterns that implement it.
4. Record the invariant and its verifier IDs. Add a regression test that fails if
   one client breaks the rule. Use the same state ID for capture filenames.

[Project format and examples](docs/project.md) · [Static rule guide](packages/verifiers) · [Differential fixtures](packages/diff-core) · [Gallery format](packages/gallery)

## One interface for humans and agents

| Command | Result |
| --- | --- |
| `parity init` | Scaffold a project without overwriting existing files. |
| `parity check [contracts\|architecture\|interactions] --strict` | Verify control mappings, pattern counts, forbidden substitutions, optional write budgets, shared consumers and interaction rules. |
| `parity context <stateId\|domain\|path>` | Read exact invariants, applicable rules, exceptions and reference paths. |
| `parity audit --strict [--baseline old.json]` | Detect missing verifier links, stale paths and ratchet drift. |
| `parity diff-core --matrix fixtures --cand "node new.mjs" [--ref "node old.mjs"]` | Compare JSON values by field, using a reference process or golden outputs. |
| `parity capture --platform <id> --out after [--states <ids>] [--sequences]` | Prepare states and animated sequences, capture a target and write PNG/MP4 + metrics. |
| `parity gallery [--before before] --after after --out review` | Build an offline viewer (`<img>` + synchronized `<video controls>`) and `_report.json`. |
| `parity gate --after after [--prev prev] [--changed-files files.txt] [--waivers waivers.json]` | Evaluate priority/gate rules, SHA-256 verification, Smart Carry-Over, and signed waivers (`PROMOTE_READY` / `BLOCKED_CUT_NEXT_RC` / `NEEDS_OWNER_DECISION`). |

Use `--root <dir>` to change projects. Use `--json` to emit one JSON object.
For machine consumers, call the installed binary or use `npm run --silent parity -- …`.
Exit **0** means the command succeeded, **1** means blocking findings or model
differences, and **2** means the harness could not complete its work. Errors
always block. `--strict` also blocks warnings. A successful gallery command means
the report was generated. Read the verdicts and missing evidence separately.

## Review a change offline

```sh
npm run parity -- gallery --root examples/mini-3os --before captures/before --after captures/after --reference captures/reference --out .parity/review
```

Open `examples/mini-3os/.parity/review/index.html`. Compare one state across
clients, switch to before/after for one platform or press `/` to search.
Use the arrow keys to navigate, then select an image to enlarge it.

![Offline review of a synthetic icon regression across three clients](docs/review.png)

The demo uses illustrations and supplied verdicts. The viewer keeps missing
captures separate from product defects. It makes no automatic judgment of
visual equivalence.

## Scope of v0.2

The motivating desktop migration, OpenScreen V3, inventoried 114 states across
three OS shells. The [desktop example](examples/mini-3os) distills three failure
modes from that work. Its model and policies live with the fixture. The mobile
and JSON examples exercise different architectures.

Static checks look for source patterns. Run device or UI tests to confirm
interaction, accessibility and lifecycle behavior. A successful capture confirms
a valid image was saved. Your application tests or reviewers still decide whether
the screen shows the right content.

## Develop

```sh
npm ci
npm run lint
npm test
npm pack
```

Strict TypeScript keeps the CLI, manifests and reports typed together.
Node.js runs the same build on Windows, macOS and Linux and exposes a single npm binary.
Ajv, YAML and pngjs are the three direct runtime dependencies. The viewer embeds its assets.

CI runs lint, type checking, tests and a clean install of the packed CLI on all
three desktop operating systems. The unit suite needs no native SDKs. A separate
workflow builds isolated example clients for end-to-end screenshot tests.
