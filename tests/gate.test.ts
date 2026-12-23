import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { packageRoot } from "../packages/cli/load.js";
import {
	evaluateGate,
	matchGlob,
	type GateInput,
} from "../packages/gate/index.js";
import type {
	Invariant,
	Sequence,
	SequenceMetrics,
	State,
} from "../packages/model.js";

const cli = join(packageRoot, "dist", "packages", "cli", "index.js");

const goodMetrics: SequenceMetrics = {
	ffprobe: { codec: "h264", fps: 30, duration: 1.2, width: 320, height: 180 },
	frozenFrameRuns: [],
	frameDeltas: [0.02, 0.03],
	monotonicTimecode: true,
	decodeExitCode: 0,
};

const baseStates: State[] = [
	{
		id: "boot_smoke",
		group: "Core",
		surface: "Boot",
		priority: "P0",
		gate: "smoke-core",
		watchPaths: ["core/**"],
		preconditions: {},
		requiredControls: [],
		visibilityRules: [],
		platformExceptions: [],
	},
	{
		id: "inspector_panel",
		group: "UI",
		surface: "Inspector",
		priority: "P1",
		gate: "core",
		watchPaths: ["ui/inspector/**"],
		preconditions: {},
		requiredControls: [],
		visibilityRules: [],
		platformExceptions: [],
	},
	{
		id: "theme_polish",
		group: "UI",
		surface: "Theme",
		priority: "P3",
		gate: "advisory",
		watchPaths: ["ui/theme/**"],
		preconditions: {},
		requiredControls: [],
		visibilityRules: [],
		platformExceptions: [],
	},
];

const baseSequences: Sequence[] = [
	{
		id: "scrub_seq",
		group: "Timeline",
		surface: "Scrub",
		priority: "P2",
		gate: "core",
		watchPaths: ["timeline/**"],
		actions: [{ type: "scrub" }],
		assertions: { minDurationSec: 0.8, maxFrozenFrameRun: 2 },
	},
];

function makeInput(overrides: Partial<GateInput> = {}): GateInput {
	return {
		platforms: ["macos", "windows"],
		states: baseStates,
		sequences: baseSequences,
		afterEvidence: [
			{ scenarioId: "boot_smoke", platform: "macos", captured: true },
			{ scenarioId: "boot_smoke", platform: "windows", captured: true },
			{ scenarioId: "inspector_panel", platform: "macos", captured: true },
			{ scenarioId: "inspector_panel", platform: "windows", captured: true },
			{ scenarioId: "theme_polish", platform: "macos", captured: true },
			{ scenarioId: "theme_polish", platform: "windows", captured: true },
			{
				scenarioId: "scrub_seq",
				platform: "macos",
				kind: "sequence",
				captured: true,
				metrics: goodMetrics,
			},
			{
				scenarioId: "scrub_seq",
				platform: "windows",
				kind: "sequence",
				captured: true,
				metrics: goodMetrics,
			},
		],
		now: "2026-12-23T12:00:00Z",
		...overrides,
	};
}

test("matchGlob handles **, *, ?, and brace patterns deterministically", () => {
	assert.equal(
		matchGlob("native/*/Timeline*", "native/macos/TimelineScrubber.swift"),
		true,
	);
	assert.equal(matchGlob("native/**", "native/windows/sub/file.rs"), true);
	assert.equal(matchGlob("src/**/*.{ts,tsx}", "src/components/App.tsx"), true);
	assert.equal(matchGlob("ui/inspector/**", "ui/theme/colors.ts"), false);
});

test("evaluateGate returns PROMOTE_READY when all scenarios pass and SHA-256 matches", () => {
	const sha = "a".repeat(64);
	const verdict = evaluateGate(
		makeInput({
			expectedSha256: { macos: sha.toUpperCase(), windows: sha },
			actualSha256: { macos: sha, windows: sha },
		}),
	);
	assert.equal(verdict.verdict, "PROMOTE_READY");
	assert.equal(verdict.sha256Verified, true);
	assert.equal(verdict.counts.pass, 8);
	assert.equal(verdict.blockers.length, 0);
});

