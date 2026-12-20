import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

function run(candidate: string, exitCode: number) {
	const result = spawnSync(
		process.execPath,
		[
			"dist/packages/cli/index.js",
			"diff-core",
			"--root",
			"examples/mini-json",
			"--matrix",
			"lengths.json",
			"--cand",
			candidate,
			"--tolerance",
			"1e-12",
			"--json",
		],
		{ encoding: "utf8", windowsHide: true },
	);
	assert.equal(result.status, exitCode, result.stderr || result.stdout);
	return JSON.parse(result.stdout);
}

test("mini-json checks three saved conversions without a project or reference program", () => {
	const result = run("node convert.mjs", 0);
	assert.equal(result.cases, 3);
	assert.equal(result.failed, 0);
	assert.deepEqual(result.differences, []);
});

test("mini-json isolates the injected centimetre conversion error", () => {
	const result = run("node convert.mjs --inject-bug", 1);
	assert.equal(result.cases, 3);
	assert.equal(result.failed, 1);
	assert.deepEqual(result.differences, [
		{
			fixture: 'lengths.json#2 {"unit":"cm"}',
			path: "/metres/1",
			kind: "value",
			expected: 0.35,
			actual: 3.5,
		},
	]);
});
