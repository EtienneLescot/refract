import assert from "node:assert/strict";
import {
	existsSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { mobileCapture } from "../packages/capture/mobile.js";

const udid = "A25B03BE-9799-48DA-BE85-01BC13B045AE";
const png = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=",
	"base64",
);

function destination(t: TestContext): string {
	const dir = mkdtempSync(join(tmpdir(), "refract mobile "));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	return join(dir, "test state.png");
}

test("Android preserves raw bytes and pins each capture to its serial", async (t) => {
	const output = destination(t);
	for (const serial of [
		"emulator-5554",
		"RF8M00TEST",
		"192.0.2.42:5555",
		"[::1]:5555",
	]) {
		await mobileCapture("android", serial, output, async (argv) => {
			assert.deepEqual(argv, [
				"adb",
				"-s",
				serial,
				"exec-out",
				"screencap",
				"-p",
			]);
			return png;
		});
		assert.deepEqual(readFileSync(output), png);
	}
});

test("iOS Simulator uses the exact UDID and saves the file written by simctl", async (t) => {
	const output = destination(t);
	await mobileCapture(
		"ios-simulator",
		udid,
		output,
		async (argv) => {
			assert.deepEqual(argv, [
				"xcrun",
				"simctl",
				"io",
				udid,
				"screenshot",
				"--type=png",
				output,
			]);
			writeFileSync(output, png);
			return Buffer.from("Wrote screenshot");
		},
		"darwin",
	);
	assert.deepEqual(readFileSync(output), png);
});

test("invalid targets and incompatible hosts fail before any device command", async (t) => {
	const output = destination(t);
	const unexpected = async () => assert.fail("device command executed");
	for (const target of ["", " ", "-d", "*", "emulator-5554 -e"]) {
		await assert.rejects(
			mobileCapture("android", target, output, unexpected),
			/serial/,
		);
	}
	for (const target of ["", "booted", "iPhone", "A25B03BE"]) {
		await assert.rejects(
			mobileCapture("ios-simulator", target, output, unexpected, "darwin"),
			/UDID/,
		);
	}
	await assert.rejects(
		mobileCapture("ios-simulator", udid, output, unexpected, "linux"),
		/macOS/,
	);
	assert.equal(existsSync(output), false);
});

test("a failed device command propagates without fallback", async (t) => {
	const output = destination(t);
	for (const driver of ["android", "ios-simulator"] as const) {
		let calls = 0;
		const offline = async () => {
			calls++;
			throw new Error("target offline");
		};
		const target = driver === "android" ? "emulator-5554" : udid;
		await assert.rejects(
			mobileCapture(driver, target, output, offline, "darwin"),
			/target offline/,
		);
		assert.equal(calls, 1);
		assert.equal(existsSync(output), false);
	}
});