test("evaluateGate blocks on binary SHA-256 mismatch or missing digest", () => {
	const shaA = "a".repeat(64);
	const shaB = "b".repeat(64);
	const mismatch = evaluateGate(
		makeInput({
			expectedSha256: { macos: shaA, windows: shaA },
			actualSha256: { macos: shaB, windows: shaA },
		}),
	);
	assert.equal(mismatch.verdict, "BLOCKED_CUT_NEXT_RC");
	assert.equal(mismatch.sha256Verified, false);
	assert.ok(mismatch.blockers.some((b) => b.code === "BINARY_SHA256_MISMATCH"));

	const missing = evaluateGate(
		makeInput({
			expectedSha256: { macos: shaA },
			actualSha256: {},
		}),
	);
	assert.equal(missing.verdict, "BLOCKED_CUT_NEXT_RC");
	assert.ok(missing.blockers.some((b) => b.code === "MISSING_BINARY_SHA256"));
});

test("Smart Carry-Over: smoke-core always requires fresh pass; untouched P1/P2 carry over; touched watchPaths mark STALE", () => {
	// Skip inspector_panel (P1) and scrub_seq (P2) in after, keep boot_smoke (smoke-core) and theme_polish (P3)
	const partialAfter = makeInput().afterEvidence.filter(
		(e) => e.scenarioId === "boot_smoke" || e.scenarioId === "theme_polish",
	);
	const prevEvidence = [
		{
			scenarioId: "inspector_panel",
			platform: "macos",
			status: "PASS" as const,
		},
		{
			scenarioId: "inspector_panel",
			platform: "windows",
			status: "PASS" as const,
		},
		{ scenarioId: "scrub_seq", platform: "macos", status: "PASS" as const },
		{ scenarioId: "scrub_seq", platform: "windows", status: "PASS" as const },
	];

	// 1. Untouched -> CARRIED_OVER -> PROMOTE_READY
	const untouched = evaluateGate(
		makeInput({
			afterEvidence: partialAfter,
			prevEvidence,
			changedFiles: ["docs/README.md"],
		}),
	);
	assert.equal(untouched.verdict, "PROMOTE_READY");
	assert.equal(untouched.counts.carriedOver, 4);

	// 2. Changed file touches timeline/** -> scrub_seq is STALE -> BLOCKED_CUT_NEXT_RC
	const stale = evaluateGate(
		makeInput({
			afterEvidence: partialAfter,
			prevEvidence,
			changedFiles: ["timeline/scrubber.ts"],
		}),
	);
	assert.equal(stale.verdict, "BLOCKED_CUT_NEXT_RC");
	assert.equal(stale.counts.stale, 2);
	assert.equal(stale.counts.carriedOver, 2);

	// 3. smoke-core omitted in after even when present in prev -> MISSING -> BLOCKED_CUT_NEXT_RC
	const missingSmoke = evaluateGate(
		makeInput({
			afterEvidence: partialAfter.filter((e) => e.scenarioId !== "boot_smoke"),
			prevEvidence: [
				...prevEvidence,
				{ scenarioId: "boot_smoke", platform: "macos", status: "PASS" },
				{ scenarioId: "boot_smoke", platform: "windows", status: "PASS" },
			],
		}),
	);
	assert.equal(missingSmoke.verdict, "BLOCKED_CUT_NEXT_RC");
	assert.equal(missingSmoke.counts.missing, 2);
});

