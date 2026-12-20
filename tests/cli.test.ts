import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { parse } from "yaml";
import { check, budgetFindings } from "../packages/cli/check.js";
import { context } from "../packages/cli/context.js";
import { initProject } from "../packages/cli/init.js";
import { loadProject, packageRoot } from "../packages/cli/load.js";
import type { Finding } from "../packages/model.js";

const desktop = join(packageRoot, "examples", "mini-3os");
const cli = join(packageRoot, "dist", "packages", "cli", "index.js");
const read = (path: string) => readFileSync(path, "utf8");
const doc = (path: string) => JSON.parse(read(path));

function workspace(t: TestContext, copy = false) {
	const root = mkdtempSync(join(tmpdir(), "refract test "));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	if (copy) cpSync(desktop, root, { recursive: true });
	return root;
}

function run(root: string, status: number, ...args: string[]) {
	const result = spawnSync(
		process.execPath,
		[cli, ...args, "--root", root, "--json"],
		{ windowsHide: true, encoding: "utf8" },
	);
	assert.equal(result.status, status, result.stderr || result.stdout);
	assert.equal(result.stderr, "");
	const payload = JSON.parse(result.stdout);
	assert.equal(payload.ok, status === 0);
	return payload;
}

test("init creates a valid, domain-independent starter including five schemas, Markdown, YAML and CI", (t) => {
	const root = workspace(t);
	const created: string[] = run(root, 0, "init").created;
	assert.equal(created.filter((p) => p.endsWith(".schema.json")).length, 5);
	for (const name of created)
		assert.doesNotMatch(
			read(join(root, name)),
			/openscreen|reactiveZoom|picture-in-picture|webcam|build_scene/i,
		);
	const ci = parse(read(join(root, ".github/workflows/parity.yml")));
	assert.ok(ci.jobs.verify);
	const project = loadProject(root);
	assert.equal(project.rubric.redLines.length, 7);
	assert.equal(project.rubric.adaptations.length, 4);
	assert.equal(project.config.core, undefined);
	assert.equal(check(project, "all").findings.length, 0);
	assert.equal(check(project, "audit").findings.length, 0);
	assert.throws(() => initProject(root), /Already exists/);
});

test("init detects a conflict before writing any file", (t) => {
	const root = workspace(t);
	const folder = join(root, ".github/workflows");
	mkdirSync(folder, { recursive: true });
	const yaml = join(folder, "parity.yml");
	writeFileSync(yaml, "existing");
	assert.throws(() => initProject(root), /Already exists/);
	assert.equal(read(yaml), "existing");
	assert.equal(existsSync(join(root, "parity")), false);
});

test("all five loaded documents are schema-validated before checks", (t) => {
	const root = workspace(t, true);
	for (const path of [
		"parity.config.json",
		"parity/states.json",
		"parity/contracts.json",
		"parity/rubric.json",
		"parity/invariants.yaml",
	]) {
		const file = join(root, path);
		const original = read(file);
		writeFileSync(file, "{}");
		assert.throws(() => loadProject(root), /must have required property/);
		writeFileSync(file, original);
	}
	const file = join(root, "parity/states.json");
	const states = doc(file);
	states.states[1].id = states.states[0].id;
	writeFileSync(file, JSON.stringify(states));
	assert.throws(() => loadProject(root), /Duplicate state/);
});

test("invalid paths, unknown state links, non-existent platforms and invalid flags are harness errors", (t) => {
	const root = workspace(t, true);
	const file = join(root, "parity/contracts.json");
	const rules = doc(file);
	rules.contracts[0].states = ["no_such_state"];
	writeFileSync(file, JSON.stringify(rules));
	assert.throws(() => loadProject(root), /unknown state/);
	const config = join(root, "parity.config.json");
	const data = doc(config);
	data.platforms.windows.root = "../outside";
	writeFileSync(config, JSON.stringify(data));
	assert.throws(() => loadProject(root), /must match pattern/);
	assert.match(
		run(desktop, 2, "check", "--platform", "win32").error.message,
		/Unknown platform/,
	);
	assert.equal(run(desktop, 2, "check", "--typo").error.code, "HARNESS_ERROR");
});

test("desktop CLI isolates the two injected static failures and supports scoped checks", () => {
	const result = run(desktop, 1, "check", "--strict");
	assert.deepEqual(
		result.findings.map((item: Finding) => [
			item.code,
			item.platform,
			item.line,
		]),
		[
			["CONTRACT_FORBIDDEN", "windows", 3],
			["SWIFT_BUTTON_HIT_TARGET", "macos", 8],
		],
	);
	const windows = run(
		desktop,
		1,
		"check",
		"contracts",
		"--platform",
		"windows",
	);
	assert.equal(windows.findings.length, 1);
	assert.equal(windows.findings[0].ruleId, "position-icon");
	assert.deepEqual(
		run(desktop, 0, "check", "--platform", "linux", "--strict").findings,
		[],
	);
	const human = spawnSync(process.execPath, [cli, "check", "--strict"], {
		cwd: desktop,
		encoding: "utf8",
		windowsHide: true,
	});
	assert.equal(human.status, 1);
	assert.match(human.stdout, /native\/macos\/Toolbar\.swift:8/);
	assert.match(human.stdout, /2 blocking/);
});

