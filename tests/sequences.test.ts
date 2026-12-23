import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
	cpSync,
	existsSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { capture } from "../packages/capture/index.js";
import {
	computeFrameStats,
	evaluateSequenceAssertions,
} from "../packages/capture/sequence.js";
import { check } from "../packages/cli/check.js";
import { context } from "../packages/cli/context.js";
import { loadProject, packageRoot } from "../packages/cli/load.js";
import type { SequenceMetrics } from "../packages/model.js";

const cli = join(packageRoot, "dist", "packages", "cli", "index.js");
const seqExample = join(packageRoot, "examples", "sequence-scrubbing");

function fakeMp4(): Buffer {
	// Minimal valid ftyp box header (>= 16 bytes) for driver-supplied metrics tests.
	const buf = Buffer.alloc(32);
	buf.writeUInt32BE(24, 0);
	buf.write("ftypisom", 4, "ascii");
	return buf;
}

const samplePng =
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

test("sequence assertions catch duration, frozen frames, timecode, audio, preview-export delta, and decode errors", () => {
	const good: SequenceMetrics = {
		ffprobe: {
			codec: "h264",
			fps: 30,
			duration: 1.5,
			width: 1280,
			height: 720,
			audioCodec: "aac",
			hasAudio: true,
		},
		frozenFrameRuns: [{ startFrame: 0, length: 2 }],
		frameDeltas: [0.01, 0.02, 0.0],
		monotonicTimecode: true,
		decodeExitCode: 0,
		hasAudio: true,
		previewExportDelta: 0.015,
	};
	assert.deepEqual(
		evaluateSequenceAssertions(good, {
			minDurationSec: 1.0,
			maxFrozenFrameRun: 3,
			requireMonotonicTimecode: true,
			requireAudioTrack: true,
			maxPreviewExportDelta: 0.02,
		}),
		[],
	);

	const bad: SequenceMetrics = {
		...good,
		ffprobe: {
			...good.ffprobe,
			duration: 0.4,
			audioCodec: null,
			hasAudio: false,
		},
		frozenFrameRuns: [{ startFrame: 2, length: 7 }],
		monotonicTimecode: false,
		decodeExitCode: 1,
		hasAudio: false,
		previewExportDelta: 0.25,
	};
	const failures = evaluateSequenceAssertions(bad, {
		minDurationSec: 1.0,
		maxFrozenFrameRun: 3,
		requireMonotonicTimecode: true,
		requireAudioTrack: true,
		maxPreviewExportDelta: 0.05,
	});
	assert.equal(failures.length, 6);
	assert.match(failures.join("\n"), /decode failed/i);
	assert.match(failures.join("\n"), /minDurationSec/);
	assert.match(failures.join("\n"), /maxFrozenFrameRun/);
	assert.match(failures.join("\n"), /monotonically/);
	assert.match(failures.join("\n"), /audio track/);
	assert.match(failures.join("\n"), /maxPreviewExportDelta/);
});

test("computeFrameStats detects frozen frame runs and computes normalized frame deltas", () => {
	const frameBytes = 4;
	// 5 frames: F0=0, F1=0, F2=0 (3 frozen frames), F3=255, F4=255 (2 frozen frames)
	const buf = Buffer.from([
		0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255, 255, 255, 255, 255, 255, 255,
	]);
	const stats = computeFrameStats(buf, frameBytes, 10);
	assert.equal(stats.totalFrames, 5);
	assert.deepEqual(stats.frameDeltas, [0, 0, 1, 0]);
	assert.deepEqual(stats.frozenFrameRuns, [
		{ startFrame: 0, length: 3, startSec: 0, durationSec: 0.3 },
		{ startFrame: 3, length: 2, startSec: 0.3, durationSec: 0.2 },
	]);
});