test("evaluateGate derives watchPaths from invariants.yaml files", () => {
	const invariants: Invariant[] = [
		{
			id: "inv-inspector",
			domain: "ui",
			description: "Inspector invariant",
			states: ["inspector_panel"],
			files: ["shared/inspector_model.ts"],
			checks: [],
		},
	];
	const stateWithoutWatch: State = {
		...baseStates[1],
		watchPaths: undefined,
	};
	const partialAfter = makeInput().afterEvidence.filter(
		(e) => e.scenarioId !== "inspector_panel",
	);
	const verdict = evaluateGate(
		makeInput({
			states: [baseStates[0], stateWithoutWatch, baseStates[2]],
			invariants,
			afterEvidence: partialAfter,
			prevEvidence: [
				{ scenarioId: "inspector_panel", platform: "macos", status: "PASS" },
				{ scenarioId: "inspector_panel", platform: "windows", status: "PASS" },
			],
			changedFiles: ["shared/inspector_model.ts"],
		}),
	);
	assert.equal(verdict.verdict, "BLOCKED_CUT_NEXT_RC");
	assert.equal(verdict.counts.stale, 2);
});

test("signed waivers unblock non-blockers unless expired, and NEVER waive P0/smoke-core", () => {
	const failingP1 = makeInput().afterEvidence.map((e) =>
		e.scenarioId === "inspector_panel" && e.platform === "windows"
			? { ...e, reviewVerdict: "bug" as const, reviewNote: "Minor clipping" }
			: e,
	);
	const validWaiver = {
		id: "w-1",
		scenarioId: "inspector_panel",
		platform: "windows",
		reason: "Tracked in #42",
		approvedBy: "etienne",
		signature: "sig-ok",
		expiresAt: "2027-01-01T00:00:00Z",
	};
	const waived = evaluateGate(
		makeInput({ afterEvidence: failingP1, waivers: [validWaiver] }),
	);
	assert.equal(waived.verdict, "PROMOTE_READY");
	assert.equal(waived.counts.waived, 1);

	const expired = evaluateGate(
		makeInput({
			afterEvidence: failingP1,
			waivers: [{ ...validWaiver, expiresAt: "2026-01-01T00:00:00Z" }],
		}),
	);
	assert.equal(expired.verdict, "BLOCKED_CUT_NEXT_RC");

	const failingP0 = makeInput().afterEvidence.map((e) =>
		e.scenarioId === "boot_smoke" && e.platform === "macos"
			? { ...e, captured: false, harnessError: "Crashed" }
			: e,
	);
	const p0WaiverAttempt = evaluateGate(
		makeInput({
			afterEvidence: failingP0,
			waivers: [{ ...validWaiver, scenarioId: "boot_smoke", platform: "*" }],
		}),
	);
	assert.equal(p0WaiverAttempt.verdict, "BLOCKED_CUT_NEXT_RC");
	assert.equal(p0WaiverAttempt.counts.waived, 0);
});

test("P3 advisory failure and unreviewed non-blockers produce NEEDS_OWNER_DECISION", () => {
	const p3Fail = makeInput().afterEvidence.map((e) =>
		e.scenarioId === "theme_polish" && e.platform === "macos"
			? { ...e, reviewVerdict: "bug" as const, reviewNote: "Tint off" }
			: e,
	);
	const adv = evaluateGate(makeInput({ afterEvidence: p3Fail }));
	assert.equal(adv.verdict, "NEEDS_OWNER_DECISION");
	assert.equal(adv.ownerDecisions.length, 1);

	const unreviewedP1 = makeInput().afterEvidence.map((e) =>
		e.scenarioId === "inspector_panel" && e.platform === "macos"
			? { ...e, reviewVerdict: "unreviewed" as const }
			: e,
	);
	const unrev = evaluateGate(makeInput({ afterEvidence: unreviewedP1 }));
	assert.equal(unrev.verdict, "NEEDS_OWNER_DECISION");
});

