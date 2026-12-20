import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { desktopCapture } from "../packages/capture/desktop.js";
import type { Run } from "../packages/capture/process.js";

function fakeRunner(...responses: Buffer[]) {
	const calls: Parameters<Run>[] = [];
	const run: Run = async (...args) => {
		calls.push(args);
		return responses.shift() ?? Buffer.alloc(0);
	};
	return { run, calls };
}

test("Windows passes the HWND and output as data to a fixed DPI-aware PrintWindow script", async () => {
	const { run, calls } = fakeRunner();
	const out = "qa notes/it's $sample; 1.png";
	await desktopCapture("windows", "0x0A3f", out, run, "win32");
	await desktopCapture("windows", "3000", "2.png", run, "win32");
	const [argv, env] = calls[0];
	assert.deepEqual(argv, calls[1][0]);
	assert.deepEqual(env, { REFRACT_HWND: "2623", REFRACT_OUTPUT: resolve(out) });
	assert.deepEqual(argv.slice(0, 4), [
		"powershell.exe",
		"-NoProfile",
		"-NonInteractive",
		"-Command",
	]);
	const script = argv[4];
	assert.match(script, /SetThreadDpiAwarenessContext\(new IntPtr\(-4\)\)/);
	assert.match(script, /PrintWindow\(hwnd, dc, PW_RENDERFULLCONTENT\)/);
	assert.doesNotMatch(script, /CopyFromScreen|GetForegroundWindow/);
});

test("macOS addresses a single numeric window in PNG mode", async () => {
	const { run, calls } = fakeRunner();
	await desktopCapture("macos", "00987", "-options.png", run, "darwin");
	assert.deepEqual(calls, [
		[
			[
				"/usr/sbin/screencapture",
				"-x",
				"-o",
				"-t",
				"png",
				"-l",
				"987",
				resolve("-options.png"),
			],
		],
	]);
});

test("X11 checks the root XID and preserves binary output without ImageMagick path expansion", async (t) => {
	const dir = await mkdtemp(join(tmpdir(), "refract-desktop-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const path = join(dir, "test %d.png");
	const bytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 255]);
	const { run, calls } = fakeRunner(
		Buffer.from("  Root window id: 0xabcdef (the root window)\n"),
		bytes,
	);
	await desktopCapture("x11", "1234", path, run, "linux");
	assert.deepEqual(calls, [
		[["xwininfo", "-id", "0x4d2", "-children"], { LC_ALL: "C" }],
		[["import", "-silent", "-window", "0x4d2", "png:-"]],
	]);
	assert.deepEqual(await readFile(path), bytes);
});

test("X11 refuses numeric root IDs and unrecognized xwininfo replies before import", async () => {
	for (const info of ["Root window id: 0x0000abc8", "unknown window"]) {
		const { run, calls } = fakeRunner(Buffer.from(info));
		await assert.rejects(
			desktopCapture("x11", "0xABC8", "out.png", run, "linux"),
			/application window/,
		);
		assert.equal(calls.length, 1);
	}
});

test("Wayland supplies a single signed geometry argument to grim", async () => {
	const { run, calls } = fakeRunner();
	await desktopCapture("wayland", "-220,10 200x80", "s.png", run, "linux");
	assert.deepEqual(calls, [
		[["grim", "-g", "-220,10 200x80", "-t", "png", resolve("s.png")]],
	]);
});

test("missing, malformed and incompatible targets never start a process", async () => {
	const { run, calls } = fakeRunner();
	for (const [driver, host] of [
		["windows", "win32"],
		["macos", "darwin"],
		["x11", "linux"],
		["wayland", "linux"],
	] as const) {
		for (const bad of [
			"",
			"root",
			"0",
			"0x0",
			"-1",
			"1;echo",
			"1 2",
			"99999999999999999999",
		]) {
			await assert.rejects(
				desktopCapture(driver, bad, "out.png", run, host),
				/requires an explicit/,
			);
		}
		await assert.rejects(
			desktopCapture(
				driver,
				driver === "wayland" ? "1,1 30x40" : "234",
				"out.png",
				run,
				"aix",
			),
			/capture requires/,
		);
	}
	for (const bad of [
		"0,0 100x0",
		"0,0 -1x10",
		"0,0 100x10 -o HDMI",
		"2147483647,0 1x1",
	]) {
		await assert.rejects(
			desktopCapture("wayland", bad, "out.png", run, "linux"),
			/region/,
		);
	}
	await assert.rejects(
		desktopCapture("macos", "0x5", "out.png", run, "darwin"),
		/window ID/,
	);
	await assert.rejects(
		desktopCapture("x11", "4294967296", "out.png", run, "linux"),
		/window ID/,
	);
	assert.equal(calls.length, 0);
});

test("a driver failure propagates without fallback or retry", async () => {
	let calls = 0;
	const fail: Run = async () => {
		calls++;
		throw new Error("capture unavailable");
	};
	await assert.rejects(
		desktopCapture("macos", "7", "out.png", fail, "darwin"),
		/capture unavailable/,
	);
	assert.equal(calls, 1);
});