test("fixing all three faults in a temporary copy turns both gates green", (t) => {
	const root = workspace(t, true);
	const replace = (name: string, from: string, to: string) => {
		const file = join(root, name);
		const original = read(file);
		assert.ok(original.includes(from));
		writeFileSync(file, original.replace(from, to));
	};
	replace("native/windows/main.rs", 'Icon::Text("↗")', "Icon::AnchorGrid");
	replace(
		"native/macos/Toolbar.swift",
		"minHeight: 36)",
		"minHeight: 36).contentShape(Rectangle())",
	);
	replace(
		"core/candidate.mjs",
		"reactiveZoom: zoomActive",
		'reactiveZoom: layout === "pip" && zoomActive',
	);
	assert.equal(run(root, 0, "check", "--strict").findings.length, 0);
	const result = run(
		root,
		0,
		"diff-core",
		"--matrix",
		"fixtures",
		"--ref",
		"node core/reference.mjs",
		"--cand",
		"node core/candidate.mjs",
	);
	assert.equal(result.cases, 8);
	assert.equal(result.failed, 0);
});

test("warnings block only strict checks", (t) => {
	const root = workspace(t, true);
	const file = join(root, "parity/contracts.json");
	const rules = doc(file);
	rules.interactions[0].severity = "warning";
	writeFileSync(file, JSON.stringify(rules));
	for (const strict of [false, true]) {
		const result = run(
			root,
			strict ? 1 : 0,
			"check",
			"interactions",
			...(strict ? ["--strict"] : []),
		);
		assert.equal(result.findings[0].severity, "warning");
	}
});

test("context selects a state, a domain or an exact source path with scoped proof links", () => {
	const project = loadProject(desktop);
	const state = context(project, "anchor_picker");
	assert.deepEqual(
		state.contracts.map((c) => c.id),
		["position-icon"],
	);
	assert.deepEqual(
		state.rubric.redLines.map((r) => r.id),
		["business-icon", "catalog"],
	);
	assert.equal(state.captures[0].available, true);
	const core = context(project, "core\\candidate.mjs");
	assert.deepEqual(
		core.invariants.map((i) => i.id),
		["reactive-zoom"],
	);
	assert.deepEqual(
		context(project, join(desktop, "core/candidate.mjs")).invariants,
		core.invariants,
	);
	assert.equal(core.contracts.length, 0);
	assert.equal(core.diff?.matrix, "fixtures");
	assert.deepEqual(
		context(project, "layout").states.map((s) => s.id),
		["anchor_picker", "split_zoom"],
	);
	assert.throws(() => context(project, "candidate"), /No state/);
});

test("audit flags an empty check list, a missing fixture and a link to the wrong verifier kind", () => {
	const project = loadProject(desktop);
	assert.deepEqual(check(project, "audit").findings, []);
	project.invariants[0].checks = [];
	project.invariants[1].checks = [{ kind: "interaction", id: "position-icon" }];
	project.invariants[2].checks = [{ kind: "diff", id: "absent.json" }];
	const result = check(project, "audit");
	assert.equal(result.findings.length, 3);
	assert.ok(result.findings.every((f) => f.code === "UNENFORCED_INVARIANT"));
});

test("the ratchet rejects a looser, disabled or deleted budget and calls out unused capacity", (t) => {
	const old = {
		mode: "ratchet" as const,
		max: 1,
		baseline: { mac: 1, win: 0 },
	};
	const counts = { mac: 0, win: 0 };
	for (const next of [
		undefined,
		{ ...old, max: 2 },
		{ ...old, mode: "fixed" as const },
		{ ...old, baseline: undefined },
		{ ...old, baseline: { mac: 0, win: 1 } },
	]) {
		assert.equal(
			budgetFindings(next, counts, old)[0].code,
			"RATCHET_REGRESSION",
		);
	}
	assert.equal(budgetFindings(old, counts, old, true)[0].code, "BUDGET_DRIFT");
	const root = workspace(t, true);
	const file = join(root, "parity.config.json");
	const current = doc(file);
	writeFileSync(join(root, "prior.json"), read(file));
	current.budgets.directUiDocMutation.max = 1;
	writeFileSync(file, JSON.stringify(current));
	const result = run(root, 1, "audit", "--baseline", "prior.json");
	assert.deepEqual(
		result.findings.map((f: Finding) => f.code),
		["RATCHET_REGRESSION", "BUDGET_DRIFT"],
	);
});

test("the demo gallery keeps the absent Linux capture separate from five product observations", (t) => {
	const out = workspace(t);
	const summary = run(
		desktop,
		0,
		"gallery",
		"--reference",
		"captures/reference",
		"--before",
		"captures/before",
		"--after",
		"captures/after",
		"--out",
		out,
	);
	assert.equal(summary.images, 20);
	assert.deepEqual(doc(join(out, "_report.json")).summary, {
		states: 3,
		images: 20,
		missing: 1,
		harness: 1,
		bugs: 5,
	});
	assert.ok(read(join(out, "index.html")).includes("Refract"));
});
