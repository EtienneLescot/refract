import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { capture } from "../packages/capture/index.js";
import { packageRoot } from "../packages/cli/load.js";
import { generateGallery } from "../packages/gallery/index.js";

const pixel =
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const command = (phase: string) => [
	process.execPath,
	"runner with spaces.mjs",
	phase,
	"literal && $HOME",
];
const external = {
	driver: "command",
	prepare: command("prepare"),
	command: command("capture"),
	cleanup: command("cleanup"),
};
function temp(t: TestContext) {
	const root = mkdtempSync(join(tmpdir(), "refract capture "));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	writeFileSync(
		join(root, "runner with spaces.mjs"),
		`
import assert from 'node:assert/strict';
import {appendFileSync,readFileSync,writeFileSync} from 'node:fs';
const {REFRACT_STATE_FILE,REFRACT_WORK_DIR,REFRACT_STATE_ID:id,REFRACT_PLATFORM,REFRACT_TARGET,REFRACT_TARGET_FILE,REFRACT_OUTPUT}=process.env;
const state=JSON.parse(readFileSync(REFRACT_STATE_FILE,'utf8'));
const phase=process.argv[2];
assert.equal(process.argv[3],"literal && $HOME");
assert.equal(state.id,id);
assert.equal(state.preconditions.opaque,id);
assert.equal(REFRACT_PLATFORM,"tablet_lab");
appendFileSync('events.txt',JSON.stringify({id,phase,dir:REFRACT_WORK_DIR})+'\\n');
console.log("This output must never appear before JSON.");
if (phase==="prepare") {
  writeFileSync(REFRACT_TARGET_FILE,"local view");
  if(id==="unready") process.exit(3);
  if(id==="premature") writeFileSync(REFRACT_OUTPUT,"stale");
}
if (phase==="capture") {
  assert.equal(REFRACT_TARGET,"local view");
  const buffer=Buffer.from("${pixel}","base64");
  if(id==="corrupt")buffer[44]^=1;
  if(id==="missing") process.exit(0);
  if(id==="slow") setTimeout(()=>{},5000);
  if(id==="tool_error") process.exit(8);
  writeFileSync(REFRACT_OUTPUT,buffer);
}
if(phase==="cleanup"&&id==="leak") process.exit(7);
`,
	);
	const request = {
		root,
		platform: "tablet_lab",
		out: "after",
		plan: "plan.json",
	};
	const put = (ids: string[], config: unknown = external) =>
		writeFileSync(
			join(root, request.plan),
			JSON.stringify({
				platforms: { tablet_lab: config },
				states: ids.map((id) => ({
					id,
					group: "Library",
					surface: `Ready ${id}`,
					preconditions: { opaque: id },
				})),
			}),
		);
	const cli = (status: number, ...extra: string[]) => {
		const child = spawnSync(
			process.execPath,
			[
				join(packageRoot, "dist/packages/cli/index.js"),
				"capture",
				"--platform",
				request.platform,
				"--plan",
				request.plan,
				"--out",
				request.out,
				"--json",
				...extra,
			],
			{ cwd: root, windowsHide: true, encoding: "utf8" },
		);
		assert.equal(child.status, status, child.stderr || child.stdout);
		return JSON.parse(child.stdout);
	};
	return { root, put, request, cli, dir: join(root, "after", "tablet_lab") };
}

test("dry runs only plan exact IDs and prefixes in manifest order without creating a folder", (t) => {
	const { root, cli, put } = temp(t);
	put(["one", "two", "three"]);
	const plan = cli(0, "--dry-run", "--states", "t*,one,three");
	assert.deepEqual(
		plan.results.map((r: { stateId: string }) => r.stateId),
		["one", "two", "three"],
	);
	assert.equal(plan.captured, 0);
	assert.match(
		cli(2, "--states", "one,typo").error.message,
		/No state matches/,
	);
	assert.equal(existsSync(join(root, "events.txt")), false);
	assert.equal(existsSync(join(root, "after")), false);
});

test("capture receives raw state data, runs hooks without a shell and removes private workspaces", async (t) => {
	const { root, put, dir, request, cli } = temp(t);
	put(["first", "last", "skipped"]);
	const result = cli(0, "--states", "first,last");
	assert.equal(result.captured, 2);
	assert.equal(result.results[0].file, "tablet_lab/first.png");
	assert.equal(result.results[0].width, 1);
	assert.equal(readFileSync(join(dir, "last.png")).toString("base64"), pixel);
	const events = readFileSync(join(root, "events.txt"), "utf8")
		.trim()
		.split("\n")
		.map((line) => JSON.parse(line));
	assert.deepEqual(
		events.map((e) => e.phase),
		["prepare", "capture", "cleanup", "prepare", "capture", "cleanup"],
	);
	assert.equal(new Set(events.map((e) => e.dir)).size, 2);
	assert.ok(events.every((e) => !existsSync(e.dir)));
	await assert.rejects(capture(request), /already exists/);
});