test("CLI parity gate exits 1 when blocked and supports waivers & sha256 validation", (t: TestContext) => {
	const root = mkdtempSync(join(tmpdir(), "refract gate-cli "));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	mkdirSync(join(root, "parity"), { recursive: true });
	mkdirSync(join(root, "src"), { recursive: true });
	mkdirSync(join(root, "after/macos"), { recursive: true });
	writeFileSync(join(root, "src/app.ts"), "export const x = 1;\n");
	writeFileSync(
		join(root, "parity.config.json"),
		JSON.stringify({
			name: "GateCLI",
			platforms: { macos: { lang: "ts", root: "src" } },
			ssot: {
				states: "parity/states.json",
				contracts: "parity/contracts.json",
				rubric: "parity/rubric.json",
				invariants: "parity/invariants.yaml",
			},
		}),
	);
	writeFileSync(
		join(root, "parity/states.json"),
		JSON.stringify({
			states: [
				{
					id: "home",
					group: "Main",
					surface: "Home",
					priority: "P1",
					gate: "core",
					preconditions: {},
					requiredControls: [],
					visibilityRules: [],
					platformExceptions: [],
				},
			],
		}),
	);
	writeFileSync(
		join(root, "parity/contracts.json"),
		JSON.stringify({
			contracts: [
				{
					id: "c1",
					commandId: "cmd",
					states: ["home"],
					platforms: { macos: { pattern: "export" } },
				},
			],
			interactions: [],
		}),
	);
	writeFileSync(
		join(root, "parity/rubric.json"),
		JSON.stringify({
			adaptations: [{ id: "a1", description: "Native adaptation" }],
			redLines: [{ id: "r1", description: "No missing UI" }],
		}),
	);
	writeFileSync(join(root, "parity/invariants.yaml"), "invariants: []\n");
	writeFileSync(
		join(root, "after/macos/_capture.json"),
		JSON.stringify({
			version: 1,
			platform: "macos",
			binarySha256: "f".repeat(64),
			results: [
				{
					stateId: "home",
					status: "harness",
					errors: [{ phase: "capture", message: "boom" }],
				},
			],
		}),
	);

	const blocked = spawnSync(
		process.execPath,
		[cli, "gate", "--root", root, "--after", "after", "--json"],
		{ windowsHide: true, encoding: "utf8" },
	);
	assert.equal(blocked.status, 1, blocked.stderr || blocked.stdout);
	assert.equal(JSON.parse(blocked.stdout).verdict, "BLOCKED_CUT_NEXT_RC");

	writeFileSync(
		join(root, "waivers.json"),
		JSON.stringify({
			waivers: [
				{
					id: "w1",
					scenarioId: "home",
					platform: "macos",
					reason: "Known CI flake",
					approvedBy: "etienne",
					signature: "sig-123",
				},
			],
		}),
	);
	const waived = spawnSync(
		process.execPath,
		[
			cli,
			"gate",
			"--root",
			root,
			"--after",
			"after",
			"--waivers",
			"waivers.json",
			"--expected-sha256",
			`macos=${"f".repeat(64)}`,
			"--json",
		],
		{ windowsHide: true, encoding: "utf8" },
	);
	assert.equal(waived.status, 0, waived.stderr || waived.stdout);
	assert.equal(JSON.parse(waived.stdout).verdict, "PROMOTE_READY");
});

