# Refract

*One spec, refracted into pure native apps.*

Refract helps teams check that features, interactions, and visual design stay
consistent across apps while respecting each platform’s conventions.

[![CI](https://github.com/EtienneLescot/refract/actions/workflows/ci.yml/badge.svg)](https://github.com/EtienneLescot/refract/actions/workflows/ci.yml) · [Français](README.fr.md) · [Agent guide](SKILL.md) · [MIT](LICENSE)

A note saved offline should survive reopening on iOS and Android. The iOS app can
use a toolbar button to dismiss the keyboard. Android can use Back. What should a
reviewer flag if an agent rewrites one client and changes the storage key?

Refract gives people and coding agents the same way to answer that question.
Describe a state, link it to specific checks in each client, then run `parity` in
a pull request. The report points to a rule, a source location or a differing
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

## Add it to your project

To use the tagged source as a development dependency, run these commands from
the application repository. Git and a TypeScript build run during installation.

```sh
npm install --save-dev "git+https://github.com/EtienneLescot/refract.git#v0.1.0"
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
| `parity gallery --before before --after after --out review` | Build an offline viewer and `_report.json` from PNGs and optional review notes. |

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

## Scope of v0.1

The motivating desktop migration, OpenScreen V3, inventoried 114 states across
three OS shells. The [desktop example](examples/mini-3os) distills three failure
modes from that work. Its model and policies live with the fixture. The mobile
and JSON examples exercise different architectures.

Static checks look for source patterns. Run device or UI tests to confirm
interaction, accessibility and lifecycle behavior. Supply captures from your own
test runner. Native capture adapters and an MCP server are outside v0.1.

## Develop

```sh
npm ci
npm run lint
npm test
npm pack
```

Strict TypeScript keeps the CLI, manifests and reports typed together.
Node.js runs the same build on Windows, macOS and Linux and exposes a single npm binary.
Only Ajv and YAML are direct runtime dependencies. The viewer embeds its own assets.

CI runs lint, type checking, tests and a clean install of the packed CLI on all
three desktop operating systems. It tests the harness against source fixtures.
The native examples do not require platform SDKs.
