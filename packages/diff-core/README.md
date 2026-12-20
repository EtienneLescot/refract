# Compare two JSON cores

Run this example from `examples/mini-3os` after building the CLI.

```sh
node ../../dist/packages/cli/index.js diff-core --matrix fixtures --ref "node core/reference.mjs" --cand "node core/candidate.mjs" --json
```

The eight scenarios cross two layouts, two zoom states and two clip counts.
The candidate applies reactive webcam zoom in the split layout. Cases 7 and
8 fail at `/webcam/reactiveZoom` with expected `false` and actual `true`.
To see a green run, use `node core/reference.mjs` as both commands.

## Write an adapter

Each process reads one JSON value from standard input and writes one JSON value
to standard output. Send logs to standard error. Return exit code zero on
success. Use a small wrapper if your existing core expects different arguments.

The CLI starts both commands concurrently for each case, then moves to the
next case. Use independent processes and avoid shared mutable files. Only run
trusted executables. The runner invokes them directly with the caller's
permissions and environment. Single or double quotes group paths with spaces,
and backslashes remain literal. For example, `--cand 'node "my core/run.mjs"'`
works from Bash or PowerShell. Shell operators and environment substitutions
are unsupported inside a command. On Windows, invoke a program directly
instead of a batch file.

## Define fixtures

`--matrix` accepts a single JSON file or a directory. The runner reads the
directory's immediate `.json` files in sorted filename order.

With `--ref`, a raw JSON document supplies one input. Wrap it under `input`
if the document itself contains the reserved keys `axes` or `input`. Omit
`--ref` to compare with a saved output in the same file.

```json
{
	"input": { "layout": "split", "zoomActive": true, "multiClip": false },
	"expected": {
		"layout": "split",
		"clipCount": 1,
		"webcam": { "reactiveZoom": false }
	}
}
```

Use `axes` to run a Cartesian product. Each row overrides top-level fields of
the optional `base` object. The last axis varies fastest. Use descriptive
axis names because JavaScript enumerates integer keys first.

```json
{
	"base": { "multiClip": false },
	"axes": { "layout": ["pip", "split"], "zoomActive": [false, true] },
	"goldens": [
		{ "layout": "pip", "clipCount": 1, "webcam": { "reactiveZoom": false } },
		{ "layout": "pip", "clipCount": 1, "webcam": { "reactiveZoom": true } },
		{ "layout": "split", "clipCount": 1, "webcam": { "reactiveZoom": false } },
		{ "layout": "split", "clipCount": 1, "webcam": { "reactiveZoom": false } }
	]
}
```

When supplied, `--ref` takes precedence over saved outputs. Otherwise every
case needs an `expected` value or a corresponding entry in `goldens`.

## Read the result

`cases` counts all scenarios and `failed` counts scenarios with differences.
Each difference identifies a fixture and an RFC 6901 JSON Pointer. The empty
pointer denotes the root. A missing or extra subtree produces one difference
at its root. Only the side that exists appears in that difference. Object key
order is ignored, array order matters, and values of different types always
differ.

`--tolerance` is the maximum absolute difference between two numbers, inclusive.
The default is zero. Numbers use JavaScript double precision. Represent large
integer identifiers as strings to preserve their exact values.

The runner limits a batch to 10,000 cases, each process to five seconds by
default and each output stream to 8 MiB. The timeout covers the direct child
process. Adapters should manage their own descendants. Empty batches, malformed
JSON, missing snapshots, command failures and timeouts are harness errors.
Resolve them before interpreting the run as a product comparison.