test("gate/evaluate.ts has zero node:* imports, blocks path traversal in _capture.json, and rejects failed prev sequence decodeExitCode", (t: TestContext) => {
	const evaluateSource = readFileSync(
		join(packageRoot, "packages/gate/evaluate.ts"),
		"utf8",
	);
	const assertionsSource = readFileSync(
		join(packageRoot, "packages/capture/assertions.ts"),
		"utf8",
	);
	assert.doesNotMatch(evaluateSource, /["']node:/);
	assert.doesNotMatch(assertionsSource, /["']node:/);

	const root = mkdtempSync(join(tmpdir(), "refract gate-sec "));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	mkdirSync(join(root, "parity"), { recursive: true });
	mkdirSync(join(root, "src"), { recursive: true });
	mkdirSync(join(root, "after/macos"), { recursive: true });
	mkdirSync(join(root, "prev/macos"), { recursive: true });
	writeFileSync(join(root, "src/app.ts"), "export const x = 1;\n");
	writeFileSync(
		join(root, "parity.config.json"),
		JSON.stringify({
			name: "GateSec",
			platforms: { macos: { lang: "ts", root: "src" } },
			ssot: {
				states: "parity/states.json",
				sequences: "parity/sequences.json",
				contracts: "parity/contracts.json",
				rubric: "parity/rubric.json",
				invariants: "parity/invariants.yaml",
			},
		}),
	);
	writeFileSync(
		join(root, "parity/states.json"),
		JSON.stringify({
			states: [
				{
					id: "home",
					group: "Main",
					surface: "Home",
					priority: "P1",
					gate: "core",
					preconditions: {},
					requiredControls: [],
					visibilityRules: [],
					platformExceptions: [],
				},
			],
		}),
	);
	writeFileSync(
		join(root, "parity/sequences.json"),
		JSON.stringify({
			sequences: [
				{
					id: "scrub",
					group: "Main",
					surface: "Scrub",
					priority: "P1",
					gate: "core",
					actions: [{ type: "scrub" }],
				},
			],
		}),
	);
	writeFileSync(
		join(root, "parity/contracts.json"),
		JSON.stringify({
			contracts: [
				{
					id: "c1",
					commandId: "cmd",
					states: ["home"],
					platforms: { macos: { pattern: "export" } },
				},
			],
			interactions: [],
		}),
	);
	writeFileSync(
		join(root, "parity/rubric.json"),
		JSON.stringify({
			adaptations: [{ id: "a1", description: "Native adaptation" }],
			redLines: [{ id: "r1", description: "No missing UI" }],
		}),
	);
	writeFileSync(join(root, "parity/invariants.yaml"), "invariants: []\n");

	writeFileSync(
		join(root, "outside.metrics.json"),
		JSON.stringify(goodMetrics),
	);
	writeFileSync(
		join(root, "after/macos/_capture.json"),
		JSON.stringify({
			version: 1,
			platform: "macos",
			results: [
				{ stateId: "home", status: "captured", file: "macos/home.png" },
				{
					stateId: "scrub",
					kind: "sequence",
					status: "captured",
					file: "macos/scrub.mp4",
					metricsFile: "../outside.metrics.json",
				},
			],
		}),
	);
	const trav = spawnSync(
		process.execPath,
		[cli, "gate", "--root", root, "--after", "after", "--json"],
		{ windowsHide: true, encoding: "utf8" },
	);
	assert.equal(trav.status, 1, trav.stderr || trav.stdout);
	const travJson = JSON.parse(trav.stdout);
	assert.equal(travJson.verdict, "BLOCKED_CUT_NEXT_RC");
	assert.match(JSON.stringify(travJson.blockers), /escapes root/i);

	const fakeMp4 = Buffer.alloc(32);
	fakeMp4.writeUInt32BE(24, 0);
	fakeMp4.write("ftypisom", 4, "ascii");
	writeFileSync(join(root, "prev/macos/scrub.mp4"), fakeMp4);
	writeFileSync(
		join(root, "prev/macos/scrub.metrics.json"),
		JSON.stringify({ ...goodMetrics, decodeExitCode: 1 }),
	);
	writeFileSync(
		join(root, "after/macos/_capture.json"),
		JSON.stringify({
			version: 1,
			platform: "macos",
			results: [
				{ stateId: "home", status: "captured", file: "macos/home.png" },
			],
		}),
	);
	const prevBad = spawnSync(
		process.execPath,
		[
			cli,
			"gate",
			"--root",
			root,
			"--after",
			"after",
			"--prev",
			"prev",
			"--json",
		],
		{ windowsHide: true, encoding: "utf8" },
	);
	assert.equal(prevBad.status, 1, prevBad.stderr || prevBad.stdout);
	const prevBadJson = JSON.parse(prevBad.stdout);
	assert.equal(prevBadJson.verdict, "BLOCKED_CUT_NEXT_RC");
	assert.equal(prevBadJson.counts.carriedOver, 0);
	assert.equal(prevBadJson.counts.missing, 1);
});