test("state failures trigger cleanup, stay visible as harness gaps and never publish stale files", (t) => {
	const { root, put, dir, cli } = temp(t);
	const bad = [
		"unready",
		"premature",
		"tool_error",
		"missing",
		"corrupt",
		"leak",
	];
	put([...bad, "ok"]);
	const result = cli(2);
	assert.equal(result.ok, false);
	assert.equal(result.captured, 1);
	assert.equal(result.harness, 6);
	assert.deepEqual(
		result.results
			.slice(0, 6)
			.map((row: { errors: { phase: string }[] }) => row.errors[0].phase),
		["prepare", "prepare", "capture", "validate", "validate", "cleanup"],
	);
	for (const name of bad) assert.ok(!existsSync(join(dir, `${name}.png`)));
	const log = readFileSync(join(root, "events.txt"), "utf8");
	assert.equal(log.match(/"cleanup"/g)?.length, 7);
	const report = JSON.parse(readFileSync(join(dir, "_capture.json"), "utf8"));
	assert.deepEqual(report.results, result.results);
	const out = join(root, "review");
	assert.deepEqual(generateGallery({ out, after: join(root, "after") }), {
		states: 7,
		images: 1,
		missing: 6,
	});
	const gallery = JSON.parse(readFileSync(join(out, "_report.json"), "utf8"));
	assert.deepEqual(gallery.stages, ["after"]);
	assert.equal(gallery.summary.harness, 6);
	assert.equal(gallery.summary.bugs, 0);
	assert.equal(gallery.states[0].group, "Library");
	assert.ok(!readFileSync(join(out, "index.html"), "utf8").includes(root));
});

test("a timeout stops a stuck adapter and never publishes its early output", async (t) => {
	const { put, dir, request } = temp(t);
	put(["slow"]);
	const result = await capture({ ...request, timeout: 850 });
	assert.equal(result.harness, 1);
	assert.match(JSON.stringify(result.results), /timed out/);
	assert.ok(!existsSync(join(dir, "slow.png")));
});

test("a prepare hook cannot silently redirect an explicitly selected target", async (t) => {
	const { put, request } = temp(t);
	put(["demo"]);
	const result = await capture({ ...request, target: "user supplied" });
	assert.match(
		JSON.stringify(result.results),
		/conflicts with the requested target/,
	);
});

test("plans reject traversal, ambiguous names, unresolved targets and multiple unprepared states", async (t) => {
	const { put, request } = temp(t);
	for (const ids of [
		["../bad"],
		["a", "A"],
		["a", "a"],
		["con"],
		["bad."],
		[],
	]) {
		put(ids);
		await assert.rejects(capture(request));
	}
	put(["one", "two"], { driver: "android" });
	await assert.rejects(capture(request), /--target/);
	await assert.rejects(
		capture({ ...request, target: "emulator-5554" }),
		/multiple states/,
	);
	put(["one"], { driver: "command" });
	await assert.rejects(capture(request), /required property/);
	put(["one"], { driver: "android", command: ["unused"] });
	await assert.rejects(capture(request), /must NOT be valid/);
});

test("a configured desktop project can plan captures with no device, SDK or hook execution", async () => {
	const result = await capture({
		root: join(packageRoot, "examples/capture-desktop"),
		out: ".parity/example",
		platform: "windows",
		dryRun: true,
	});
	assert.equal(result.states, 10);
	assert.ok(result.results.every((row) => row.status === "planned"));
});

test("WebDriver reuses a session and requests only the screenshot endpoint", async (t) => {
	const { put, request, dir } = temp(t);
	const paths: string[] = [];
	const server = createServer((req, res) => {
		paths.push(`${req.method} ${req.url}`);
		res.end(JSON.stringify({ value: pixel }));
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	t.after(() => {
		server.close();
	});
	const address = server.address();
	assert.ok(address && typeof address !== "string");
	const target = `http://127.0.0.1:${address.port}/wd/hub/session/my-test/`;
	put(["first"], { driver: "webdriver" });
	const result = await capture({ ...request, target });
	assert.equal(result.captured, 1);
	assert.deepEqual(paths, ["GET /wd/hub/session/my-test/screenshot"]);
	assert.equal(readFileSync(join(dir, "first.png")).toString("base64"), pixel);
	assert.ok(!JSON.stringify(result).includes(target));
});

test("a standalone YAML plan can name two clients on the same platform", async (t) => {
	const { root } = temp(t);
	writeFileSync(
		join(root, "lab.yaml"),
		`platforms:
  compact: { driver: android, target: emulator-5554 }
  expanded: { driver: android, target: emulator-5556 }
states:
  - id: draft
    preconditions: { storage: local }
`,
	);
	for (const platform of ["compact", "expanded"]) {
		const plan = await capture({
			root,
			plan: "lab.yaml",
			out: "trial",
			dryRun: true,
			platform,
		});
		assert.equal(plan.driver, "android");
		assert.deepEqual(plan.results, [
			{ stateId: "draft", status: "planned", file: `${platform}/draft.png` },
		]);
	}
	assert.ok(!existsSync(join(root, "trial")));
});

test("WebDriver rejects invalid session addresses and does not follow redirects", async (t) => {
	const { put, request, root } = temp(t);
	put(["ready"], { driver: "webdriver" });
	const paths: string[] = [];
	const server = createServer((req, res) => {
		paths.push(String(req.url));
		res.writeHead(307, { location: "/other" });
		res.end();
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	t.after(() => {
		server.close();
	});
	const address = server.address();
	assert.ok(address && typeof address !== "string");
	const base = `http://127.0.0.1:${address.port}`;
	const session = `${base}/session/one`;
	for (const [i, target] of [
		base,
		`${session}?secret=x`,
		`${session}#x`,
		session.replace("http://", "http://user:pass@"),
		session,
	].entries()) {
		const out = `attempt-${i}`;
		const result = await capture({ ...request, out, target });
		assert.equal(result.harness, 1);
		assert.equal(result.captured, 0);
		assert.ok(!existsSync(join(root, out, request.platform, "ready.png")));
		assert.ok(!JSON.stringify(result).includes(target));
	}
	assert.deepEqual(paths, ["/session/one/screenshot"]);
});