test("capture --sequences runs driver with REFRACT_MODE=sequence, validates metrics, and records assertion failures", async (t: TestContext) => {
	const root = mkdtempSync(join(tmpdir(), "refract seq "));
	t.after(() => rmSync(root, { recursive: true, force: true }));

	writeFileSync(
		join(root, "driver.mjs"),
		`
import { writeFileSync } from "node:fs";
const {
  REFRACT_MODE,
  REFRACT_STATE_ID,
  REFRACT_OUTPUT,
  REFRACT_OUTPUT_SHEET,
  REFRACT_OUTPUT_METRICS,
} = process.env;
if (REFRACT_MODE === "sequence") {
  writeFileSync(REFRACT_OUTPUT, Buffer.from(${JSON.stringify(fakeMp4().toString("base64"))}, "base64"));
  writeFileSync(REFRACT_OUTPUT_SHEET, Buffer.from("${samplePng}", "base64"));
  const duration = REFRACT_STATE_ID === "frozen_seq" ? 0.2 : 1.2;
  const frozenFrameRuns = REFRACT_STATE_ID === "frozen_seq" ? [{ startFrame: 0, length: 8 }] : [];
  writeFileSync(REFRACT_OUTPUT_METRICS, JSON.stringify({
    stateId: REFRACT_STATE_ID,
    ffprobe: { codec: "h264", fps: 30, duration, width: 320, height: 180 },
    frozenFrameRuns,
    frameDeltas: [0.02, 0.03],
    monotonicTimecode: true,
    decodeExitCode: 0,
  }));
} else {
  writeFileSync(REFRACT_OUTPUT, Buffer.from("${samplePng}", "base64"));
}
`,
	);

	writeFileSync(
		join(root, "plan.json"),
		JSON.stringify({
			platforms: {
				macos: {
					driver: "command",
					command: [process.execPath, "driver.mjs"],
				},
			},
			states: [{ id: "idle", group: "Main", surface: "Idle" }],
			sequences: [
				{
					id: "smooth_seq",
					group: "Main",
					surface: "Smooth scrub",
					actions: [{ type: "scrub", from: 0, to: 1 }],
					assertions: {
						minDurationSec: 0.8,
						maxFrozenFrameRun: 3,
						requireMonotonicTimecode: true,
					},
				},
				{
					id: "frozen_seq",
					group: "Main",
					surface: "Frozen scrub",
					actions: [{ type: "scrub", from: 0, to: 1 }],
					assertions: {
						minDurationSec: 0.8,
						maxFrozenFrameRun: 3,
					},
				},
			],
		}),
	);

	const dry = await capture({
		root,
		plan: "plan.json",
		platform: "macos",
		out: "out-dry",
		sequences: true,
		dryRun: true,
	});
	assert.equal(dry.states, 3);
	assert.deepEqual(
		dry.results.map((r) => [r.stateId, "file" in r ? r.file : ""]),
		[
			["idle", "macos/idle.png"],
			["smooth_seq", "macos/smooth_seq.mp4"],
			["frozen_seq", "macos/frozen_seq.mp4"],
		],
	);

	const res = await capture({
		root,
		plan: "plan.json",
		platform: "macos",
		out: "out",
		sequences: true,
		binarySha256: "a".repeat(64),
	});
	assert.equal(res.captured, 3);
	assert.equal(res.harness, 0);
	assert.equal(res.binarySha256, "a".repeat(64));
	assert.ok(existsSync(join(root, "out/macos/smooth_seq.mp4")));
	assert.ok(existsSync(join(root, "out/macos/smooth_seq.sheet.png")));
	assert.ok(existsSync(join(root, "out/macos/smooth_seq.metrics.json")));

	const report = JSON.parse(
		readFileSync(join(root, "out/macos/_capture.json"), "utf8"),
	);
	assert.equal(report.results[1].assertionsPassed, true);
	assert.equal(report.results[2].assertionsPassed, false);
	assert.equal(report.results[2].assertionFailures.length, 2);
});

test("sequence-scrubbing example loads, passes check/audit/context/gate/gallery", (t: TestContext) => {
	const project = loadProject(seqExample);
	assert.equal(project.states[0].priority, "P0");
	assert.equal(project.states[0].gate, "smoke-core");
	assert.equal(project.sequences?.length, 2);
	assert.deepEqual(check(project, "all").findings, []);
	assert.deepEqual(check(project, "audit").findings, []);

	const ctx = context(project, "timeline_scrub");
	assert.equal(ctx.sequences?.length, 1);
	assert.equal(ctx.sequences?.[0].id, "timeline_scrub");

	const tempOut = mkdtempSync(join(tmpdir(), "refract seq ex "));
	t.after(() => rmSync(tempOut, { recursive: true, force: true }));
	const sha =
		"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
	const gateRes = spawnSync(
		process.execPath,
		[
			cli,
			"gate",
			"--root",
			seqExample,
			"--after",
			"captures/after",
			"--prev",
			"captures/prev",
			"--changed-files",
			"captures/changed.txt",
			"--expected-sha256",
			`macos=${sha},windows=${sha}`,
			"--json",
		],
		{ windowsHide: true, encoding: "utf8" },
	);
	assert.equal(gateRes.status, 0, gateRes.stderr || gateRes.stdout);
	const gateJson = JSON.parse(gateRes.stdout);
	assert.equal(gateJson.verdict, "PROMOTE_READY");
	assert.equal(gateJson.counts.pass, 4);
	assert.equal(gateJson.counts.carriedOver, 2);

	const galleryRes = spawnSync(
		process.execPath,
		[
			cli,
			"gallery",
			"--root",
			seqExample,
			"--before",
			"captures/prev",
			"--after",
			"captures/after",
			"--out",
			tempOut,
			"--json",
		],
		{ windowsHide: true, encoding: "utf8" },
	);
	assert.equal(galleryRes.status, 0, galleryRes.stderr || galleryRes.stdout);
	const galleryJson = JSON.parse(galleryRes.stdout);
	assert.equal(galleryJson.states, 3);
	assert.ok(galleryJson.videos > 0);
	const html = readFileSync(join(tempOut, "index.html"), "utf8");
	assert.ok(html.includes('type="video/mp4"'));
	assert.ok(html.includes("seqToolbar"));
	assert.ok(html.includes("syncToggle"));
});

test("capture rejects invalid sequence metrics against sequence-metrics.schema.json", async (t: TestContext) => {
	const root = mkdtempSync(join(tmpdir(), "refract bad-metrics "));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	cpSync(seqExample, root, { recursive: true });
	writeFileSync(
		join(root, "capture-sequence.mjs"),
		`
import { writeFileSync } from "node:fs";
writeFileSync(process.env.REFRACT_OUTPUT, Buffer.from(${JSON.stringify(fakeMp4().toString("base64"))}, "base64"));
writeFileSync(process.env.REFRACT_OUTPUT_METRICS, JSON.stringify({ broken: true }));
`,
	);
	const res = await capture({
		root,
		platform: "macos",
		out: "bad-out",
		states: "timeline_scrub",
		sequences: true,
	});
	assert.equal(res.harness, 1);
	assert.equal(res.results[0].status, "harness");
});

test("computeFrameStats rejects non-positive frameBytes", () => {
	assert.throws(() => computeFrameStats(Buffer.alloc(8), 0, 30), RangeError);
	assert.throws(() => computeFrameStats(Buffer.alloc(8), -4, 30), RangeError);
});
