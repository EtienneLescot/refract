# Check a JSON converter

This standalone script converts lengths to metres. Three hand-written
snapshots in `lengths.json` cover millimetres, centimetres and metres.
It needs no UI, shared core or project configuration.

Run from the repository root after building the CLI.

```sh
node dist/packages/cli/index.js diff-core --root examples/mini-json --matrix lengths.json --cand "node convert.mjs" --tolerance 1e-12 --json
```

All three cases pass. The absolute tolerance of `1e-12` metres absorbs the
floating-point rounding in `35 * 0.01` (`0.35000000000000003`) and stays well
below the smallest input unit of one millimetre.

Inject a tenfold error in the centimetre conversion.

```sh
node dist/packages/cli/index.js diff-core --root examples/mini-json --matrix lengths.json --cand "node convert.mjs --inject-bug" --tolerance 1e-12 --json
```

The CLI exits with code 1 and reports one mismatch at `/metres/1`.
The snapshot expects `0.35` and the script returns `3.5`.
