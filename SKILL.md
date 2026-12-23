---
name: refract
description: Check parity across independent clients. Use for changes to a state, source contract, interaction, model, rubric, capture set or migration covered by parity.config.json. Also supports standalone capture plans and JSON comparisons.
---

# Refract

Use the repository's installed `parity` CLI. In a checkout of this tool, run
`npm ci` then substitute `node dist/packages/cli/index.js` for `parity`.
Commands default to the current directory. `--root <dir>` sets the project root.
Prefer `--json`. Parse stdout once and check the exit code.

## Work on a change

1. Read `parity.config.json` and the relevant source. Run
   `parity context <stateId|domain|file> --json`. Use an exact identifier or
   indexed project-relative path. If nothing matches, inspect the manifest and
   map the new state explicitly.
2. Identify the shared behavior, allowed platform differences and enforcement
   points. Check the project's rubric. Keep product assumptions inside its
   configuration and fixtures.
3. Reproduce the issue with `parity check --strict --json` or a differential
   command. Preserve the failing case. A scoped `--platform <id>` run is useful
   during iteration. Always run the full gate before completion.
4. Repair the smallest responsible client or model. Preserve native idioms.
   Avoid widening a budget, weakening a pattern, recording a new golden, or
   adding an exception just to obtain a green result. When the intended behavior
   changes, update the state, invariant and regression test together.
5. Rerun the original reproducer, then `parity check --strict --json` and
   `parity audit --strict --json`. Add `--baseline <prior-config.json>` when a
   previous ratchet is available. Report remaining defects and missing evidence
   separately.

## Choose the evidence

- Source checks identify call sites and wiring. Verify actual input behavior
  and accessibility with platform tests.
- For models, run trusted executable adapters only. Each receives one fixture on
  stdin and writes one JSON value on stdout. For example, run
  `parity diff-core --ref "node old.mjs" --cand "node new.mjs" --matrix fixtures --json`.
  Omit `--ref` for fixtures with goldens. Justify any `--tolerance` in model units.
  Match `fixture` and `path` when reporting differences.
- For visual changes, read the configured driver and hooks. With a standalone
  capture plan, use `--plan <path>` and skip unrelated project gates. Preview the
  selected states with `parity capture --platform <id> --out after --states <ids> --dry-run --json`.
  Use only a trusted project and an authorized, isolated test target. Mobile
  drivers capture the entire display. Verify the pinned device or window and
  remove `--dry-run` to execute. Use a fresh output folder per run.
- Inspect `after/<platform>/_capture.json` for missing states and failed hooks.
  A saved PNG establishes that an image was produced. Check that the intended
  screen is visible. Run `parity gallery --after after --out review --json`.
  Add `--before before` to compare an earlier run.
  Read `review/_report.json`. Review screenshots using the state rubric.
  Treat `unreviewed` and `harness` as unresolved evidence. A known defect remains
  relevant even if another capture is absent.
- For animated interactions (scrubbing, drag-and-drop, playback, pause/resume),
  declare scenarios in `sequences.json` (`priority`, `gate`, `watchPaths`,
  `actions[]`, `assertions`). Run `parity capture --platform <id> --out after --sequences --json`
  to record `<stateId>.mp4`, optional `<stateId>.sheet.png`, and `<stateId>.metrics.json`
  (`ffprobe`, `frozenFrameRuns`, `frameDeltas`, `monotonicTimecode`, `decodeExitCode`).
  `parity gallery` renders synchronized `<video controls>` players, contact sheets,
  and metrics alongside static PNGs.
- Run `parity gate --root <dir> --after after [--prev <prev>] [--changed-files <file>] [--waivers <waivers.json>] [--expected-sha256 <platform=sha,...>] --json`
  to evaluate `PROMOTE_READY` vs `BLOCKED_CUT_NEXT_RC` vs `NEEDS_OWNER_DECISION`
  with binary SHA-256 verification, `smoke-core` fresh requirements, `watchPaths`
  `STALE` invalidation, untouched `P1`/`P2` `CARRIED_OVER`, and signed waivers.

Exit 0 means success for the selected command. Exit 1 indicates blocking findings.
Exit 2 indicates a configuration, input or execution error. Correct the harness
before drawing conclusions. A successful gallery build only confirms report creation.
