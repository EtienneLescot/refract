import assert from "node:assert/strict";
import {
	cpSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { check } from "../packages/cli/check.js";
import { loadProject, packageRoot } from "../packages/cli/load.js";

const root = join(packageRoot, "examples", "mini-mobile");

test("independent iOS and Android clients pass without a shared core or mutation budget", () => {
	const project = loadProject(root);
	assert.equal(project.config.core, undefined);
	assert.equal(project.config.budgets, undefined);
	const result = check(project, "all");
	assert.deepEqual(result.platforms, ["android", "ios"]);
	assert.deepEqual(result.findings, []);
	assert.deepEqual(check(project, "audit").findings, []);
});

test("only the documented keyboard exception permits the missing Android Done control", () => {
	const project = loadProject(root);
	project.states[0].platformExceptions = [];
	const { findings } = check(project, "all");
	assert.deepEqual(
		findings.map((f) => [f.code, f.stateId, f.platform, f.ruleId]),
		[["UNMAPPED_PLATFORM", "draft_offline", "android", "keyboard-done"]],
	);
});

test("changing only the Android restore key breaks resume_draft on a temporary copy", (t) => {
	const copy = mkdtempSync(join(tmpdir(), "mobile notes-"));
	t.after(() => rmSync(copy, { recursive: true, force: true }));
	cpSync(root, copy, { recursive: true });
	const path = join(copy, "android", "NoteField.kt");
	const original = readFileSync(path, "utf8");
	writeFileSync(path, original.replace('getString("body"', 'getString("old"'));
	const { findings } = check(loadProject(copy), "all");
	assert.deepEqual(
		findings.map((f) => [f.code, f.stateId, f.platform, f.ruleId, f.file]),
		[
			[
				"CONTRACT_CARDINALITY",
				"resume_draft",
				"android",
				"restore-draft",
				"android/NoteField.kt",
			],
		],
	);
});
