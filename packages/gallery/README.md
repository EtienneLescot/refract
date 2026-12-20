# Offline capture review

Use the same state IDs and platform names on both sides of the comparison. Each
capture goes in `<root>/<platform>/<stateId>.png`. For example,
`before/macos/empty_project.png` pairs with `after/macos/empty_project.png`.
Supply either only the current folder with `--after after`, or both folders with `--before before --after after`. The viewer hides comparison controls for a single series. Capture reports in `<root>/<platform>/_capture.json` retain failed states even when no PNG was produced. The raw errors stay outside the HTML.

```sh
parity gallery --before before --after after --out review
```

Add `--reference baseline` to include a third image. A platform-specific
`baseline/macos/empty_project.png` takes precedence over a shared
`baseline/empty_project.png`.

Open `review/index.html` directly. It embeds the PNGs, notes and viewer in one file.
Use **All platforms** to compare one stage across operating systems. Switch to
**Before / After** to inspect the history of one platform. Press **/** to search
and **←** or **→** to move between filtered states. Open a capture with a click
or **Enter** and close it with **Escape**.

## Review decisions

Add an optional `after/_reviews.json` with at most one row per state and platform.
Apply the project rubric to the candidate. A native control or material can
legitimately look different across systems.

```json
[
	{
		"stateId": "empty_project",
		"platform": "macos",
		"verdict": "bug",
		"severity": "high",
		"note": "The Export button is enabled while the project is empty."
	},
	{ "stateId": "empty_project", "platform": "windows", "verdict": "pass" }
]
```

The verdict applies to the whole state and platform comparison, including when
you view an earlier stage. The viewer filters by group, verdict and severity.
Search also matches review notes.

| Key                   | Accepted values                                                                                              |
| --------------------- | ------------------------------------------------------------------------------------------------------------ |
| `stateId`, `platform` | Exact IDs from the manifest or captures                                                                      |
| `verdict`             | `pass`, `bug`, `harness`, `unreviewed`                                                                       |
| `severity`            | Optional. `critical`, `high`, `medium`, `low` or `none`. Defaults to `medium` for bugs and `none` otherwise. |
| `note`                | Optional plain text                                                                                          |

Unreviewed comparisons stay `unreviewed` even if both files contain identical
pixels. Missing captures and invalid PNG headers or footers become `harness`
issues. A reported bug with missing evidence remains a bug and appears in both
filters. A pass requires complete evidence. The generator checks PNG framing
without decoding the pixels. A browser decoding error appears in the viewer only.

## Machine report

`review/_report.json` uses format version 1. Its matrix covers every declared or
discovered state and platform. Each `states[].comparisons[]` row contains the
platform, verdict, severity, note, `files` by stage and a list of `unavailable`
slots with reasons. File paths resolve from the report directory. Keep the
original capture folders available if another tool needs those paths.

`summary.images` counts distinct files. A shared reference counts once.
`summary.missing` counts unavailable slots, while `summary.bugs` and
`summary.harness` count affected state and platform pairs independently.
