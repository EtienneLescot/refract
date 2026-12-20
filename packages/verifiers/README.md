# Static checks

Run `parity check --strict --json` in the project root. Add `--platform macos`
to inspect one shell. Use all platforms in CI to enforce the aggregate budget.

Rules use JavaScript regular expressions with global, multiline matching.
Write the pattern body without slashes and double backslashes inside JSON.
Use exact, project-relative paths with forward slashes in `files`. Omitting
`files` scans all source files for the platform. A named file that disappears
produces an error.

## Contracts

In `contracts.json`, a platform's `pattern` counts non-overlapping matches
across the selected files. The default minimum is one, with no upper bound.
Set `min` and `max` to the same value for an exact count. Each occurrence of
a `forbid` pattern produces a separate diagnostic.

Here is a rule for one entry of `contracts[].platforms`.

```json
{
	"macos": {
		"files": ["native/macos/Toolbar.swift"],
		"pattern": "\\bpositionIcon\\(",
		"min": 8,
		"max": 8,
		"forbid": ["Text\\(\"[↖↑↗←→↙↓↘]\"\\)"]
	}
}
```

Count a stable symbol or call site. A loop with eight runtime items and one
call site counts once. Pair source checks with a fixture to verify actual values.

## Architecture

`budgets.directUiDocMutation.max` in `parity.config.json` caps the total
number of matches. In `ratchet` mode, set `baseline` to a map of platform
IDs to accepted counts to prevent moving debt between shells. Lower the
counts when cleaning up existing writes. Locations over the limit follow
source order. A count alone cannot identify which line a commit introduced.

The default detector checks field and index assignments, increments and
common collection mutations on `doc` or `document`. To match another naming
convention, supply `mutationPatterns` in `contracts.json`. This replaces the
defaults. Multiple expressions starting at the same offset count once.

Each entry in `pipelines` checks that every file in `consumers` contains a
match for `shared`. For example, a preview and an export can call one builder. Use a specific shared call, such as
`core\\.buildScene\\(` in JSON. Two matches alone cannot establish that the same
arguments, shader or runtime path are used.

## Interactions

An `interactions` entry can target an individual modifier, a forbidden
implementation or a SwiftUI hit area.

```json
[
	{
		"id": "tooltip",
		"platform": "macos",
		"kind": "require",
		"pattern": "\\bButton\\b",
		"expect": "\\.help\\("
	},
	{
		"id": "resize",
		"platform": "linux",
		"kind": "forbid",
		"pattern": "splitter\\.cursor\\(\"default\"\\)",
		"severity": "warning"
	},
	{ "id": "hit-area", "platform": "macos", "kind": "swift-button" }
]
```

- `require` checks each occurrence of `pattern` for `expect` within the same
  expression, including balanced arguments, closures and chained modifiers.
  Start the trigger at the control's constructor. Pair it with a contract to
  catch a missing control.
- `forbid` reports each occurrence. Both generic rules support an optional
  `message`. The default severity is `error`.
- `swift-button` looks for `.contentShape(Rectangle())` on the outer label or
  button after sizing modifiers such as `.frame` and `.padding`. A shape on a
  nested child or inside the action cannot satisfy this check.

The scanner masks `//` and `/* … */` comments. Contracts and generic
interactions retain string literals so rules can inspect icons and labels.
Architecture and Swift button checks also mask common string literals.
Language-specific escapes, macros, custom wrappers and aliases can produce
false positives or missed matches. Verify actual hit testing, cursor changes
and keyboard behavior in the native application.
