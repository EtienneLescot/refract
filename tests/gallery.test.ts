import assert from "node:assert/strict";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test, type TestContext } from "node:test";
import { Script } from "node:vm";
import {
	generateGallery,
	type GalleryReport,
} from "../packages/gallery/index.js";

const png =
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

function workspace(t: TestContext) {
	const root = mkdtempSync(join(tmpdir(), "parity gallery "));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const before = join(root, "before");
	const after = join(root, "after");
	const reference = join(root, "reference");
	const out = join(root, "review");
	for (const dir of [before, after, reference]) mkdirSync(dir);
	const capture = (name: string, data = Buffer.from(png, "base64")) => {
		const path = join(root, name);
		mkdirSync(dirname(path), { recursive: true });
		writeFileSync(path, data);
	};
	const reviews = (items: unknown) =>
		writeFileSync(join(after, "_reviews.json"), JSON.stringify(items));
	const html = () => readFileSync(join(out, "index.html"), "utf8");
	const report = (): GalleryReport =>
		JSON.parse(readFileSync(join(out, "_report.json"), "utf8"));
	return {
		capture,
		reviews,
		html,
		report,
		options: { before, after, out },
		reference,
	};
}

test("discovers states across platforms, embeds PNGs once and writes a stable offline review", (t) => {
	const { options, capture, report, html } = workspace(t);
	capture("before/windows/zoom.png");
	capture("after/windows/zoom.png");
	capture("after/linux/clip.PNG");
	assert.deepEqual(generateGallery(options), {
		states: 2,
		images: 3,
		missing: 5,
	});
	const data = report();
	assert.deepEqual(data.platforms, ["linux", "windows"]);
	assert.deepEqual(data.stages, ["before", "after"]);
	assert.deepEqual(
		data.states.map((s) => s.id),
		["clip", "zoom"],
	);
	const comparison = data.states[1].comparisons[1];
	assert.equal(comparison.verdict, "unreviewed");
	assert.equal(
		resolve(options.out, comparison.files.before ?? ""),
		join(options.before, "windows", "zoom.png"),
	);
	const first = html();
	assert.equal(first.split(png).length - 1, 3);
	assert.doesNotMatch(first, /https?:\/\//i);
	assert.doesNotMatch(first, /\.\.\/before\//);
	const embedded = first.match(
		/<script id="data" type="application\/json">(.+?)<\/script>/s,
	);
	assert.ok(embedded);
	const inline: GalleryReport = JSON.parse(embedded[1]).report;
	for (const { comparisons } of inline.states) {
		for (const row of comparisons) {
			for (const ref of Object.values(row.files)) {
				if (ref)
					assert.ok(
						first.includes(
							`<script id="${ref}" type="image/png">${png}</script>`,
						),
					);
			}
		}
	}
	generateGallery(options);
	assert.equal(html(), first);
});

test("shares one fallback reference across platforms and prioritizes a platform-specific file", (t) => {
	const { options, reference, capture, report, html } = workspace(t);
	capture("reference/title.png");
	capture("reference/macos/title.png");
	const result = generateGallery({
		...options,
		reference,
		platforms: ["linux", "windows", "macos"],
	});
	assert.deepEqual(result, { states: 1, images: 2, missing: 6 });
	const data = report();
	assert.deepEqual(data.stages, ["reference", "before", "after"]);
	const [linux, mac, win] = data.states[0].comparisons;
	assert.equal(linux.files.reference, win.files.reference);
	assert.notEqual(mac.files.reference, win.files.reference);
	assert.equal(html().split(png).length - 1, 2);
});

test("missing evidence stays distinct from a reviewed bug and never creates a false pass", (t) => {
	const { options, capture, reviews, report } = workspace(t);
	capture("before/linux/empty.png", Buffer.from("not PNG"));
	capture("after/windows/empty.png");
	reviews([
		{ stateId: "empty", platform: "linux", verdict: "pass" },
		{
			stateId: "empty",
			platform: "windows",
			verdict: "bug",
			note: "Wrong icon",
		},
	]);
	const states = [{ id: "empty", group: "Editor", surface: "No selection" }];
	generateGallery({ ...options, states, platforms: ["macos"] });
	const data = report();
	assert.deepEqual(data.summary, {
		states: 1,
		images: 1,
		missing: 5,
		bugs: 1,
		harness: 3,
	});
	assert.equal(data.states[0].surface, "No selection");
	const [linux, mac, win] = data.states[0].comparisons;
	assert.equal(linux.verdict, "harness");
	assert.equal(linux.unavailable[0].reason, "invalid PNG");
	assert.equal(mac.verdict, "harness");
	assert.equal(win.verdict, "bug");
	assert.equal(win.severity, "medium");
	assert.equal(win.note, "Wrong icon");
	assert.equal(win.files.before, null);
});

test("untrusted names and notes cannot close the data block or add executable scripts", (t) => {
	const { options, capture, reviews, html } = workspace(t);
	const note = '</script><script>alert("XSS")</script><!--';
	capture("before/windows/zoom.png");
	capture("after/windows/zoom.png");
	reviews([
		{
			stateId: "zoom",
			platform: "windows",
			verdict: "bug",
			severity: "high",
			note,
		},
	]);
	generateGallery({
		...options,
		states: [{ id: "zoom", group: note, surface: note }],
	});
	const page = html();
	assert.ok(!page.includes(note));
	const data = page.match(
		/<script id="data" type="application\/json">(.+?)<\/script>/s,
	);
	assert.ok(data);
	assert.equal(JSON.parse(data[1]).report.states[0].comparisons[0].note, note);
	const scripts = [...page.matchAll(/<script>(.+?)<\/script>/gs)];
	assert.equal(scripts.length, 1);
	assert.doesNotThrow(() => new Script(scripts[0][1]));
});

test("rejects empty discovery and invalid, duplicate or unbound review rows", (t) => {
	const { options, capture, reviews } = workspace(t);
	assert.throws(() => generateGallery(options), /No gallery states/);
	capture("before/linux/zoom.png");
	const row = { stateId: "zoom", platform: "linux", verdict: "bug" };
	for (const item of [
		{ ...row, stateId: "unknown" },
		{ ...row, severity: "tiny" },
		{ ...row, verdict: "unknown" },
	]) {
		reviews([item]);
		assert.throws(() => generateGallery(options), /Invalid or unknown review/);
	}
	reviews([row, row]);
	assert.throws(() => generateGallery(options), /Duplicate review/);
});

test("embeds MP4 sequences, contact sheets, metrics, and synchronized video controls alongside PNG states", (t) => {
	const { options, capture, report, html } = workspace(t);
	const fakeMp4 = Buffer.alloc(32);
	fakeMp4.writeUInt32BE(24, 0);
	fakeMp4.write("ftypisom", 4, "ascii");

	capture("after/windows/idle.png");
	capture("after/macos/idle.png");
	capture("after/windows/scrub.mp4", fakeMp4);
	capture("after/macos/scrub.mp4", fakeMp4);
	capture("after/windows/scrub.sheet.png");
	capture(
		"after/windows/scrub.metrics.json",
		Buffer.from(
			JSON.stringify({
				ffprobe: {
					codec: "h264",
					fps: 30,
					duration: 1.5,
					width: 320,
					height: 180,
				},
				frozenFrameRuns: [],
				frameDeltas: [0.02, 0.03],
				monotonicTimecode: true,
				decodeExitCode: 0,
			}),
		),
	);

	const summary = generateGallery({
		after: options.after,
		out: options.out,
		states: [{ id: "idle", group: "Timeline", surface: "Idle" }],
		sequences: [{ id: "scrub", group: "Timeline", surface: "Scrubbing" }],
	});
	assert.deepEqual(summary, {
		states: 2,
		images: 3,
		videos: 2,
		missing: 0,
	});
	const data = report();
	assert.equal(data.summary.videos, 2);
	const scrubState = data.states.find((s) => s.id === "scrub");
	assert.equal(scrubState?.kind, "sequence");
	assert.ok(scrubState?.comparisons[1].metrics?.after);

	const page = html();
	assert.ok(page.includes("media-src data: blob: 'self'"));
	assert.ok(page.includes('type="video/mp4"'));
	assert.ok(page.includes("seqToolbar"));
	assert.ok(page.includes("syncToggle"));
	assert.ok(page.includes("Contact sheet"));
	const scripts = [...page.matchAll(/<script>(.+?)<\/script>/gs)];
	assert.equal(scripts.length, 1);
	assert.doesNotThrow(() => new Script(scripts[0][1]));
});

test("rejects path traversal in _capture.json sheetFile", (t) => {
	const { options, capture } = workspace(t);
	const fakeMp4 = Buffer.alloc(32);
	fakeMp4.writeUInt32BE(24, 0);
	fakeMp4.write("ftypisom", 4, "ascii");
	capture("outside.png");
	capture("after/macos/scrub.mp4", fakeMp4);
	capture(
		"after/macos/_capture.json",
		Buffer.from(
			JSON.stringify({
				version: 1,
				platform: "macos",
				results: [
					{
						stateId: "scrub",
						kind: "sequence",
						status: "captured",
						file: "macos/scrub.mp4",
						sheetFile: "../outside.png",
					},
				],
			}),
		),
	);
	assert.throws(
		() => generateGallery({ after: options.after, out: options.out }),
		/escapes root/,
	);
});
