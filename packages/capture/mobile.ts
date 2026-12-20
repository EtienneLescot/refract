import { writeFile } from "node:fs/promises";
import type { Run } from "./process.js";

// USB serials, emulator IDs and wireless ADB endpoints (including bracketed IPv6).
const adbSerial = /^(?:\w[\w.:-]*|\[[\w.:%-]+\]:\d+)$/;
const simulatorUdid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

export async function mobileCapture(
	driver: "android" | "ios-simulator",
	target: string,
	output: string,
	run: Run,
	host: NodeJS.Platform = process.platform,
): Promise<void> {
	if (driver === "android") {
		if (!target || !adbSerial.test(target)) {
			throw new Error(
				"Android capture requires an explicit serial from adb devices",
			);
		}
		const png = await run(["adb", "-s", target, "exec-out", "screencap", "-p"]);
		await writeFile(output, png);
		return;
	}

	if (host !== "darwin") {
		throw new Error("iOS Simulator capture requires macOS and Xcode");
	}
	if (!simulatorUdid.test(target)) {
		throw new Error(
			"iOS Simulator capture requires the UDID from xcrun simctl list devices",
		);
	}
	// simctl writes the screenshot directly. Its stdout can contain diagnostics.
	await run([
		"xcrun",
		"simctl",
		"io",
		target,
		"screenshot",
		"--type=png",
		output,
	]);
}
