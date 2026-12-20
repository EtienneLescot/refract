import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { compare } from "../packages/diff-core/compare.js";
import { loadFixtures } from "../packages/diff-core/fixtures.js";
import { diffCore } from "../packages/diff-core/index.js";

function workspace(t: TestContext) {
	const cwd = mkdtempSync(join(tmpdir(), "parity core "));
	t.after(() => rmSync(cwd, { recursive: true, force: true }));
	const put = (name: string, value: unknown) =>
		writeFileSync(join(cwd, name), JSON.stringify(value));
	writeFileSync(
		join(cwd, "read input.mjs"),
		"process.stdin.pipe(process.stdout);",
	);
	const cand = `"${process.execPath}" "read input.mjs"`;
	return { put, options: { cwd, matrix: ".", cand } };
}

test("comparison escapes JSON pointers, respects array order, and ignores object key order", () => {
	const left = { a: 1, "b/c~": [1, null, false], z: { from: "yes" } };
	const right = { z: { to: true }, "b/c~": ["1", null, true], a: 1 };
	assert.deepEqual(compare("f", left, right, 0), [
		{ fixture: "f", path: "/b~1c~0/0", kind: "type", expected: 1, actual: "1" },
		{
			fixture: "f",
			path: "/b~1c~0/2",
			kind: "value",
			expected: false,
			actual: true,
		},
		{ fixture: "f", path: "/z/from", kind: "missing", expected: "yes" },
		{ fixture: "f", path: "/z/to", kind: "extra", actual: true },
	]);
	assert.deepEqual(compare("f", { a: 1, b: null }, { b: null, a: 1 }, 0), []);
});

test("comparison detects root types, absent array items and object prototype names", () => {
	assert.deepEqual(compare("f", [], {}, 0), [
		{ fixture: "f", path: "", kind: "type", expected: [], actual: {} },
	]);
	assert.equal(compare("f", [null], [], 0)[0].kind, "missing");
	assert.equal(compare("f", {}, { constructor: null }, 0)[0].kind, "extra");
	assert.equal(compare("f", 0.125, 0.25, 0.125).length, 0);
	assert.equal(compare("f", 0.125, 0.25, 0.124).length, 1);
});

test("golden snapshots support null, quoted commands, finite tolerance and stable file order", async (t) => {
	const { put, options } = workspace(t);
	put("z.json", { input: null, expected: null });
	put("a.json", { input: [1.01, 2.03], expected: [1, 2] });
	assert.deepEqual(
		loadFixtures(options.cwd).map((row) => row.name),
		["a.json", "z.json"],
	);
	const exact = await diffCore(options);
	assert.equal(exact.failed, 1);
	assert.equal(exact.differences.length, 2);
	const tolerant = await diffCore({ ...options, tolerance: 0.02 });
	assert.deepEqual(tolerant, {
		cases: 2,
		failed: 1,
		differences: [
			{
				fixture: "a.json",
				path: "/1",
				kind: "value",
				expected: 2,
				actual: 2.03,
			},
		],
	});
});

test("a live reference handles raw inputs and takes precedence over snapshots", async (t) => {
	const { put, options } = workspace(t);
	put("raw.json", { capture: "état", dimensions: [800, 600] });
	put("wrapped.json", { input: { axes: "literal" }, expected: "stale" });
	assert.deepEqual(await diffCore({ ...options, ref: options.cand }), {
		cases: 2,
		failed: 0,
		differences: [],
	});
});

test("Cartesian fixtures expand from the last axis and can carry one golden per row", async (t) => {
	const { put, options } = workspace(t);
	const axes = { a: [1, 2], b: [3, 4] };
	const base = { mode: "test" };
	const goldens = [
		{ ...base, a: 1, b: 3 },
		{ ...base, a: 1, b: 4 },
		{ ...base, a: 2, b: 3 },
		{ ...base, a: 2, b: 4 },
	];
	put("matrix.json", { axes, base, goldens });
	assert.deepEqual(await diffCore({ ...options, matrix: "matrix.json" }), {
		cases: 4,
		failed: 0,
		differences: [],
	});
});

test("empty, malformed, oversized and uncovered fixtures fail before invoking a core", async (t) => {
	const { put, options } = workspace(t);
	await assert.rejects(diffCore(options), /No JSON fixtures/);
	put("case.json", { axes: { zoom: [] } });
	await assert.rejects(diffCore(options), /non-empty array/);
	put("case.json", { axes: { a: Array(101).fill(1), b: Array(100).fill(1) } });
	await assert.rejects(diffCore(options), /exceeds/);
	put("case.json", { axes: { a: [1, 2] }, goldens: [null] });
	await assert.rejects(diffCore(options), /expected 2 golden/);
	put("case.json", { layout: "pip" });
	await assert.rejects(diffCore(options), /missing golden snapshot/);
	await assert.rejects(diffCore({ ...options, tolerance: -1 }), /Tolerance/);
	await assert.rejects(
		diffCore({ ...options, tolerance: Infinity }),
		/Tolerance/,
	);
	await assert.rejects(diffCore({ ...options, timeoutMs: 0 }), /Timeout/);
	await assert.rejects(
		diffCore({ ...options, cand: 'node "file' }),
		/unclosed quote/,
	);
});

test("invalid outputs, non-zero status and timeouts are harness errors", async (t) => {
	const { put, options } = workspace(t);
	put("case.json", { input: null, expected: null });
	const execute = (script: string, timeoutMs = 5000) => {
		writeFileSync(join(options.cwd, "fail.mjs"), script);
		return diffCore({ ...options, cand: "node fail.mjs", timeoutMs });
	};
	await assert.rejects(
		execute('console.log("not JSON")'),
		/candidate.*invalid JSON/,
	);
	await assert.rejects(
		execute('console.log("1e400")'),
		/outside the finite range/,
	);
	await assert.rejects(
		execute('console.error("bad flag");process.exit(4)'),
		/failed \(4\).*bad flag/,
	);
	await assert.rejects(
		execute("setTimeout(() => {}, 4000)", 100),
		/timeout after 100 ms/,
	);
});

test("mini-3os exposes only the missing PiP guard in both split zoom cases", async () => {
	const report = await diffCore({
		cwd: "examples/mini-3os",
		matrix: "fixtures",
		ref: "node core/reference.mjs",
		cand: "node core/candidate.mjs",
	});
	assert.equal(report.cases, 8);
	assert.equal(report.failed, 2);
	assert.equal(report.differences.length, 2);
	for (const [i, diff] of report.differences.entries()) {
		assert.match(diff.fixture, /"layout":"split","zoomActive":true/);
		assert.ok(diff.fixture.includes(`"multiClip":${i === 1}`));
		assert.equal(diff.path, "/webcam/reactiveZoom");
		assert.equal(diff.expected, false);
		assert.equal(diff.actual, true);
	}
});
